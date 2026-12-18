import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Cloud,
  Copy,
  Mic,
  ShieldCheck,
  Sparkles,
  Waves,
  Zap,
} from "lucide-react";
import { commands, events, type HistoryEntry } from "@/bindings";
import { useSettings } from "@/hooks/useSettings";
import { useOsType } from "@/hooks/useOsType";
import { formatKeyCombination } from "@/lib/utils/keyboard";
import { notify } from "@/stores/noticeStore";
import { copyToClipboard } from "@/components/settings/history/clipboard";
import { getFormatIcon } from "./formatIcons";

interface FlowHomeProps {
  onNavigate: (
    section: "history" | "formats" | "models" | "shortcuts" | "settings",
  ) => void;
}

const BRAND = "Flow";

const Waveform: React.FC<{ active: boolean }> = ({ active }) => (
  <div className="flex h-9 items-center gap-[5px]" aria-hidden="true">
    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => (
      <span
        key={i}
        className="bento-wave-bar w-[4px] rounded-full bg-white/85 transition-all duration-300"
        style={{
          height: active ? `${12 + ((i * 7) % 20)}px` : "6px",
          animation: active
            ? `flow-wave 0.9s ease-in-out ${i * 0.07}s infinite alternate`
            : undefined,
          opacity: active ? 1 : 0.4,
        }}
      />
    ))}
  </div>
);

const HeroKeycap: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="inline-flex items-center rounded-lg border border-white/25 bg-white/10 px-2.5 py-1 text-[12px] font-semibold tracking-wide text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-sm">
    {children}
  </kbd>
);

