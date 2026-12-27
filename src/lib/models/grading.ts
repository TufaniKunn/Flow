import type {
  AdviceModel,
  CatalogAdvice,
  CatalogModel,
  Grade,
  MachineTier,
} from "./catalogData";
import { modelMatchesLanguage } from "./catalogData";
import type { PickRole } from "./catalog";

/**
 * Grades models for the user's languages on this machine's tier. Shared by
 * onboarding and the Models page; models without a catalog entry are ungraded.
 */
export interface Grading {
  langs: string[];
  tier: MachineTier;
  roleOf: (m: CatalogModel | undefined) => PickRole | null;
  grade: (m: CatalogModel | undefined, language: string) => Grade;
  /** One grade over all your languages; "—" when it misses one. */
  overall: (m: CatalogModel | undefined) => Grade;
  wait: (m: CatalogModel | undefined) => number | undefined;
  /** Your languages it doesn't hear. */
  missing: (m: CatalogModel | undefined) => string[];
  /** Average error over all your languages, when every one is measured. */
  error: (m: CatalogModel | undefined) => number | null;
}

const UNGRADED: Grade = { letter: "none", label: "?" };
const UNSUPPORTED: Grade = { letter: "none", label: "—", unsupported: true };

const sameAdvice = (advice: CatalogAdvice | undefined, langs: string[]) =>
  !!advice && advice.langs.join() === langs.join();

export const makeGrading = (
  langs: string[],
  tier: MachineTier,
  picks: { model: CatalogModel; role: PickRole }[],
  advice: CatalogAdvice | undefined,
): Grading => {
  const roles = new Map(picks.map((p) => [p.model.id, p.role]));
  const active = sameAdvice(advice, langs) && advice?.tier === tier
    ? advice
    : undefined;
  const rowFor = (m: CatalogModel | undefined): AdviceModel | undefined =>
    m ? active?.models[m.id] : undefined;
  const missing = (m: CatalogModel | undefined) => {
    if (!m) return [];
    const row = rowFor(m);
    return row
      ? row.missing
      : langs.filter((l) => !modelMatchesLanguage(m, l));
  };
  return {
    langs,
    tier,
    roleOf: (m) => (m && roles.get(m.id)) ?? null,
    grade: (m, l) => {
      if (!m) return UNGRADED;
      const row = rowFor(m);
      if (row) {
        const grade = row.grades[l];
        if (grade) return grade;
      }
      if (!modelMatchesLanguage(m, l)) return UNSUPPORTED;
      return UNGRADED;
    },
    overall: (m) => {
      if (!m) return UNGRADED;
      const row = rowFor(m);
      if (row) {
        if (row.missing.length) return { letter: "none", label: "—" };
        return row.overall;
      }
      if (missing(m).length) return { letter: "none", label: "—" };
      return UNGRADED;
    },
    wait: (m) => rowFor(m)?.wait ?? undefined,
    missing,
    error: (m) => rowFor(m)?.error ?? null,
  };
};
