"use client";

import { useId, useMemo, useRef, useState, type DragEvent } from "react";
import { GripVertical, Undo2 } from "lucide-react";
import {
  createAliasGroups,
  detachAlias,
  finalName,
  groupsToMappings,
  mergeGroupInto,
  moveAlias,
  renameGroup,
  type AliasGroup,
  type AliasMapping,
  type ParticipantSummary,
} from "@/lib/aliasMerger";
import { formatNumber } from "@/lib/format";
import { MAX_PARTICIPANTS } from "@/lib/sampler";
import { CRITIC_NAME } from "@/lib/shareText";

type DragItem = { kind: "group" | "alias"; id: string };

function yearRange(first: string, last: string) {
  const [a, b] = [first.slice(0, 4), last.slice(0, 4)];
  return a === b ? a : `${b}–${a}`;
}

function Character({
  group,
  groups,
  people,
  duplicate,
  isDropTarget,
  dragging,
  onRename,
  onMerge,
  onDetach,
  onDragStartItem,
  onDragEndItem,
  onDragOverCard,
  onDropOnCard,
}: {
  group: AliasGroup;
  groups: AliasGroup[];
  people: Map<string, ParticipantSummary>;
  duplicate: boolean;
  isDropTarget: boolean;
  dragging: boolean;
  onRename: (name: string) => void;
  onMerge: (targetId: string) => void;
  onDetach: (alias: string) => void;
  onDragStartItem: (item: DragItem) => void;
  onDragEndItem: () => void;
  onDragOverCard: (e: DragEvent) => void;
  onDropOnCard: (e: DragEvent) => void;
}) {
  const inputId = useId();
  const [primary, ...merged] = group.members;
  const members = group.members
    .map((name) => people.get(name))
    .filter((p): p is ParticipantSummary => Boolean(p));
  const total = members.reduce((sum, p) => sum + p.messageCount, 0);
  const first = members.map((p) => p.firstDate).sort()[0];
  const last = members.map((p) => p.lastDate).sort().at(-1);
  const sample = people.get(primary)?.sample;
  const others = groups.filter((g) => g.id !== group.id);

  return (
    <li
      onDragOver={onDragOverCard}
      onDrop={onDropOnCard}
      className={`rounded-[24px] border bg-card p-5 transition-colors sm:p-6 ${
        isDropTarget ? "border-ink bg-bubble" : "border-line"
      } ${dragging ? "opacity-40" : ""}`}
    >
      <div className="flex items-start gap-3">
        <span
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            onDragStartItem({ kind: "group", id: group.id });
          }}
          onDragEnd={onDragEndItem}
          title="גררו על דמות אחרת כדי לאחד"
          className="hidden shrink-0 cursor-grab pt-8 text-ink-faint hover:text-ink active:cursor-grabbing sm:block"
          aria-hidden
        >
          <GripVertical className="size-5" />
        </span>

        <div className="min-w-0 flex-1">
          <label htmlFor={inputId} className="text-sm font-medium text-ink-soft">
            שם לתצוגה
          </label>
          <input
            id={inputId}
            value={group.displayName}
            onChange={(e) => onRename(e.target.value)}
            placeholder={primary}
            maxLength={60}
            dir="auto"
            className="mt-1 w-full rounded-2xl border border-line bg-paper px-4 py-2.5 font-display text-xl font-bold placeholder:font-normal placeholder:text-ink-faint focus:border-ink focus:outline-none"
          />
          {duplicate && (
            <p className="mt-1.5 text-sm font-medium text-roast-deep">
              יש עוד דמות בשם הזה. בדוח הן יהיו אדם אחד.
            </p>
          )}

          <p className="mt-2 text-sm text-ink-soft">
            במקור: <bdi className="font-medium">{primary}</bdi> ·{" "}
            {formatNumber(total)} הודעות
            {first && last && (
              <>
                {" "}
                · <span className="tabular-nums">{yearRange(first, last)}</span>
              </>
            )}
          </p>
          {sample && (
            <p className="mt-1 truncate text-sm text-ink-faint" dir="auto">
              ״{sample}״
            </p>
          )}

          {merged.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="mb-2 text-sm font-medium text-ink-soft">אוחדו לכאן</p>
              <ul className="flex flex-wrap gap-2">
                {merged.map((alias) => (
                  <li
                    key={alias}
                    draggable
                    onDragStart={(e) => {
                      e.stopPropagation();
                      e.dataTransfer.effectAllowed = "move";
                      onDragStartItem({ kind: "alias", id: alias });
                    }}
                    onDragEnd={onDragEndItem}
                    className="flex cursor-grab items-center gap-1.5 rounded-full bg-paper py-1 pe-1 ps-3 text-sm active:cursor-grabbing"
                  >
                    <bdi className="max-w-48 truncate">{alias}</bdi>
                    <span className="tabular-nums text-ink-faint">
                      {formatNumber(people.get(alias)?.messageCount ?? 0)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDetach(alias)}
                      className="grid size-7 place-items-center rounded-full text-ink-soft transition-colors hover:bg-card hover:text-ink"
                      aria-label={`הפרדת ${alias} לדמות נפרדת`}
                      title="הפרדה לדמות נפרדת"
                    >
                      <Undo2 className="size-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {others.length > 0 && (
            <select
              value=""
              onChange={(e) => e.target.value && onMerge(e.target.value)}
              aria-label={`איחוד ${finalName(group)} לתוך דמות אחרת`}
              className="mt-4 w-full max-w-xs rounded-full border border-ink/20 bg-card px-4 py-2 text-sm font-medium transition-colors hover:border-ink"
            >
              <option value="">זה אותו בן אדם כמו…</option>
              {others.map((g) => (
                <option key={g.id} value={g.id}>
                  {finalName(g)}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
    </li>
  );
}

/**
 * The step between scanning and analysis: decide who the characters of the
 * report are. Each card becomes one person; the AI only sees the final names.
 */
export default function AliasMerger({
  participants,
  error,
  onBack,
  onConfirm,
}: {
  participants: ParticipantSummary[];
  error: string | null;
  onBack: () => void;
  onConfirm: (mappings: AliasMapping[]) => void;
}) {
  const [groups, setGroups] = useState(() => createAliasGroups(participants));
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragItem = useRef<DragItem | null>(null);

  const people = useMemo(
    () => new Map(participants.map((p) => [p.name, p])),
    [participants],
  );

  const nameCounts = new Map<string, number>();
  for (const g of groups) {
    const key = finalName(g).toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }
  const finalCount = nameCounts.size;
  const mergedCount = groups.reduce((n, g) => n + g.members.length - 1, 0);

  const endDrag = () => {
    dragItem.current = null;
    setDraggingId(null);
    setDropTargetId(null);
  };

  const dropOn = (targetId: string) => {
    const item = dragItem.current;
    endDrag();
    if (!item) return;
    setGroups((current) =>
      item.kind === "group"
        ? mergeGroupInto(current, item.id, targetId)
        : moveAlias(current, item.id, targetId),
    );
  };

  return (
    <section className="mt-10 sm:mt-14">
      <p className="mb-2 text-sm font-medium text-ink-soft">{CRITIC_NAME}</p>
      <h1 className="bubble-in w-fit max-w-[34rem] rounded-[28px] bg-ink px-6 py-5 font-display text-3xl font-bold leading-[1.2] text-paper sm:px-8 sm:py-6 sm:text-4xl">
        לפני שאני מתחיל: מי זה מי?
      </h1>
      <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-ink-soft">
        וואטסאפ מכיר אתכם לפי מספרים וכינויים. תנו לכל אחד את השם שמגיע לו, ואם
        מישהו החליף מספר, אחדו אותו עם עצמו. אני אראה רק את השמות שתבחרו כאן.
      </p>

      <ul className="mt-8 space-y-3">
        {groups.map((group) => (
          <Character
            key={group.id}
            group={group}
            groups={groups}
            people={people}
            duplicate={(nameCounts.get(finalName(group).toLowerCase()) ?? 0) > 1}
            isDropTarget={dropTargetId === group.id}
            dragging={draggingId === group.id}
            onRename={(name) =>
              setGroups((current) => renameGroup(current, group.id, name))
            }
            onMerge={(targetId) =>
              setGroups((current) => mergeGroupInto(current, group.id, targetId))
            }
            onDetach={(alias) =>
              setGroups((current) => detachAlias(current, alias))
            }
            onDragStartItem={(item) => {
              dragItem.current = item;
              if (item.kind === "group") setDraggingId(item.id);
            }}
            onDragEndItem={endDrag}
            onDragOverCard={(e) => {
              if (!dragItem.current || dragItem.current.id === group.id) return;
              e.preventDefault();
              if (dropTargetId !== group.id) setDropTargetId(group.id);
            }}
            onDropOnCard={(e) => {
              e.preventDefault();
              dropOn(group.id);
            }}
          />
        ))}
      </ul>

      {error && (
        <p
          role="alert"
          className="mt-6 rounded-2xl border border-roast/40 bg-roast/[0.07] px-4 py-3 font-medium text-roast-deep"
        >
          {error}
        </p>
      )}

      <div className="mt-8 space-y-4">
        <p className="text-ink-soft" aria-live="polite">
          <span className="font-semibold text-ink">
            {formatNumber(finalCount)} דמויות
          </span>{" "}
          ייכנסו לדוח
          {mergedCount > 0 && `, ${formatNumber(mergedCount)} כינויים אוחדו`}.
          {finalCount > MAX_PARTICIPANTS &&
            ` רק ${MAX_PARTICIPANTS} הפעילים ביותר יקבלו תיק אישי.`}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onConfirm(groupsToMappings(groups))}
            className="rounded-full bg-ink px-8 py-4 text-lg font-semibold text-paper transition-colors hover:bg-ink/90"
          >
            זה הצוות, אפשר להתחיל
          </button>
          <button
            type="button"
            onClick={onBack}
            className="rounded-full border border-ink/20 px-5 py-3 font-semibold transition-colors hover:border-ink"
          >
            חזרה
          </button>
        </div>
      </div>
    </section>
  );
}