export const FlowHome: React.FC<FlowHomeProps> = ({ onNavigate }) => {
  const { t } = useTranslation();
  const { settings, updateSetting } = useSettings();
  const osType = useOsType();
  const [recording, setRecording] = useState(false);
  const [locked, setLocked] = useState(false);
  const [recent, setRecent] = useState<HistoryEntry[]>([]);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  useEffect(() => {
    const off = events.recordingStateEvent.listen(({ payload }) => {
      if (payload.phase === "started") {
        setRecording(true);
        setLocked(false);
      } else if (payload.phase === "locked") {
        setRecording(true);
        setLocked(true);
      } else {
        setRecording(false);
        setLocked(false);
      }
    });
    return () => {
      off.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    const off = listen<{ format_id: string; format_name: string }>(
      "flow-format-detected",
      ({ payload }) => {
        notify({
          title: t("flow.home.detectedTitle", { name: payload.format_name }),
        });
      },
    );
    return () => {
      off.then((fn) => fn());
    };
  }, [t]);

  const loadRecent = useCallback(async () => {
    try {
      const result = await commands.getHistoryEntries(null, 3);
      if (result.status === "ok") {
        setRecent(
          result.data.entries.filter((e) => e.transcription_text.trim()),
        );
      }
    } catch (error) {
      console.error("Failed to load recent history:", error);
    }
  }, []);

  useEffect(() => {
    loadRecent();
    const off = events.historyUpdatePayload.listen(() => loadRecent());
    return () => {
      off.then((fn) => fn());
    };
  }, [loadRecent]);

  const formats = settings?.formats ?? [];
  const activeFormat =
    formats.find((f) => f.id === settings?.active_format_id) ?? formats[0];
  const provider = settings?.post_process_providers?.find(
    (p) => p.id === settings?.post_process_provider_id,
  );
  const providerId = settings?.post_process_provider_id ?? "";
  const model = settings?.post_process_models?.[providerId] ?? "";
  const apiKey = settings?.post_process_api_keys?.[providerId] ?? "";
  const aiActive = settings?.post_process_enabled ?? false;
  const correction = settings?.correction_level ?? "smart";
  const keyOptional =
    providerId === "apple_intelligence" || providerId === "custom";
  const providerReady =
    !!provider && model.trim() !== "" && (keyOptional || apiKey.trim() !== "");
  const cloudProcessing = aiActive && providerReady;
  const shortcut = settings?.bindings?.transcribe?.current_binding ?? "";
  const aiShortcut =
    settings?.bindings?.transcribe_with_post_process?.current_binding ?? "";
  const showSetup = aiActive && !providerReady;

  const ActiveFormatIcon = getFormatIcon(activeFormat?.icon ?? "sparkles");

  const correctionLabel = (() => {
    switch (correction) {
      case "original":
        return t("flow.formats.correctionOriginal");
      case "basic":
        return t("flow.formats.correctionBasic");
      case "advanced":
        return t("flow.formats.correctionAdvanced");
      default:
        return t("flow.formats.correctionSmart");
    }
  })();

  const modeLabel = (mode?: string) => {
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

  const handleCopy = async (entry: HistoryEntry) => {
    const text = entry.post_processed_text?.trim() || entry.transcription_text;
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(entry.id);
      window.setTimeout(
        () => setCopiedId((id) => (id === entry.id ? null : id)),
        1600,
      );
      notify({ title: t("flow.home.copied") });
    }
  };

  const heroStatusText = recording
    ? locked
      ? t("flow.home.statusLocked")
      : t("flow.home.statusRecording")
    : t("flow.home.ready");

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-4 animate-[flow-rise_240ms_ease-out]">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 px-1">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">
            <span>{BRAND}</span>
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
            <span className="text-logo-primary">{t("sidebar.home")}</span>
          </div>
          <h1 className="mt-2 text-[32px] font-semibold leading-[1.08] tracking-[-0.03em] text-text sm:text-[42px]">
            {t("flow.home.greeting")}
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-2">
            {t("flow.home.subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-2 pb-1">
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors duration-200 ${
              recording
                ? "border-recording-border bg-recording text-logo-primary"
                : "border-line bg-card/80 text-ink-2"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                recording ? "animate-pulse bg-logo-primary" : "bg-moss"
              }`}
            />
            {heroStatusText}
          </span>
        </div>
      </div>

      {/* Format pill selector */}
      <div className="bento-card flex flex-wrap items-center gap-2 px-3.5 py-2.5">
        <div className="flex items-center gap-1.5 pe-1 text-xs font-semibold text-ink-3">
          <Sparkles className="h-3.5 w-3.5 text-logo-primary" />
          <span>{t("flow.home.activeFormat")}</span>
        </div>
        <div
          className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t("flow.home.formatPillLabel")}
        >
          {formats.map((format) => {
            const active = format.id === activeFormat?.id;
            return (
              <button
                key={format.id}
                type="button"
                aria-pressed={active}
                onClick={() => updateSetting("active_format_id", format.id)}
                className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium transition-colors duration-200 ${
                  active
                    ? "bg-pill-active text-pill-active-fg shadow-pill"
                    : "bg-pill-soft text-pill-idle-fg hover:bg-pill-hover hover:text-pill-hover-fg"
                }`}
              >
                {format.name}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => onNavigate("formats")}
          className="flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-ink-2 transition-colors hover:text-logo-primary"
        >
          {t("flow.home.changeFormat")}
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Bento grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Hero recording card */}
        <section className="bento-hero relative flex min-h-[280px] flex-col justify-between overflow-hidden p-6 sm:p-7 lg:col-span-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -end-16 -top-24 h-72 w-72 rounded-full bg-hero-blob-1 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-28 -start-10 h-64 w-64 rounded-full bg-hero-blob-2 blur-3xl"
          />
          <div className="relative flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/70">
              <span className="h-1.5 w-1.5 rounded-full bg-white/70" />
              {t("flow.home.heroEyebrow")}
            </span>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-semibold text-white/90 backdrop-blur-sm">
              {recording ? (
                <Waves className="h-3.5 w-3.5" />
              ) : (
                <Mic className="h-3.5 w-3.5" />
              )}
              {heroStatusText}
            </span>
          </div>

          <div className="relative mt-5 flex flex-wrap items-end justify-between gap-5">
            <div className="min-w-0 flex-1 basis-[280px]">
              <h2 className="max-w-lg text-[24px] font-semibold leading-[1.15] tracking-[-0.02em] text-white sm:text-[28px]">
                {t("flow.home.heroTitle")}
              </h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-white/70">
                {recording
                  ? locked
                    ? t("flow.home.heroLockedDesc")
                    : t("flow.home.heroRecordingDesc")
                  : t("flow.home.heroIdleDesc")}
              </p>
            </div>
            <div
              className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/12 text-white backdrop-blur-sm transition-all duration-300 ${
                recording ? "scale-105" : ""
              }`}
              style={
                recording
                  ? { animation: "flow-pulse-ring 1.6s ease-out infinite" }
                  : undefined
              }
            >
              {recording ? (
                <Waves className="h-7 w-7" />
              ) : (
                <Mic className="h-7 w-7" />
              )}
            </div>
          </div>

          <div className="relative mt-6 flex flex-wrap items-end justify-between gap-4 border-t border-white/12 pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <HeroKeycap>
                  {formatKeyCombination(shortcut, osType)}
                </HeroKeycap>
                <span className="text-xs text-white/70">
                  {t("flow.home.pressShortcut")}
                </span>
              </div>
              <Waveform active={recording} />
            </div>
            <button
              type="button"
              onClick={() => onNavigate("formats")}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-sm transition-colors duration-200 hover:bg-white/20"
            >
              <ActiveFormatIcon className="h-3.5 w-3.5" />
              {activeFormat?.name ?? t("flow.home.activeFormat")}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </section>

        {/* Active format card */}
        <section className="bento-card flex flex-col p-5 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[11px] bg-icon-tile text-logo-primary">
                <ActiveFormatIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-text">
                {t("flow.home.activeFormat")}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("formats")}
              className="flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-ink-2 transition-colors hover:text-logo-primary"
            >
              {t("flow.home.changeFormat")}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {activeFormat && (
            <div className="mt-4 flex-1 rounded-[16px] border border-inset-border bg-inset p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="text-lg font-semibold tracking-tight text-text">
                  {activeFormat.name}
                </p>
                <span className="rounded-full bg-tag-bg px-2.5 py-0.5 text-[11px] font-semibold text-pill-idle-fg">
                  {modeLabel(activeFormat.mode)}
                </span>
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">
                {activeFormat.description}
              </p>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-chip-idle-bg px-3 py-1 text-[11px] font-medium text-pill-idle-fg">
              {t("flow.home.correctionLabel")}: {correctionLabel}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-chip-idle-bg px-3 py-1 text-[11px] font-medium text-pill-idle-fg">
              {t("flow.home.appliedEveryDictation")}
            </span>
          </div>
        </section>

        {/* Writing engine card */}
        <button
          type="button"
          onClick={() => onNavigate("models")}
          className={`bento-card group cursor-pointer p-5 text-left transition-transform duration-200 hover:-translate-y-0.5 ${
            showSetup ? "lg:col-span-4" : "lg:col-span-6"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[11px] bg-icon-tile text-logo-primary">
                <Zap className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-text">
                {t("flow.home.aiStatus")}
              </h2>
            </div>
            {aiActive ? (
              providerReady ? (
                <CheckCircle2 className="h-4 w-4 text-moss" />
              ) : (
                <span className="rounded-full bg-warning-wash px-2.5 py-1 text-[11px] font-semibold text-warning">
                  {t("flow.home.notConfigured")}
                </span>
              )
            ) : (
              <span className="rounded-full bg-wash px-2.5 py-1 text-[11px] font-semibold text-ink-3">
                {t("flow.home.aiOff")}
              </span>
            )}
          </div>
          <p className="mt-3 text-[15px] font-semibold tracking-tight text-text">
            {aiActive && providerReady
              ? t("flow.home.aiOn", { provider: provider?.label ?? "", model })
              : aiActive
                ? t("flow.home.notConfigured")
                : t("flow.home.aiOff")}
          </p>
          <div className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-ink-3">
            {cloudProcessing ? (
              <Cloud className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
            ) : (
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-moss" />
            )}
            <span>
              {cloudProcessing
                ? t("flow.home.privacyCloudHint", {
                    provider: provider?.label ?? "",
                  })
                : t("flow.home.privacyLocalHint")}
            </span>
          </div>
          <div className="mt-4 flex items-center gap-1 text-xs font-semibold text-logo-primary opacity-80 transition-opacity group-hover:opacity-100">
            {t("flow.utility.engine")}
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </div>
        </button>

        {/* Shortcuts card */}
        <button
          type="button"
          onClick={() => onNavigate("shortcuts")}
          className={`bento-card group cursor-pointer p-5 text-left transition-transform duration-200 hover:-translate-y-0.5 ${
            showSetup ? "lg:col-span-4" : "lg:col-span-6"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[11px] bg-wash text-ink-2">
                <Sparkles className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-text">
                {t("flow.home.shortcutCard")}
              </h2>
            </div>
            <ArrowRight className="h-4 w-4 text-ink-3 transition-transform group-hover:translate-x-0.5" />
          </div>
          <div className="mt-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3 rounded-[14px] border border-line bg-wash/40 px-3 py-2">
              <span className="text-xs font-medium text-ink-2">
                {t("flow.home.shortcutRecord")}
              </span>
              <kbd className="rounded-lg border border-line-strong bg-card px-2 py-0.5 text-[11px] font-semibold text-text">
                {formatKeyCombination(shortcut, osType)}
              </kbd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-[14px] border border-line bg-wash/40 px-3 py-2">
              <span className="text-xs font-medium text-ink-2">
                {t("flow.home.shortcutAi")}
              </span>
              <kbd className="rounded-lg border border-line-strong bg-card px-2 py-0.5 text-[11px] font-semibold text-text">
                {formatKeyCombination(aiShortcut, osType)}
              </kbd>
            </div>
          </div>
        </button>

        {/* Setup / needs attention card (compact) */}
        {showSetup && (
          <section className="bento-card flex flex-col border-warning/30 bg-warning-wash/40 p-5 lg:col-span-4">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[11px] bg-warning/15 text-warning">
                <Sparkles className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-text">
                {t("flow.home.setupCardTitle")}
              </h2>
            </div>
            <p className="mt-3 flex-1 text-xs leading-relaxed text-ink-2">
              {t("flow.home.setupCardDesc")}
            </p>
            <button
              type="button"
              onClick={() => onNavigate("models")}
              className="mt-4 inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-full border border-pill-active bg-pill-active px-4 py-2 text-xs font-semibold text-pill-active-fg transition-opacity duration-200 hover:opacity-90"
            >
              {t("flow.home.configureAi")}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </section>
        )}

        {/* Recent transcriptions */}
        <section className="bento-card p-5 lg:col-span-12">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[11px] bg-wash text-ink-2">
                <Mic className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-text">
                {t("flow.home.recent")}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("history")}
              className="flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-ink-2 transition-colors hover:text-logo-primary"
            >
              {t("flow.home.viewAll")}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recent.length === 0 ? (
            <div className="mt-4 flex flex-col items-center justify-center rounded-[16px] border border-dashed border-line bg-wash/30 px-4 py-8 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-card text-ink-3 shadow-bento-soft">
                <Mic className="h-5 w-5" />
              </span>
              <p className="mt-3 text-sm font-semibold text-text">
                {t("flow.home.recentEmptyTitle")}
              </p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-ink-3">
                {t("flow.home.recentEmptyDesc")}
              </p>
            </div>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {recent.map((entry) => {
                const text =
                  entry.post_processed_text?.trim() || entry.transcription_text;
                return (
                  <div
                    key={entry.id}
                    className="group relative flex flex-col rounded-[16px] border border-line bg-wash/30 p-3.5 transition-colors duration-200 hover:border-card-hover-border hover:bg-wash/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-ink-3">
                        {entry.title}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleCopy(entry)}
                        aria-label={t("flow.home.copyText")}
                        title={t("flow.home.copyText")}
                        className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-card hover:text-text"
                      >
                        {copiedId === entry.id ? (
                          <Check className="h-3.5 w-3.5 text-moss" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                    <p className="mt-1 line-clamp-3 text-[13px] leading-5 text-text">
                      {text}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
