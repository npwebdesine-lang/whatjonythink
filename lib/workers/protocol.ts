/** Messages between the page and lib/workers/chatParser.worker.ts. */

import type { AliasMapping, ParticipantSummary } from "../aliasMerger";
import type { RelationshipCategory } from "../categories";
import type { ChatProgress } from "../chatPipeline";
import type { AIPayload } from "../sampler";
import type { ChatStats } from "../whatsappParser";

export type WorkerRequest =
  | { type: "DISCOVER"; file: File }
  | {
      type: "START";
      file: File;
      category: RelationshipCategory;
      groupName?: string;
      aliases?: AliasMapping[];
    };

export type WorkerResponse =
  | ({ type: "PROGRESS" } & ChatProgress)
  | { type: "PARTICIPANTS"; participants: ParticipantSummary[] }
  | { type: "DONE"; stats: ChatStats; payload: AIPayload }
  | { type: "ERROR"; message: string };
