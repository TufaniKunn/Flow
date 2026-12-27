import catalog from "../src-tauri/src/catalog/catalog.json";

interface CatalogModel {
  name: string;
  role: string;
  languages?: string[];
}

// The app gets this from the Rust-injected bootstrap. In Bun there is no
// window, so build the same language counts from the catalog JSON.
const transcriptionModels = (catalog.models as CatalogModel[]).filter(
  (model) => model.role === "asr",
);
const aliases: Record<string, string> = {
  tl: "fil",
  no: "nb",
  iw: "he",
  jw: "jv",
};
const identity = (language: string) => {
  const base = language.trim().toLowerCase().split("-", 1)[0] ?? "";
  return aliases[base] ?? base;
};
const counts = new Map<string, number>();
for (const model of transcriptionModels) {
  for (const code of new Set((model.languages ?? []).map(identity))) {
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
}
(globalThis as { __FLOW_CATALOG__?: unknown }).__FLOW_CATALOG__ = {
  models: transcriptionModels,
  languages: [...counts].map(([code, models]) => ({ code, models })),
  weakLanguages: [],
  languageDetector: null,
  advice: {
    langs: [],
    tier: "accelerated",
    picks: [],
    groups: { picks: [], others: [], partial: [] },
    models: {},
  },
};
const { LANGUAGES, supportsLanguage } = await import(
  "../src/lib/constants/languages.ts"
);

const failures: string[] = [];

// These code variants must share one saved language so switching model families
// keeps it. Mirrors `canonical_language_code` in src-tauri/src/managers/model.rs.
for (const [a, b] of [
  ["no", "nb"],
  ["tl", "fil"],
  ["iw", "he"],
  ["jw", "jv"],
]) {
  if (!supportsLanguage([a], b) || !supportsLanguage([b], a)) {
    failures.push(`Language code \`${a}\` must remain equivalent to \`${b}\``);
  }
}

// Only transcription models reach the language picker; the catalog also lists
// the language-ID, VAD and diarization models transcribe.cpp publishes.
for (const model of transcriptionModels) {
  for (const modelLanguage of model.languages ?? []) {
    const matching = LANGUAGES.filter((language) =>
      supportsLanguage([modelLanguage], language.code),
    );

    if (matching.length !== 1) {
      const matchSummary =
        matching.length === 0
          ? "no frontend language"
          : `ambiguous languages: ${matching
              .map((language) => language.code)
              .join(", ")}`;
      failures.push(`${model.name}: ${modelLanguage} (${matchSummary})`);
    }
  }
}

if (failures.length > 0) {
  console.error("Model language coverage check failed:\n");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `Model language coverage: all catalog codes map to exactly one of ${LANGUAGES.length} frontend languages`,
);
