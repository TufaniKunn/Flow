import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Cloud, Search, ShieldCheck, Sparkles } from "lucide-react";
import {
  commands,
  type HistoryEntry,
  type HistoryUpdatePayload,
} from "@/bindings";
import { events } from "@/bindings";
import { useSettings } from "@/hooks/useSettings";
import UpdateChecker from "@/components/update-checker";
import NoticeChip from "@/components/footer/NoticeChip";
import TranscriptionStatus from "@/components/footer/TranscriptionStatus";
import { requestHistorySearch } from "@/components/settings/history/HistorySettings";
import type { SidebarSection } from "@/components/Sidebar";

interface UtilityBarProps {
  onNavigate: (section: SidebarSection) => void;
}

const PROFILE_KEYS = ["speed", "balanced", "accuracy", "custom"] as const;

/** Floating app utility bar: global search, privacy status, engine info, notices and updates. */
export const UtilityBar: React.FC<UtilityBarProps> = ({ onNavigate }) => {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<HistoryEntry[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLFormElement>(null);
  const requestId = useRef(0);

  const trimmed = query.trim();

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!trimmed) {
      setResults(null);
      setSearching(false);
      return;
    }
    const current = ++requestId.current;
    setSearching(true);
    setOpen(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await commands.searchHistoryEntries(trimmed, 6);
        if (current !== requestId.current) return;
        if (result.status === "ok") {
          setResults(
            result.data.filter(
              (entry) =>
                entry.transcription_text.trim() ||
                entry.post_processed_text?.trim(),
            ),
          );
        } else {
          setResults([]);
        }
      } catch (error) {
        console.error("History search failed:", error);
        if (current === requestId.current) setResults([]);
      } finally {
        if (current === requestId.current) setSearching(false);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [trimmed]);

  // Refresh open results when history changes.
  useEffect(() => {
    if (!trimmed) return;
    const off = events.historyUpdatePayload.listen(
      (_event: { payload: HistoryUpdatePayload }) => {
        void commands.searchHistoryEntries(trimmed, 6).then((result) => {
          if (result.status === "ok") setResults(result.data);
        });
      },
    );
    return () => {
      off.then((fn) => fn());
    };
  }, [trimmed]);

  const goToHistory = (search: string) => {
    requestHistorySearch(search);
    onNavigate("history");
    setOpen(false);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!trimmed) return;
    goToHistory(trimmed);
  };

  const providerId = settings?.post_process_provider_id ?? "";
  const provider = settings?.post_process_providers?.find(
    (p) => p.id === providerId,
  );
  const model = settings?.post_process_models?.[providerId] ?? "";
  const apiKey = settings?.post_process_api_keys?.[providerId] ?? "";
  const aiActive = settings?.post_process_enabled ?? false;
  const keyOptional =
    providerId === "apple_intelligence" || providerId === "custom";
  const providerReady =
    !!provider && model.trim() !== "" && (keyOptional || apiKey.trim() !== "");
  const cloudProcessing = aiActive && providerReady;

  const profileKey = settings?.model_profile ?? "balanced";
  const profileLabel = useMemo(() => {
    const key = (PROFILE_KEYS as readonly string[]).includes(profileKey)
      ? profileKey
      : "balanced";
    return t(
      `flow.models.profile${key.charAt(0).toUpperCase()}${key.slice(1)}`,
    );
  }, [profileKey, t]);

  const engineSummary =
    aiActive && providerReady
      ? `${provider?.label ?? ""} · ${model}`
      : aiActive
        ? t("flow.home.notConfigured")
        : t("flow.home.aiOff");

  return (
    <div className="flex w-full items-center gap-3">
      <form
        ref={containerRef}
        onSubmit={handleSubmit}
        className="relative min-w-0 flex-1 max-w-[380px]"
      >
        <Search
          width={16}
          height={16}
          className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-3"
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => trimmed && setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setOpen(false);
              (event.target as HTMLInputElement).blur();
            }
          }}
          placeholder={t("flow.utility.searchPlaceholder")}
          aria-label={t("flow.utility.searchPlaceholder")}
          className="h-9 w-full rounded-full border border-line bg-field/60 pe-3 ps-9 text-[13px] text-text placeholder:text-ink-3 outline-none transition-[border-color,background-color,box-shadow] duration-200 focus:border-option-line focus:bg-field-active focus:ring-2 focus:ring-focus-ring-soft"
        />
        {open && trimmed && (
          <div className="a-menu-in bento-card absolute start-0 top-[calc(100%+8px)] z-50 w-[min(420px,calc(100vw-140px))] overflow-hidden p-1.5">
            {searching ? (
              <div className="px-3 py-2 text-xs text-ink-3">
                {t("common.loading")}
              </div>
            ) : results && results.length > 0 ? (
              <div className="max-h-72 overflow-y-auto">
                {results.map((entry) => {
                  const text =
                    entry.post_processed_text?.trim() ||
                    entry.transcription_text.trim();
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => goToHistory(trimmed)}
                      className="block w-full cursor-pointer rounded-xl px-3 py-2 text-start transition-colors duration-150 hover:bg-wash"
                    >
                      <span className="block truncate text-xs font-medium text-ink-3">
                        {entry.title}
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-[13px] leading-5 text-text">
                        {text}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="px-3 py-2 text-xs text-ink-3">
                {t("flow.utility.searchNoResults")}
              </div>
            )}
          </div>
        )}
      </form>

      <div className="ms-auto flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={() => onNavigate("models")}
          title={
            cloudProcessing
              ? t("flow.home.privacyCloudHint", {
                  provider: provider?.label ?? "",
                })
              : t("flow.home.privacyLocalHint")
          }
          className={`a-press hidden h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors duration-200 sm:flex ${
            cloudProcessing
              ? "border-warning/25 bg-warning-wash text-text"
              : "border-moss/25 bg-moss-wash text-text"
          }`}
        >
          {cloudProcessing ? (
            <Cloud className="h-3.5 w-3.5 text-warning" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 text-moss" />
          )}
          <span>
            {cloudProcessing
              ? t("flow.utility.cloud")
              : t("flow.utility.local")}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("models")}
          className="a-press hidden h-9 min-w-0 max-w-[260px] cursor-pointer items-center gap-2 rounded-full border border-line bg-wash/50 px-3 text-xs text-ink-2 transition-colors duration-200 hover:bg-wash hover:text-text md:flex"
          title={t("flow.utility.engine")}
        >
          <Sparkles
            className={`h-3.5 w-3.5 shrink-0 ${
              aiActive && providerReady ? "text-logo-primary" : "text-ink-3"
            }`}
          />
          <span className="truncate font-medium text-text">
            {engineSummary}
          </span>
          <span className="shrink-0 rounded-full bg-chip-idle-bg px-2 py-0.5 text-[11px] text-pill-idle-fg">
            {profileLabel}
          </span>
        </button>

        <div className="hidden items-center gap-3 text-xs text-ink-2 lg:flex">
          <TranscriptionStatus onShowHistory={() => onNavigate("history")} />
          <NoticeChip />
          <UpdateChecker />
        </div>
        <div className="flex items-center gap-3 text-xs text-ink-2 lg:hidden">
          <NoticeChip />
        </div>
      </div>
    </div>
  );
};

export default UtilityBar;
