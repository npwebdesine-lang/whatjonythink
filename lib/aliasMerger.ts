/**
 * Alias merging and renaming: the user decides who the "characters" of the
 * report are before anything is analyzed. "+972 54…" and "David Work" can
 * both become "Dad".
 *
 * The mapping is applied to each message as it streams through the pipeline
 * (see createChatPipeline), so every counter, histogram, quote and emoji is
 * keyed by the target name from the start. Adding up finished per-alias
 * totals instead would keep replies between two aliases of the same person
 * as fake "responses" and skew their median.
 */

import { cleanAuthor } from "./whatsappParser";

export interface AliasMapping {
  originalNames: string[];
  targetName: string;
}

/** What the review screen knows about a name found in the export. */
export interface ParticipantSummary {
  name: string;
  messageCount: number;
  /** "YYYY-MM-DD" of the first / last message. */
  firstDate: string;
  lastDate: string;
  /** A short redacted message, to help recognize who a number belongs to. */
  sample: string | null;
}

export interface AliasResolver {
  /** The final name for an author in the export. */
  resolve(author: string): string;
  /** Replace old names mentioned inside a message with the final names. */
  rewriteText(text: string): string;
}

/** Same limit as an author name in the export and in the API validation. */
export const MAX_TARGET_NAME = 80;

const NAME_CHAR = String.raw`[\p{L}\p{N}]`;
const LOOKS_LIKE_PHONE = /^\+?[\d\s()-]{7,}$/;

function escapeRegExp(text: string): string {
  // Not "-": escaping it outside a character class is invalid with the u flag.
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/** Invisible marks, line breaks and stray spaces can't end up in a name. */
export function cleanTargetName(name: string): string {
  return cleanAuthor(name).replace(/\s+/g, " ").slice(0, MAX_TARGET_NAME).trim();
}

/**
 * Build the resolver for a mapping such as
 * `[{ originalNames: ["+972 54…", "David Work"], targetName: "Dad" }]`.
 *
 * A blank target falls back to the first original name. Targets that differ
 * only by case become one person. Returns null when nothing changes.
 */
export function mergeParticipantAliases(
  mappings: AliasMapping[],
): AliasResolver | null {
  const authors = new Map<string, string>();
  const spelling = new Map<string, string>();

  for (const { originalNames, targetName } of mappings) {
    const target =
      cleanTargetName(targetName) || cleanTargetName(originalNames[0] ?? "");
    if (!target) continue;
    const key = target.toLowerCase();
    const finalName = spelling.get(key) ?? target;
    spelling.set(key, finalName);
    for (const original of originalNames) {
      if (!authors.has(original)) authors.set(original, finalName);
    }
  }

  const changed = [...authors].filter(([from, to]) => from !== to);
  if (changed.length === 0) return null;

  // Names mentioned in message text; a phone is also mentioned as bare digits.
  const mentions = new Map<string, string>();
  for (const [from, to] of changed) {
    if (from.length < 2) continue;
    mentions.set(from.toLowerCase(), to);
    if (LOOKS_LIKE_PHONE.test(from)) mentions.set(from.replace(/\D/g, ""), to);
  }
  const alternatives = [...mentions.keys()]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join("|");
  // A captured leading character instead of a lookbehind, for older Safari.
  const mentionPattern = alternatives
    ? new RegExp(
        `(^|(?!${NAME_CHAR})[\\s\\S])(${alternatives})(?!${NAME_CHAR})`,
        "giu",
      )
    : null;

  return {
    resolve: (author) =>
      authors.get(author) ?? spelling.get(author.toLowerCase()) ?? author,
    rewriteText: (text) =>
      mentionPattern
        ? text.replace(
            mentionPattern,
            (match, lead: string, name: string) => {
              const to = mentions.get(name.toLowerCase());
              return to === undefined ? match : lead + to;
            },
          )
        : text,
  };
}

// ---------------------------------------------------------------------------
// Review-screen state (pure, so it can be tested without a browser)
// ---------------------------------------------------------------------------

/** One final character in the report; `members[0]` is its original name. */
export interface AliasGroup {
  id: string;
  displayName: string;
  members: string[];
}

export function createAliasGroups(
  participants: ParticipantSummary[],
): AliasGroup[] {
  return participants.map((p) => ({
    id: p.name,
    displayName: p.name,
    members: [p.name],
  }));
}

/** Fold a whole group into another; the target keeps its display name. */
export function mergeGroupInto(
  groups: AliasGroup[],
  sourceId: string,
  targetId: string,
): AliasGroup[] {
  const source = groups.find((g) => g.id === sourceId);
  if (!source || sourceId === targetId) return groups;
  if (!groups.some((g) => g.id === targetId)) return groups;
  return groups
    .filter((g) => g.id !== sourceId)
    .map((g) =>
      g.id === targetId
        ? { ...g, members: [...g.members, ...source.members] }
        : g,
    );
}

function ownerOfAlias(groups: AliasGroup[], alias: string) {
  // A group's first member is its identity, so only later ones can move.
  return groups.find((g) => g.members.indexOf(alias) > 0);
}

/** Move one merged alias to a different group. */
export function moveAlias(
  groups: AliasGroup[],
  alias: string,
  targetId: string,
): AliasGroup[] {
  const owner = ownerOfAlias(groups, alias);
  if (!owner || owner.id === targetId) return groups;
  if (!groups.some((g) => g.id === targetId)) return groups;
  return groups.map((g) => {
    if (g.id === owner.id)
      return { ...g, members: g.members.filter((m) => m !== alias) };
    if (g.id === targetId) return { ...g, members: [...g.members, alias] };
    return g;
  });
}

/** Split a merged alias back out into its own character. */
export function detachAlias(groups: AliasGroup[], alias: string): AliasGroup[] {
  const owner = ownerOfAlias(groups, alias);
  if (!owner) return groups;
  return groups.flatMap((g) =>
    g.id === owner.id
      ? [
          { ...g, members: g.members.filter((m) => m !== alias) },
          { id: alias, displayName: alias, members: [alias] },
        ]
      : [g],
  );
}

export function renameGroup(
  groups: AliasGroup[],
  id: string,
  displayName: string,
): AliasGroup[] {
  return groups.map((g) => (g.id === id ? { ...g, displayName } : g));
}

/** The name a group will have in the report. */
export function finalName(group: AliasGroup): string {
  return cleanTargetName(group.displayName) || group.members[0];
}

export function groupsToMappings(groups: AliasGroup[]): AliasMapping[] {
  return groups.map((g) => ({
    originalNames: g.members,
    targetName: finalName(g),
  }));
}
