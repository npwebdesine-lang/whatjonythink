/**
 * Streams the text of a WhatsApp export — a plain .txt, or the .zip WhatsApp
 * produces ("_chat.txt" + optional media) — without ever loading the whole
 * file or the whole chat into memory.
 *
 *   .txt  File.stream() ─────────────────────────────┐
 *   .zip  Blob.slice(entry).stream() → inflate-raw ──┴→ BOM-aware decode → text chunks
 *
 * The ZIP central directory is read with Blob.slice(), so exports "with
 * media" (hundreds of MB) only cost the chat entry. Stored (0) and deflated
 * (8) entries are supported; sizes come from the central directory, so
 * entries with a trailing data descriptor (flag bit 3) work too. Inflation
 * uses the built-in DecompressionStream("deflate-raw") — no dependencies.
 *
 * Works in a Web Worker, on the main thread and in Node 18+.
 */

/** Hard cap on decompressed chat text (zip-bomb guard). */
export const MAX_CHAT_BYTES = 600 * 1024 * 1024;
const MAX_ZIP_BYTES = 4 * 1024 * 1024 * 1024 - 1; // no ZIP64

export class ChatFileError extends Error {}

interface ZipEntry {
  name: string;
  method: number;
  flags: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

async function readBytes(file: Blob, start: number, end: number) {
  return new Uint8Array(await file.slice(start, end).arrayBuffer());
}

function viewOf(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

async function isZip(file: Blob): Promise<boolean> {
  const head = await readBytes(file, 0, 4);
  return (
    head.length === 4 &&
    head[0] === 0x50 &&
    head[1] === 0x4b &&
    head[2] === 0x03 &&
    head[3] === 0x04
  );
}

async function listZipEntries(file: Blob): Promise<ZipEntry[]> {
  // End of central directory record: last 22 bytes + up to 64KB comment.
  const tailStart = Math.max(0, file.size - 65_557);
  const tail = await readBytes(file, tailStart, file.size);
  const tv = viewOf(tail);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ChatFileError("קובץ ה-ZIP פגום.");

  const count = tv.getUint16(eocd + 10, true);
  const dirSize = tv.getUint32(eocd + 12, true);
  const dirOffset = tv.getUint32(eocd + 16, true);
  if (dirOffset === 0xffffffff || count === 0xffff)
    throw new ChatFileError("קובץ ה-ZIP גדול מדי. ייצאו את הצ'אט ללא מדיה.");

  const dir = await readBytes(file, dirOffset, dirOffset + dirSize);
  const dv = viewOf(dir);
  const decoder = new TextDecoder("utf-8");
  const entries: ZipEntry[] = [];
  let offset = 0;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > dir.length || dv.getUint32(offset, true) !== 0x02014b50) {
      throw new ChatFileError("קובץ ה-ZIP פגום.");
    }
    const nameLength = dv.getUint16(offset + 28, true);
    const extraLength = dv.getUint16(offset + 30, true);
    const commentLength = dv.getUint16(offset + 32, true);
    entries.push({
      flags: dv.getUint16(offset + 8, true),
      method: dv.getUint16(offset + 10, true),
      compressedSize: dv.getUint32(offset + 20, true),
      size: dv.getUint32(offset + 24, true),
      localOffset: dv.getUint32(offset + 42, true),
      name: decoder.decode(dir.subarray(offset + 46, offset + 46 + nameLength)),
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function pickChatEntry(entries: ZipEntry[]): ZipEntry | undefined {
  const base = (e: ZipEntry) => e.name.split("/").pop()!.toLowerCase();
  const texts = entries.filter(
    (e) =>
      e.name.toLowerCase().endsWith(".txt") &&
      !e.name.startsWith("__MACOSX/") &&
      !base(e).startsWith("._"),
  );
  return (
    texts.find((e) => base(e) === "_chat.txt") ??
    texts.find((e) => /whatsapp|chat|צ'אט|צ׳אט/i.test(base(e))) ??
    [...texts].sort((a, b) => b.size - a.size)[0]
  );
}

/** Counts bytes flowing through, for progress reporting. */
function byteCounter(onBytes: (read: number) => void) {
  let read = 0;
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      read += chunk.byteLength;
      onBytes(read);
      controller.enqueue(chunk);
    },
  });
}

/** Stops the stream once more than `max` bytes came out (zip-bomb guard). */
function byteLimit(max: number) {
  let total = 0;
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > max) controller.error(new ChatFileError("קובץ הצ'אט גדול מדי."));
      else controller.enqueue(chunk);
    },
  });
}

