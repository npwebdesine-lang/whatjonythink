/** Relationship categories — shared by the client UI and the server analyzer. */

export type RelationshipCategory =
  | "couple"
  | "friends"
  | "family"
  | "work"
  | "roommates"
  | "other";

export const CATEGORY_LABELS: Record<RelationshipCategory, string> = {
  couple: "זוגיות",
  friends: "קבוצת חברים",
  family: "משפחה",
  work: "עבודה",
  roommates: "שותפים לדירה",
  other: "אחר",
};
