/**
 * Catalog data and advice computed in Rust (`src-tauri/src/catalog/advisor.rs`)
 * and injected before scripts run. No 230 KB JSON parse or scoring in JS.
 */
export type MachineTier = "accelerated" | "cpu";

export interface CatalogCapabilities {
  streaming: boolean;
  translate: boolean;
  languageDetection: boolean;
  timestamps: boolean;
}

export interface CatalogModel {
  id: string;
  name: string;
  description: string;
  repository: string;
  languages: string[];
  capabilities: CatalogCapabilities;
  quant: string;
  role: string;
  curated: boolean;
}

export interface Grade {
  letter: "A" | "B" | "C" | "D" | "F" | "none";
  /** "A+", "B−"; "—" when the model doesn't speak it, "?" when unmeasured. */
  label: string;
  unsupported?: boolean;
}

export interface AdviceModel {
  modelId: string;
  role: "pick" | "faster" | "accurate" | null;
  missing: string[];
  error: number | null;
  wait: number | null;
  grades: Record<string, Grade>;
  overall: Grade;
}

export interface AdviceRow {
  modelId: string;
  role: "pick" | "faster" | "accurate" | null;
  missing: string[];
  error: number | null;
  wait: number | null;
}

export interface CatalogAdvice {
  langs: string[];
  tier: MachineTier;
  picks: { modelId: string; role: "pick" | "faster" | "accurate" }[];
  groups: {
    picks: AdviceRow[];
    others: AdviceRow[];
    partial: AdviceRow[];
  };
  models: Record<string, AdviceModel>;
}

export interface CatalogLanguageInfo {
  code: string;
  models: number;
}

export interface CatalogBootstrap {
  models: CatalogModel[];
  languages: CatalogLanguageInfo[];
  weakLanguages: string[];
  languageDetector: { sizeBytes: number } | null;
  advice: CatalogAdvice;
}

declare global {
  interface Window {
    /** Injected before scripts run (`catalog::bootstrap_script` in Rust). */
    __FLOW_CATALOG__?: CatalogBootstrap | null;
  }
}

const ALIASES: Record<string, string> = {
  tl: "fil",
  no: "nb",
  iw: "he",
  jw: "jv",
};

/** A base code, without changing the identity or the model's exact code. */
export const languageIdentity = (language: string): string => {
  const base = language.trim().toLowerCase().split("-", 1)[0] ?? "";
  return ALIASES[base] ?? base;
};

export const catalogBootstrap = (): CatalogBootstrap | undefined => {
  const holder = globalThis as typeof globalThis & {
    __FLOW_CATALOG__?: CatalogBootstrap | null;
  };
  return holder.__FLOW_CATALOG__ ?? undefined;
};

export const CATALOG_MODELS: CatalogModel[] = catalogBootstrap()?.models ?? [];

/** Curated speech models, in catalog order. */
export const CURATED_ASR: CatalogModel[] = CATALOG_MODELS.filter(
  (m) => m.role === "asr" && m.curated,
);

/** Every speech model by repository, curated or not. */
export const CATALOG_ASR_BY_REPO = new Map(
  CATALOG_MODELS.filter((m) => m.role === "asr").map(
    (m) => [m.repository, m] as const,
  ),
);

export const LANGUAGE_COUNTS: CatalogLanguageInfo[] =
  catalogBootstrap()?.languages ?? [];

export const LANGUAGE_DETECTOR_SIZE_BYTES: number | undefined =
  catalogBootstrap()?.languageDetector?.sizeBytes;

const WEAK_LANGUAGES = new Set(
  (catalogBootstrap()?.weakLanguages ?? []).map(languageIdentity),
);

/** No curated model hears this language well (under 20% errors). */
export const isWeakLanguage = (language: string): boolean =>
  WEAK_LANGUAGES.has(languageIdentity(language));

/** Whether a model speaks this language, however the code is spelled. */
export const modelMatchesLanguage = (
  model: CatalogModel,
  language: string,
): boolean => {
  const wanted = language.trim().toLowerCase();
  const identity = languageIdentity(language);
  return model.languages.some(
    (code) =>
      code.toLowerCase() === wanted || languageIdentity(code) === identity,
  );
};

export const initialCatalogAdvice = (): CatalogAdvice | undefined =>
  catalogBootstrap()?.advice;
