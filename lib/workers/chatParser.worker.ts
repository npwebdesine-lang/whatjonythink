/**
 * Web Worker: streams, unzips and analyzes a WhatsApp export off the main
 * thread. The File arrives by reference (no copy); only compact results are
 * posted back.
 *
 *   in:  { type: "DISCOVER", file }
 *        { type: "START", file, category, groupName?, aliases? }
 *   out: { type: "PROGRESS", messagesProcessed, currentYear, percentage }
 *        { type: "PARTICIPANTS", participants }
 *        { type: "DONE", stats, payload }
 *        { type: "ERROR", message }
 */

import {
  analyzeChatFile,
  discoverParticipants,
  type ChatProgress,
} from "../chatPipeline";
import type { WorkerRequest, WorkerResponse } from "./protocol";
import { ChatFileError } from "../zip";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse): void;
};

scope.onmessage = async (event) => {
  const request = event.data;
  const onProgress = (p: ChatProgress) =>
    scope.postMessage({ type: "PROGRESS", ...p });
  try {
    if (request.type === "DISCOVER") {
      const participants = await discoverParticipants(request.file, {
        onProgress,
      });
      scope.postMessage({ type: "PARTICIPANTS", participants });
      return;
    }
    const { stats, payload } = await analyzeChatFile(request.file, {
      category: request.category,
      groupName: request.groupName,
      aliases: request.aliases,
      onProgress,
    });
    scope.postMessage({ type: "DONE", stats, payload });
  } catch (error) {
    scope.postMessage({
      type: "ERROR",
      message:
        error instanceof ChatFileError
          ? error.message
          : "משהו השתבש בקריאת הקובץ. נסו שוב.",
    });
  }
};
