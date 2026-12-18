import React, { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, Plus, Trash2, Upload, X } from "lucide-react";
import type { DictionaryReplacement } from "@/bindings";
import { useSettings } from "@/hooks/useSettings";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { notify } from "@/stores/noticeStore";
import { PageHeader } from "./PageHeader";

export const DictionarySettings: React.FC = () => {
  const { t } = useTranslation();
  const { settings, updateSetting } = useSettings();
  const [wordDraft, setWordDraft] = useState("");
  const [replacements, setReplacements] = useState<DictionaryReplacement[]>(
    settings?.dictionary_replacements ?? [],
  );
  const importRef = useRef<HTMLInputElement>(null);

  const words = settings?.custom_words ?? [];
  const syncedReplacements = settings?.dictionary_replacements ?? replacements;

  React.useEffect(() => {
    setReplacements(settings?.dictionary_replacements ?? []);
  }, [settings?.dictionary_replacements]);

  const addWord = async () => {
    const word = wordDraft.trim();
    if (!word || words.includes(word)) return;
    setWordDraft("");
    await updateSetting("custom_words", [...words, word]);
  };

  const removeWord = async (word: string) => {
    await updateSetting(
      "custom_words",
      words.filter((w) => w !== word),
    );
  };

  const addReplacement = async () => {
    const next = [...syncedReplacements, { from: "", to: "" }];
    setReplacements(next);
    await updateSetting("dictionary_replacements", next);
  };

  const updateReplacement = async (
    index: number,
    patch: Partial<DictionaryReplacement>,
  ) => {
    const next = syncedReplacements.map((rule, i) =>
      i === index ? { ...rule, ...patch } : rule,
    );
    setReplacements(next);
    await updateSetting("dictionary_replacements", next);
  };

  const removeReplacement = async (index: number) => {
    await updateSetting(
      "dictionary_replacements",
      syncedReplacements.filter((_, i) => i !== index),
    );
  };

  const handleExport = () => {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            words,
            replacements: syncedReplacements,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "flow-dictionary.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const incomingWords: string[] = Array.isArray(parsed?.words)
        ? parsed.words.filter(
            (w: unknown): w is string => typeof w === "string",
          )
        : [];
      const incomingReplacements: DictionaryReplacement[] = Array.isArray(
        parsed?.replacements,
      )
        ? parsed.replacements.filter(
            (r: unknown): r is DictionaryReplacement =>
              !!r &&
              typeof r === "object" &&
              typeof (r as DictionaryReplacement).from === "string" &&
              typeof (r as DictionaryReplacement).to === "string",
          )
        : [];
      const mergedWords = Array.from(new Set([...words, ...incomingWords]));
      const mergedReplacements = [
        ...syncedReplacements,
        ...incomingReplacements,
      ];
      await updateSetting("custom_words", mergedWords);
      await updateSetting("dictionary_replacements", mergedReplacements);
    } catch (error) {
      console.error("Failed to import dictionary:", error);
      notify({ title: t("flow.dictionary.importError") });
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-6 animate-[flow-rise_240ms_ease-out]">
      <PageHeader
        sectionKey="sidebar.dictionary"
        title={t("flow.dictionary.title")}
        subtitle={t("flow.dictionary.subtitle")}
        actions={
          <>
            <input
              ref={importRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={handleImport}
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => importRef.current?.click()}
            >
              <Upload className="me-1.5 h-3.5 w-3.5" />
              {t("flow.dictionary.importDictionary")}
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExport}>
              <Download className="me-1.5 h-3.5 w-3.5" />
              {t("flow.dictionary.exportDictionary")}
            </Button>
          </>
        }
      />

      <SettingsGroup
        title={t("flow.dictionary.wordsTitle")}
        description={t("flow.dictionary.wordsDescription")}
      >
        <div className="space-y-3 p-4">
          <div className="flex gap-2">
            <Input
              value={wordDraft}
              onChange={(e) => setWordDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addWord();
                }
              }}
              placeholder={t("flow.dictionary.wordsPlaceholder")}
              className="flex-1"
            />
            <Button
              variant="primary"
              size="md"
              onClick={addWord}
              disabled={!wordDraft.trim()}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              {t("flow.dictionary.wordAdd")}
            </Button>
          </div>
          {words.length === 0 ? (
            <p className="text-sm text-ink-3">
              {t("flow.dictionary.wordsEmpty")}
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {words.map((word) => (
                <span
                  key={word}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-wash px-3 py-1 text-xs font-medium text-text"
                >
                  {word}
                  <button
                    type="button"
                    onClick={() => removeWord(word)}
                    className="rounded-full p-0.5 text-ink-3 hover:text-error cursor-pointer"
                    aria-label={t("flow.common.delete")}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </SettingsGroup>

      <SettingsGroup
        title={t("flow.dictionary.replacementsTitle")}
        description={t("flow.dictionary.replacementsDescription")}
      >
        <div className="space-y-2 p-4">
          {syncedReplacements.length === 0 && (
            <p className="text-sm text-ink-3">
              {t("flow.dictionary.replacementsEmpty")}
            </p>
          )}
          {syncedReplacements.map((rule, index) => (
            <div
              key={index}
              className="flex items-center gap-2 rounded-[16px] border border-bento-line bg-wash/40 p-2"
            >
              <Input
                value={rule.from}
                onChange={(e) =>
                  updateReplacement(index, { from: e.target.value })
                }
                placeholder={t("flow.dictionary.fromPlaceholder")}
                className="flex-1"
              />
              <span className="text-ink-3" aria-hidden="true">
                →
              </span>
              <Input
                value={rule.to}
                onChange={(e) =>
                  updateReplacement(index, { to: e.target.value })
                }
                placeholder={t("flow.dictionary.toPlaceholder")}
                className="flex-1"
              />
              <button
                type="button"
                onClick={() => removeReplacement(index)}
                className="rounded-md p-1.5 text-ink-3 hover:bg-error-wash hover:text-error cursor-pointer"
                aria-label={t("flow.common.delete")}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <Button variant="secondary" size="sm" onClick={addReplacement}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            {t("flow.dictionary.addReplacement")}
          </Button>
        </div>
      </SettingsGroup>
    </div>
  );
};
