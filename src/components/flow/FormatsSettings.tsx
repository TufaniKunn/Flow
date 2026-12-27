import React, { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlignLeft,
  BookOpen,
  Briefcase,
  Code,
  Copy,
  Download,
  FileText,
  GraduationCap,
  Languages,
  List,
  Mail,
  Maximize2,
  Megaphone,
  MessageSquare,
  Mic,
  Pencil,
  Plus,
  Scissors,
  Smile,
  Sparkles,
  SpellCheck,
  Trash2,
  Upload,
  Users,
  Wand2,
  Wrench,
} from "lucide-react";
import { commands, type OutputFormat } from "@/bindings";
import { useSettings } from "@/hooks/useSettings";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { SettingContainer } from "@/components/ui/SettingContainer";
import { Switch } from "@/components/ui/Switch";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Dropdown } from "@/components/ui/Dropdown";
import { Dialog } from "@/components/ui/Dialog";
import { notify } from "@/stores/noticeStore";
import { CorrectionSettings } from "./CorrectionSettings";
import { PageHeader } from "./PageHeader";

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  mic: Mic,
  mail: Mail,
  message: MessageSquare,
  sparkles: Sparkles,
  book: BookOpen,
  users: Users,
  briefcase: Briefcase,
  smile: Smile,
  "graduation-cap": GraduationCap,
  wrench: Wrench,
  megaphone: Megaphone,
  code: Code,
  languages: Languages,
  list: List,
  scissors: Scissors,
  maximize: Maximize2,
  "spell-check": SpellCheck,
  "align-left": AlignLeft,
  file: FileText,
};

const ICON_KEYS = Object.keys(ICONS);

const emptyFormat = (): OutputFormat => ({
  id: `custom_${Date.now().toString(36)}`,
  name: "",
  description: "",
  icon: "sparkles",
  mode: "custom",
  system_instruction: "",
  tone: "",
  output_language: "auto",
  formatting_rules: [],
  example_input: "",
  example_output: "",
  provider_id: null,
  model: null,
  preserve_words: null,
  builtin: false,
});

const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || `custom_${Date.now().toString(36)}`;