/**
 * Bytes → text, choosing UTF-16 LE/BE when the first chunk starts with a BOM
 * (UTF-8 BOMs are dropped by TextDecoder itself).
 */
function decodeTextStream() {
  let decoder: TextDecoder | null = null;
  return new TransformStream<Uint8Array, string>({
    transform(chunk, controller) {
      if (!decoder) {
        const enc =
          chunk[0] === 0xff && chunk[1] === 0xfe
            ? "utf-16le"
            : chunk[0] === 0xfe && chunk[1] === 0xff
              ? "utf-16be"
              : "utf-8";
        decoder = new TextDecoder(enc);
      }
      const text = decoder.decode(chunk, { stream: true });
      if (text) controller.enqueue(text);
    },
    flush(controller) {
      const text = decoder?.decode() ?? "";
      if (text) controller.enqueue(text);
    },
  });
}

export interface ChatTextStream {
  /** Decoded text chunks, in order. */
  text: ReadableStream<string>;
  /** Bytes of chat text that will be read (for progress). */
  totalBytes: number;
}

/**
 * Open an uploaded export (.txt or .zip) as a stream of text chunks.
 * `onBytes` reports how many of `totalBytes` have been read so far.
 */
export async function openChatTextStream(
  file: Blob,
  onBytes: (read: number, total: number) => void = () => {},
): Promise<ChatTextStream> {
  let source: ReadableStream<Uint8Array>;
  let totalBytes: number;
  let deflated = false;

  if (await isZip(file)) {
    if (file.size > MAX_ZIP_BYTES)
      throw new ChatFileError("קובץ ה-ZIP גדול מדי. ייצאו את הצ'אט ללא מדיה.");
    const entry = pickChatEntry(await listZipEntries(file));
    if (!entry) throw new ChatFileError("לא נמצא קובץ צ'אט (.txt) בתוך ה-ZIP.");
    if (entry.flags & 0x1)
      throw new ChatFileError("קובץ ה-ZIP מוצפן. ייצאו את הצ'אט שוב בלי סיסמה.");
    if (entry.method !== 0 && entry.method !== 8)
      throw new ChatFileError("שיטת הדחיסה של ה-ZIP לא נתמכת.");
    if (entry.method === 8 && typeof DecompressionStream === "undefined") {
      throw new ChatFileError(
        "הדפדפן הזה לא יודע לפתוח ZIP. חלצו את קובץ ה-.txt והעלו אותו ישירות.",
      );
    }

    const local = await readBytes(file, entry.localOffset, entry.localOffset + 30);
    const lv = viewOf(local);
    if (local.length < 30 || lv.getUint32(0, true) !== 0x04034b50) {
      throw new ChatFileError("קובץ ה-ZIP פגום.");
    }
    const start =
      entry.localOffset + 30 + lv.getUint16(26, true) + lv.getUint16(28, true);
    const data = file.slice(start, start + entry.compressedSize);
    source = data.stream() as ReadableStream<Uint8Array>;
    deflated = entry.method === 8;
    // Progress is measured on the decompressed side: compressed reads run
    // ahead of parsing in large chunks.
    totalBytes = deflated ? entry.size : data.size;
  } else {
    source = file.stream() as ReadableStream<Uint8Array>;
    totalBytes = file.size;
  }

  let bytes = source;
  if (deflated) {
    bytes = bytes.pipeThrough(
      new DecompressionStream("deflate-raw") as unknown as TransformStream<
        Uint8Array,
        Uint8Array
      >,
    );
  }
  const text = bytes
    .pipeThrough(byteCounter((read) => onBytes(read, totalBytes)))
    .pipeThrough(byteLimit(MAX_CHAT_BYTES))
    .pipeThrough(decodeTextStream());
  return { text, totalBytes };
}
