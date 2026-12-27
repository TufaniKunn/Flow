/**
 * Catalog types and display helpers. Grades, picks, groups and speeds come
 * from the Rust catalog advisor (`src-tauri/src/catalog/advisor.rs`).
 */
import type { CatalogModel, Grade, MachineTier } from "./catalogData";

export type { CatalogModel, Grade, MachineTier };
export {
  CURATED_ASR,
  isWeakLanguage,
  modelMatchesLanguage,
} from "./catalogData";

/** Recommended, Faster, More accurate: always in this order. */
export type PickRole = "pick" | "faster" | "accurate";

/**
 * Max error % per grade (F beyond D). Keep in sync with the Rust advisor's
 * accuracyGrade ceilings.
 */
export const GRADE_CEILINGS = { A: 5, B: 10, C: 20, D: 30 } as const;

export interface ModelRow {
  model: CatalogModel;
  /** Its role when it's one of the picks. */
  role: PickRole | null;
  /** Your languages it doesn't speak. */
  missing: string[];
  /** Average error over your languages, when every one is measured. */
  error: number | null;
  wait: number | undefined;
}

export interface ModelGroups {
  /** The picks, in order. */
  picks: ModelRow[];
  /** The rest that speak every one of your languages, best value first. */
  others: ModelRow[];
  /** Models missing one of your languages: fewest missing, then accuracy. */
  partial: ModelRow[];
}

/* ---------------- speed on this computer (Try it) ---------------- */

/** Slower than the overall pick's budget; takes under 5 s aren't judged. */
export const isTooSlow = (speechSeconds: number, waitSeconds: number) =>
  speechSeconds >= 5 &&
  speechSeconds / Math.max(waitSeconds, 0.05) < 30 / 5;