export const FormatsSettings: React.FC = () => {
  const { t } = useTranslation();
  const { settings, updateSetting } = useSettings();
  const [editing, setEditing] = useState<OutputFormat | null>(null);
  const [isNew, setIsNew] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  const formats = settings?.formats ?? [];
  const activeId = settings?.active_format_id ?? "classic";
  const detectionMode = settings?.context_detection_mode ?? "manual";
  const preserveWords = settings?.preserve_words ?? true;
  const providers = settings?.post_process_providers ?? [];

  const saveFormats = async (next: OutputFormat[]) => {
    await updateSetting("formats", next);
  };

  const openNew = () => {
    setIsNew(true);
    setEditing(emptyFormat());
  };

  const openEdit = (format: OutputFormat) => {
    setIsNew(false);
    setEditing({ ...format });
  };

  const handleSave = async () => {
    if (!editing || !editing.name.trim()) {
      notify({ title: t("flow.formats.invalid") });
      return;
    }
    const normalized: OutputFormat = {
      ...editing,
      name: editing.name.trim(),
      id: isNew ? slugify(editing.id || editing.name) : editing.id,
      formatting_rules: editing.formatting_rules,
    };
    const next = isNew
      ? [...formats.filter((f) => f.id !== normalized.id), normalized]
      : formats.map((f) => (f.id === normalized.id ? normalized : f));
    const result = await commands.updateFormats(next);
    if (result.status === "error") {
      notify({ title: result.error });
      return;
    }
    await updateSetting("formats", next);
    if (isNew) {
      await updateSetting("active_format_id", normalized.id);
    }
    setEditing(null);
  };

  const handleDuplicate = async (format: OutputFormat) => {
    const copy: OutputFormat = {
      ...format,
      id: `${format.id}_copy_${Date.now().toString(36)}`,
      name: `${format.name} (${t("flow.common.copy")})`,
      builtin: false,
      mode: format.builtin ? "custom" : format.mode,
    };
    // Put the copy right after its source so it is visible where the user clicked.
    const index = formats.findIndex((f) => f.id === format.id);
    const next =
      index === -1
        ? [...formats, copy]
        : [...formats.slice(0, index + 1), copy, ...formats.slice(index + 1)];
    await saveFormats(next);
    notify({ title: t("flow.formats.duplicated") });
  };

  const handleDelete = async (format: OutputFormat) => {
    if (format.builtin) return;
    await saveFormats(formats.filter((f) => f.id !== format.id));
    if (activeId === format.id) {
      await updateSetting("active_format_id", formats[0]?.id ?? "classic");
    }
  };

  const handleExport = (list: OutputFormat[]) => {
    const blob = new Blob([JSON.stringify({ formats: list }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "flow-formats.json";
    a.click();
    URL.revokeObjectURL(url);
    notify({ title: t("flow.formats.exported") });
  };

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const incoming: unknown[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.formats)
          ? parsed.formats
          : [];
      const valid = incoming.filter(
        (item): item is OutputFormat =>
          !!item &&
          typeof item === "object" &&
          typeof (item as OutputFormat).name === "string" &&
          typeof (item as OutputFormat).system_instruction === "string",
      );
      if (valid.length === 0) {
        notify({ title: t("flow.formats.importNone") });
        return;
      }
      const existingIds = new Set(formats.map((f) => f.id));
      const merged = [...formats];
      for (const item of valid) {
        let id = item.id || slugify(item.name);
        while (existingIds.has(id)) id = `${id}_${Date.now().toString(36)}`;
        existingIds.add(id);
        merged.push({
          ...emptyFormat(),
          ...item,
          id,
          builtin: false,
          formatting_rules: Array.isArray(item.formatting_rules)
            ? item.formatting_rules
            : [],
        });
      }
      await saveFormats(merged);
      notify({ title: t("flow.formats.imported") });
    } catch (error) {
      console.error("Failed to import formats:", error);
      notify({ title: t("flow.formats.importError") });
    }
  };

  const modeLabel = (mode: OutputFormat["mode"]) => {
    switch (mode) {
      case "classic":
        return t("flow.formats.modeClassic");
      case "structured":
        return t("flow.formats.modeStructured");
      case "action":
        return t("flow.formats.modeAction");
      default:
        return t("flow.formats.modeCustom");
    }
  };

  const detectionOptions: {
    value: "manual" | "automatic" | "hybrid";
    title: string;
    description: string;
  }[] = [
    {
      value: "manual",
      title: t("flow.formats.contextManual"),
      description: t("flow.formats.contextManualDesc"),
    },
    {
      value: "automatic",
      title: t("flow.formats.contextAutomatic"),
      description: t("flow.formats.contextAutomaticDesc"),
    },
    {
      value: "hybrid",
      title: t("flow.formats.contextHybrid"),
      description: t("flow.formats.contextHybridDesc"),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-6 animate-[flow-rise_240ms_ease-out]">
      <PageHeader
        sectionKey="sidebar.formats"
        title={t("flow.formats.title")}
        subtitle={t("flow.formats.subtitle")}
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
              {t("flow.formats.importFormats")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleExport(formats)}
            >
              <Download className="me-1.5 h-3.5 w-3.5" />
              {t("flow.formats.exportFormats")}
            </Button>
            <Button variant="primary" size="sm" onClick={openNew}>
              <Plus className="me-1.5 h-3.5 w-3.5" />
              {t("flow.formats.newFormat")}
            </Button>
          </>
        }
      />

      <CorrectionSettings />

      <SettingsGroup
        title={t("flow.formats.contextTitle")}
        description={t("flow.formats.contextDescription")}
      >
        <div className="grid gap-2 p-3 sm:grid-cols-3">
          {detectionOptions.map((option) => {
            const selected = detectionMode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() =>
                  updateSetting("context_detection_mode", option.value)
                }
                className={`rounded-[16px] border p-3 text-left transition-all duration-200 cursor-pointer ${
                  selected
                    ? "border-option-line bg-option-selected shadow-bento-soft"
                    : "border-bento-line bg-wash/40 hover:border-option-line hover:bg-card"
                }`}
              >
                <p className="text-sm font-semibold text-text">
                  {option.title}
                </p>
                <p className="mt-1 text-xs text-ink-2">{option.description}</p>
              </button>
            );
          })}
        </div>
        <SettingContainer
          title={t("flow.formats.preserveWords")}
          description={t("flow.formats.preserveWordsDesc")}
          grouped={true}
        >
          <Switch
            checked={preserveWords}
            onChange={(checked) => updateSetting("preserve_words", checked)}
            ariaLabel={t("flow.formats.preserveWords")}
          />
        </SettingContainer>
      </SettingsGroup>

      <div className="space-y-3">
        <h2 className="px-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink-3">
          {t("flow.formats.title")}
        </h2>
        {formats.length === 0 ? (
          <p className="px-1.5 text-sm text-ink-3">{t("flow.formats.empty")}</p>
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {formats.map((format) => {
              const Icon = ICONS[format.icon] ?? Wand2;
              const active = format.id === activeId;
              return (
                <div
                  key={format.id}
                  className={`group flex flex-col justify-between rounded-[20px] border p-4 transition-all duration-200 hover:-translate-y-0.5 ${
                    active
                      ? "border-option-line bg-option-selected shadow-bento"
                      : "border-bento-line bg-card shadow-bento-soft hover:border-card-hover-border"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-[12px] ${
                            active
                              ? "bg-pill-active text-pill-active-fg"
                              : "bg-wash text-logo-primary"
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-text">
                            {format.name}
                          </p>
                          <p className="text-[11px] uppercase tracking-wide text-ink-3">
                            {modeLabel(format.mode)}
                          </p>
                        </div>
                      </div>
                      {active && (
                        <span className="rounded-full bg-chip-active px-2 py-0.5 text-[11px] font-semibold text-chip-active-fg">
                          {t("flow.common.active")}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-xs text-ink-2">
                      {format.description}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center gap-1.5">
                    {!active && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          updateSetting("active_format_id", format.id)
                        }
                      >
                        {t("flow.common.use")}
                      </Button>
                    )}
                    <button
                      type="button"
                      title={t("flow.common.edit")}
                      aria-label={t("flow.common.edit")}
                      onClick={() => openEdit(format)}
                      className="rounded-md p-2 text-ink-3 hover:bg-wash hover:text-text cursor-pointer"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      title={t("flow.common.duplicate")}
                      aria-label={t("flow.common.duplicate")}
                      onClick={() => handleDuplicate(format)}
                      className="rounded-md p-2 text-ink-3 hover:bg-wash hover:text-text cursor-pointer"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      title={t("flow.common.export")}
                      aria-label={t("flow.common.export")}
                      onClick={() => handleExport([format])}
                      className="rounded-md p-2 text-ink-3 hover:bg-wash hover:text-text cursor-pointer"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                    {!format.builtin && (
                      <button
                        type="button"
                        title={t("flow.common.delete")}
                        aria-label={t("flow.common.delete")}
                        onClick={() => handleDelete(format)}
                        className="rounded-md p-2 text-ink-3 hover:bg-error-wash hover:text-error cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        title={
          isNew
            ? t("flow.formats.editorTitleNew")
            : t("flow.formats.editorTitleEdit")
        }
        closeLabel={t("flow.common.close")}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>
              {t("flow.common.cancel")}
            </Button>
            <Button variant="primary" onClick={handleSave}>
              {t("flow.formats.save")}
            </Button>
          </div>
        }
      >
        {editing && (
          <div className="max-h-[65vh] space-y-4 overflow-y-auto pe-1">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-2">
                  {t("flow.formats.name")}
                </label>
                <Input
                  value={editing.name}
                  onChange={(e) =>
                    setEditing({ ...editing, name: e.target.value })
                  }
                  placeholder={t("flow.formats.namePlaceholder")}
                  className="w-full"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-2">
                  {t("flow.formats.icon")}
                </label>
                <Dropdown
                  options={ICON_KEYS.map((key) => ({
                    value: key,
                    label: key,
                  }))}
                  selectedValue={editing.icon}
                  onSelect={(value) => setEditing({ ...editing, icon: value })}
                  className="w-full"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink-2">
                {t("flow.formats.description")}
              </label>
              <Input
                value={editing.description}
                onChange={(e) =>
                  setEditing({ ...editing, description: e.target.value })
                }
                placeholder={t("flow.formats.descriptionPlaceholder")}
                className="w-full"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-2">
                  {t("flow.formats.tone")}
                </label>
                <Input
                  value={editing.tone}
                  onChange={(e) =>
                    setEditing({ ...editing, tone: e.target.value })
                  }
                  placeholder={t("flow.formats.tonePlaceholder")}
                  className="w-full"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-2">
                  {t("flow.formats.outputLanguage")}
                </label>
                <Input
                  value={editing.output_language}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      output_language: e.target.value,
                    })
                  }
                  placeholder={t("flow.formats.outputLanguagePlaceholder")}
                  className="w-full"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink-2">
                {t("flow.formats.instructions")}
              </label>
              <Textarea
                value={editing.system_instruction}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    system_instruction: e.target.value,
                  })
                }
                placeholder={t("flow.formats.instructionsPlaceholder")}
                className="w-full min-h-[110px]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink-2">
                {t("flow.formats.rules")}
              </label>
              <Textarea
                value={(editing.formatting_rules ?? []).join("\n")}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    formatting_rules: e.target.value
                      .split("\n")
                      .map((line) => line.trim())
                      .filter(Boolean),
                  })
                }
                placeholder={t("flow.formats.rulesPlaceholder")}
                className="w-full min-h-[70px]"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-2">
                  {t("flow.formats.exampleInput")}
                </label>
                <Textarea
                  value={editing.example_input}
                  onChange={(e) =>
                    setEditing({ ...editing, example_input: e.target.value })
                  }
                  className="w-full min-h-[70px]"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-2">
                  {t("flow.formats.exampleOutput")}
                </label>
                <Textarea
                  value={editing.example_output}
                  onChange={(e) =>
                    setEditing({ ...editing, example_output: e.target.value })
                  }
                  className="w-full min-h-[70px]"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-2">
                  {t("flow.formats.provider")}
                </label>
                <Dropdown
                  options={[
                    { value: "", label: t("flow.formats.providerDefault") },
                    ...providers.map((p) => ({ value: p.id, label: p.label })),
                  ]}
                  selectedValue={editing.provider_id ?? ""}
                  onSelect={(value) =>
                    setEditing({
                      ...editing,
                      provider_id: value || null,
                    })
                  }
                  className="w-full"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-2">
                  {t("flow.formats.model")}
                </label>
                <Input
                  value={editing.model ?? ""}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      model: e.target.value || null,
                    })
                  }
                  placeholder={t("flow.formats.modelPlaceholder")}
                  className="w-full"
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                checked={editing.preserve_words === null}
                onChange={(inherit) =>
                  setEditing({
                    ...editing,
                    preserve_words: inherit ? null : true,
                  })
                }
                ariaLabel={t("flow.formats.preserveWordsInherit")}
              />
              <span className="text-xs text-ink-2">
                {t("flow.formats.preserveWordsInherit")}
              </span>
              {editing.preserve_words !== null && (
                <Switch
                  checked={Boolean(editing.preserve_words)}
                  onChange={(checked) =>
                    setEditing({ ...editing, preserve_words: checked })
                  }
                  ariaLabel={t("flow.formats.preserveWords")}
                />
              )}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
};
