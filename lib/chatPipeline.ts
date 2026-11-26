/**
 * One streaming pass over an export: text chunks → lines → messages →
 * statistics + AI sample. Memory stays flat no matter how long the chat is.
 *
 * Used by the Web Worker (lib/workers/chatParser.worker.ts), by the
 * main-thread fallback and by tests.
 */

import {
  mergeParticipantAliases,
  type AliasMapping,
  type ParticipantSummary,
} from "./aliasMerger";
import type { RelationshipCategory } from "./categories";
import {
  ContextSampler,
  MAX_PARTICIPANTS,
  buildAIPayload,
  cleanForSample,
  type AIPayload,
} from "./sampler";
import {
  LineSplitter,
  MessageParser,
  StatsAccumulator,
  type ChatStats,
} from "./whatsappParser";
import { ChatFileError, openChatTextStream } from "./zip";

export interface ChatProgress {
  messagesProcessed: number;
  currentYear: number | null;
  /** 0–100, by bytes read. */
  percentage: number;
}

export interface ChatAnalysis {
  stats: ChatStats;
  payload: AIPayload;
}

const PROGRESS_EVERY_LINES = 10_000;

export function createChatPipeline(aliases?: AliasMapping[]) {
  const stats = new StatsAccumulator();
  const sampler = new ContextSampler();
  const resolver = aliases ? mergeParticipantAliases(aliases) : null;
  const parser = new MessageParser((m) => {
    if (resolver) {
      // Before anything counts it, so old names never reach a key or a sample.
      m.author = resolver.resolve(m.author);
      if (!m.isMedia && !m.isDeleted) m.content = resolver.rewriteText(m.content);
    }
    stats.add(m);
    if (!m.isDeleted) sampler.add(m);
  });
  let lines = 0;
  let onEvery: (() => void) | null = null;
  const splitter = new LineSplitter((line) => {
    parser.pushLine(line);
    if (++lines % PROGRESS_EVERY_LINES === 0) onEvery?.();
  });

  return {
    push: (chunk: string) => splitter.push(chunk),
    /** Called every 10,000 lines. */
    onLines(cb: () => void) {
      onEvery = cb;
    },
    get messagesProcessed() {
      return parser.messageCount;
    },
    get currentYear() {
      return parser.lastTimestamp === null
        ? null
        : new Date(parser.lastTimestamp).getUTCFullYear();
    },
    finish(category: RelationshipCategory, groupName?: string): ChatAnalysis {
      splitter.finish();
      parser.finish();
      const { stats: s, insights } = stats.finish(
        parser.systemMessageCount,
        parser.dateOrder,
      );
      const participants = s.users.slice(0, MAX_PARTICIPANTS).map((u) => u.name);
      const { blocks, moments } = sampler.finish(insights, participants);
      s.moments = moments;
      return {
        stats: s,
        payload: buildAIPayload({
          stats: s,
          insights,
          blocks,
          participants,
          category,
          groupName,
        }),
      };
    },
  };
}

const EMPTY_CHAT_ERROR = "לא נמצאו הודעות. ודאו שזה קובץ ייצוא של WhatsApp.";

/** Stream an export's text into `onChunk`, reporting how far it has read. */
async function pumpChatFile(
  file: Blob,
  onChunk: (chunk: string) => void,
  onPercentage: (percentage: number) => void,
) {
  const { text } = await openChatTextStream(file, (read, total) => {
    onPercentage(total ? Math.min(100, Math.round((read / total) * 100)) : 0);
  });
  const reader = text.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      onChunk(value);
    }
  } catch (error) {
    if (error instanceof ChatFileError) throw error;
    throw new ChatFileError("לא ניתן לקרוא את הקובץ. ודאו שזה ייצוא צ'אט תקין.");
  }
}

const SAMPLE_MIN_CHARS = 8;
const SAMPLE_MAX_CHARS = 80;

/** Light first pass: just who is in the chat, for the review screen. */
export async function discoverParticipants(
  file: Blob,
  options: { onProgress?: (p: ChatProgress) => void } = {},
): Promise<ParticipantSummary[]> {
  const found = new Map<string, ParticipantSummary>();
  const parser = new MessageParser((m) => {
    if (m.isDeleted) return;
    let person = found.get(m.author);
    if (!person) {
      person = {
        name: m.author,
        messageCount: 0,
        firstDate: m.dateKey,
        lastDate: m.dateKey,
        sample: null,
      };
      found.set(m.author, person);
    }
    person.messageCount++;
    if (m.dateKey < person.firstDate) person.firstDate = m.dateKey;
    if (m.dateKey > person.lastDate) person.lastDate = m.dateKey;
    if (!person.sample && !m.isMedia && m.content.length >= SAMPLE_MIN_CHARS) {
      person.sample = cleanForSample(m.content, SAMPLE_MAX_CHARS);
    }
  });

  let percentage = 0;
  let lines = 0;
  const report = () =>
    options.onProgress?.({
      messagesProcessed: parser.messageCount,
      currentYear:
        parser.lastTimestamp === null
          ? null
          : new Date(parser.lastTimestamp).getUTCFullYear(),
      percentage,
    });
  const splitter = new LineSplitter((line) => {
    parser.pushLine(line);
    if (++lines % PROGRESS_EVERY_LINES === 0) report();
  });

  await pumpChatFile(
    file,
    (chunk) => splitter.push(chunk),
    (p) => (percentage = p),
  );
  splitter.finish();
  parser.finish();

  if (found.size === 0) throw new ChatFileError(EMPTY_CHAT_ERROR);
  return [...found.values()].sort((a, b) => b.messageCount - a.messageCount);
}

/** Analyze an uploaded export (.txt / .zip) in a single streaming pass. */
export async function analyzeChatFile(
  file: Blob,
  options: {
    category: RelationshipCategory;
    groupName?: string;
    aliases?: AliasMapping[];
    onProgress?: (p: ChatProgress) => void;
  },
): Promise<ChatAnalysis> {
  let percentage = 0;
  const pipeline = createChatPipeline(options.aliases);
  const report = () =>
    options.onProgress?.({
      messagesProcessed: pipeline.messagesProcessed,
      currentYear: pipeline.currentYear,
      percentage,
    });
  pipeline.onLines(report);

  await pumpChatFile(
    file,
    (chunk) => pipeline.push(chunk),
    (p) => (percentage = p),
  );

  const result = pipeline.finish(options.category, options.groupName);
  percentage = 100;
  report();
  if (result.stats.summary.totalMessages === 0) {
    throw new ChatFileError(EMPTY_CHAT_ERROR);
  }
  return result;
}

/** Convenience for tests and small strings. */
export function analyzeChatText(
  raw: string,
  category: RelationshipCategory = "friends",
  groupName?: string,
  aliases?: AliasMapping[],
): ChatAnalysis {
  const pipeline = createChatPipeline(aliases);
  pipeline.push(raw);
  return pipeline.finish(category, groupName);
}
