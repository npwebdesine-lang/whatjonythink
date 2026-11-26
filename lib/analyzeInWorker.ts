/**
 * Main-thread entry point: run the export work in a Web Worker so the page
 * stays responsive, with live progress. Falls back to the main thread when
 * Workers (or module workers) aren't available.
 */

import type { AliasMapping, ParticipantSummary } from "./aliasMerger";
import type { RelationshipCategory } from "./categories";
import type { ChatAnalysis, ChatProgress } from "./chatPipeline";
import type { WorkerRequest, WorkerResponse } from "./workers/protocol";
import { ChatFileError } from "./zip";

interface RunOptions {
  onProgress?: (p: ChatProgress) => void;
  signal?: AbortSignal;
}

function runInWorker<T>(
  request: WorkerRequest,
  { onProgress, signal }: RunOptions,
  pickResult: (message: WorkerResponse) => T | undefined,
  fallback: () => Promise<T>,
): Promise<T> {
  let worker: Worker;
  try {
    worker = new Worker(
      new URL("./workers/chatParser.worker.ts", import.meta.url),
      { type: "module" },
    );
  } catch {
    return fallback();
  }

  return new Promise<T>((resolve, reject) => {
    const stop = () => {
      worker.terminate();
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      stop();
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal?.aborted) return onAbort();
    signal?.addEventListener("abort", onAbort);

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === "PROGRESS") {
        onProgress?.({
          messagesProcessed: msg.messagesProcessed,
          currentYear: msg.currentYear,
          percentage: msg.percentage,
        });
        return;
      }
      stop();
      if (msg.type === "ERROR") {
        reject(new ChatFileError(msg.message));
        return;
      }
      const result = pickResult(msg);
      if (result === undefined)
        reject(new ChatFileError("משהו השתבש בקריאת הקובץ. נסו שוב."));
      else resolve(result);
    };
    worker.onerror = () => {
      stop();
      reject(new ChatFileError("משהו השתבש בקריאת הקובץ. נסו שוב."));
    };

    worker.postMessage(request);
  });
}

/** Quick first pass: who is in this chat? */
export function discoverInWorker(
  file: File,
  options: RunOptions,
): Promise<ParticipantSummary[]> {
  return runInWorker(
    { type: "DISCOVER", file },
    options,
    (msg) => (msg.type === "PARTICIPANTS" ? msg.participants : undefined),
    async () => {
      const { discoverParticipants } = await import("./chatPipeline");
      return discoverParticipants(file, options);
    },
  );
}

/** Full analysis, with the identities the user dictated. */
export function analyzeInWorker(
  file: File,
  options: RunOptions & {
    category: RelationshipCategory;
    groupName?: string;
    aliases?: AliasMapping[];
  },
): Promise<ChatAnalysis> {
  const { category, groupName, aliases } = options;
  return runInWorker(
    { type: "START", file, category, groupName, aliases },
    options,
    (msg) =>
      msg.type === "DONE"
        ? { stats: msg.stats, payload: msg.payload }
        : undefined,
    async () => {
      const { analyzeChatFile } = await import("./chatPipeline");
      return analyzeChatFile(file, options);
    },
  );
}
