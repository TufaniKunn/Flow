import { listen } from "@tauri-apps/api/event";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import "./RecordingOverlay.css";
import { commands, events } from "@/bindings";
import type {
  Notice,
  StreamPhase,
  StreamPhaseEvent,
  StreamTextEvent,
  StreamWorkKind,
} from "@/bindings";
import { NoticeBadgeIcon } from "@/components/icons/NoticeBadgeIcon";
import i18n, { syncLanguageFromSettings } from "@/i18n";
import { noticeDisplay } from "@/lib/notices";
import type { ModelStateEvent } from "@/lib/types/events";
import { getLanguageDirection } from "@/lib/utils/rtl";

type OverlayState =
  | "recording"
  | "streaming"
  | "transcribing"
  | "processing"
  | "notice"
  | "live_notice"
  | "fallback";

const isNoticeState = (state: OverlayState) =>
  state === "notice" || state === "live_notice";

// Number of reactive bars in the minimal waveform.
const WAVE_BARS = 9;

const SLOW_MODEL_LOAD_MS = 2000;
const OVERLAY_FADE_MS = 300;
// 13px padding on each side, the 16px badge and its 7px gap.
const NOTICE_PILL_CHROME = 49;

interface FallbackPayload {
  transcript: string;
  error: string;
}

interface RecordingOverlayProps {
  initialState?: OverlayState;
  initialFallback?: FallbackPayload | null;
  initialNotice?: Notice | null;
}

const RecordingOverlay: React.FC<RecordingOverlayProps> = ({
  initialState,
  initialFallback = null,
  initialNotice = null,
}) => {
  const { t } = useTranslation();
  const [isVisible, setIsVisible] = useState(initialState !== undefined);
  const [state, setState] = useState<OverlayState>(initialState ?? "recording");
  const [captureReady, setCaptureReady] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelLoadSlow, setModelLoadSlow] = useState(false);
  const modelLoadTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const [loadNoticeShown, setLoadNoticeShown] = useState(false);
  const [levels, setLevels] = useState<number[]>(Array(WAVE_BARS).fill(0));
  const [streamText, setStreamText] = useState<StreamTextEvent>({
    committed: "",
    tentative: "",
  });
  const [phase, setPhase] = useState<StreamPhase>("listening");
  const [workKind, setWorkKind] = useState<StreamWorkKind>("transcribing");
  const [session, setSession] = useState(0);
  const [position, setPosition] = useState<"top" | "bottom">("bottom");
  const [overflowing, setOverflowing] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(initialNotice);
  const [noticeWidth, setNoticeWidth] = useState<number>();
  const [fallback, setFallback] = useState<FallbackPayload | null>(
    initialFallback,
  );
  const [fallbackError, setFallbackError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const noticeProbeRef = useRef<HTMLSpanElement>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const smoothedLevelsRef = useRef<number[]>(Array(16).fill(0));
  const capRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const direction = getLanguageDirection(i18n.language);

  useEffect(() => {
    const setupEventListeners = async () => {
      const unlistenNotice = await listen<Notice>("overlay-notice", (event) => {
        clearTimeout(fadeTimerRef.current);
        setNotice(event.payload);
      });

      const unlistenShow = await listen("show-overlay", async (event) => {
        const overlayState = event.payload as OverlayState;
        clearTimeout(fadeTimerRef.current);
        if (!isNoticeState(overlayState)) setNotice(null);
        if (overlayState === "recording" || overlayState === "streaming") {
          setCaptureReady(false);
          smoothedLevelsRef.current = Array(16).fill(0);
          setLevels(Array(WAVE_BARS).fill(0));
          setStreamText({ committed: "", tentative: "" });
          setFallback(null);
          setFallbackError(null);
          setRetrying(false);
        }

        await syncLanguageFromSettings();
        try {
          const settings = await commands.getAppSettings();
          if (settings.status === "ok") {
            setPosition(
              settings.data.overlay_position === "top" ? "top" : "bottom",
            );
          }
        } catch {
          // Keep the previous/default placement if settings can't be read.
        }
        setState(overlayState);
        if (overlayState === "streaming") {
          setPhase("listening");
          setWorkKind("transcribing");
          setLoadNoticeShown(false);
          setSession((s) => s + 1);
        }
        setIsVisible(true);
      });

      const unlistenHide = await listen("hide-overlay", () => {
        setIsVisible(false);
        setCaptureReady(false);
        clearTimeout(fadeTimerRef.current);
        fadeTimerRef.current = setTimeout(() => {
          setNotice(null);
          setStreamText({ committed: "", tentative: "" });
          setFallback(null);
          setFallbackError(null);
          setRetrying(false);
        }, OVERLAY_FADE_MS);
      });

      const unlistenFallback = await listen<FallbackPayload>(
        "flow-post-process-failed",
        (event) => {
          clearTimeout(fadeTimerRef.current);
          setNotice(null);
          setFallback(event.payload);
          setFallbackError(null);
          setRetrying(false);
          setState("fallback");
          setIsVisible(true);
        },
      );

      const unlistenReady = await listen("recording-ready", () => {
        setCaptureReady(true);
      });

      const unlistenLevel = await listen<number[]>("mic-level", (event) => {
        const newLevels = event.payload as number[];
        const smoothed = smoothedLevelsRef.current.map((prev, i) => {
          const target = newLevels[i] || 0;
          return prev * 0.7 + target * 0.3;
        });
        smoothedLevelsRef.current = smoothed;
        setLevels(smoothed.slice(0, WAVE_BARS));
      });

      const unlistenStream = await events.streamTextEvent.listen((event) => {
        setStreamText(event.payload);
      });

      const unlistenPhase = await events.streamPhaseEvent.listen((event) => {
        const payload: StreamPhaseEvent = event.payload;
        setPhase(payload.phase);
        if (payload.kind) setWorkKind(payload.kind);
      });

      const unlistenModel = await listen<ModelStateEvent>(
        "model-state-changed",
        (event) => {
          const type = event.payload.event_type;
          if (type === "loading_started") {
            clearTimeout(modelLoadTimerRef.current);
            setModelLoading(true);
            setModelLoadSlow(false);
            modelLoadTimerRef.current = setTimeout(
              () => setModelLoadSlow(true),
              SLOW_MODEL_LOAD_MS,
            );
          } else if (
            type === "loading_completed" ||
            type === "loading_failed"
          ) {
            clearTimeout(modelLoadTimerRef.current);
            setModelLoading(false);
            setModelLoadSlow(false);
          }
        },
      );

      return () => {
        unlistenNotice();
        unlistenShow();
        unlistenHide();
        unlistenFallback();
        unlistenReady();
        unlistenLevel();
        unlistenStream();
        unlistenPhase();
        unlistenModel();
        clearTimeout(modelLoadTimerRef.current);
        clearTimeout(fadeTimerRef.current);
      };
    };

    setupEventListeners();
  }, []);

  useLayoutEffect(() => {
    const el = capRef.current;
    if (!el) return;
    setOverflowing(el.scrollHeight > el.clientHeight + 1);
    if (pinnedRef.current) el.scrollTop = el.scrollHeight;
  }, [streamText]);

  useEffect(() => {
    if (modelLoadSlow && state === "streaming") setLoadNoticeShown(true);
  }, [modelLoadSlow, state, session]);

  useEffect(() => {
    pinnedRef.current = true;
    setOverflowing(false);
  }, [session]);

  const shownNotice =
    notice && isNoticeState(state)
      ? notice
      : state === "notice"
        ? notice
        : null;
  const noticeTitle = shownNotice
    ? t(noticeDisplay(shownNotice.code).title)
    : "";

  useLayoutEffect(() => {
    const probe = noticeProbeRef.current;
    if (!probe) return;
    setNoticeWidth(
      Math.ceil(probe.getBoundingClientRect().width) + NOTICE_PILL_CHROME,
    );
  }, [noticeTitle, isVisible]);

  if (!isVisible && !shownNotice && !fallback) return null;

  const handleStreamScroll = () => {
    const el = capRef.current;
    if (!el) return;
    pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 16;
  };

  const handleRetry = async () => {
    setRetrying(true);
    setFallbackError(null);
    try {
      const result = await commands.retryPostProcess();
      if (result.status === "error") {
        setFallbackError(result.error);
        setRetrying(false);
      }
    } catch (error) {
      setFallbackError(String(error));
      setRetrying(false);
    }
  };

  const handlePasteOriginal = async () => {
    setRetrying(true);
    setFallbackError(null);
    try {
      const result = await commands.pasteOriginalTranscript();
      if (result.status === "error") {
        setFallbackError(result.error);
        setRetrying(false);
      }
    } catch (error) {
      setFallbackError(String(error));
      setRetrying(false);
    }
  };

  const handleCancelFallback = () => {
    commands.cancelPostProcessFallback().catch(() => {});
  };

  const transcribingLabel = modelLoading
    ? t("overlay.loadingModel")
    : t("overlay.transcribing");

  // ---- Shared building blocks ----
  const waveform = (
    <div className={`swave ${captureReady ? "ready" : "arming"}`}>
      {levels.map((v, i) => (
        <i
          key={i}
          style={{
            height: `${Math.max(3, Math.min(18, 3 + Math.pow(v, 0.7) * 15))}px`,
          }}
        />
      ))}
    </div>
  );

  const cancelBtn = (
    <button
      className="sx"
      aria-label={t("overlay.cancel")}
      title={t("overlay.cancel")}
      onClick={() => commands.cancelOperation()}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="M4.5 4.5 L11.5 11.5 M11.5 4.5 L4.5 11.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );

  const finishBtn = (
    <button
      className="sx sfinish"
      aria-label={t("overlay.finish")}
      title={t("overlay.finish")}
      onClick={() => commands.finishRecording().catch(() => {})}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="M3.8 8.3 L6.7 11.1 L12.2 5.2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
    </button>
  );

  const listeningRow = (
    <div className="sbase minimal">
      {waveform}
      <div className="scontrols">
        {finishBtn}
        {cancelBtn}
      </div>
    </div>
  );

  const workingRow = (label: string) => (
    <div className="sbase minimal sworking">
      <span className="sspinner" />
      <span className="swork-label">{label}</span>
      {cancelBtn}
    </div>
  );

  const noticeRow = (
    <div className="sbase snotice">
      <NoticeBadgeIcon className="nglyph" />
      <span className="nlabel">{noticeTitle}</span>
    </div>
  );
  const noticeProbe = shownNotice && (
    <span ref={noticeProbeRef} className="nlabel nprobe" aria-hidden="true">
      {noticeTitle}
    </span>
  );
  const noticeClass = shownNotice ? `cnotice level-${shownNotice.level}` : "";
  const dismissNotice = shownNotice
    ? () => commands.dismissOverlayNotice()
    : undefined;

  // ---- Fallback card: AI post-processing failed ----
  if (state === "fallback" && fallback) {
    return (
      <div
        dir={direction}
        className={`ov-stage ${position} ov-fade ${isVisible ? "show" : ""}`}
      >
        <div className="fcard">
          <div className="fcard-head">
            <NoticeBadgeIcon className="nglyph" />
            <div className="fcard-text">
              <p className="ftitle">{t("overlay.fallbackTitle")}</p>
              <p className="fmsg">
                {retrying
                  ? t("overlay.fallbackRetrying")
                  : (fallbackError ?? fallback.error)}
              </p>
            </div>
          </div>
          <div className="fcard-actions">
            <button
              type="button"
              className="fbtn fbtn-primary"
              disabled={retrying}
              onClick={handleRetry}
            >
              {retrying
                ? t("overlay.fallbackRetrying")
                : t("overlay.fallbackRetry")}
            </button>
            <button
              type="button"
              className="fbtn"
              disabled={retrying}
              onClick={handlePasteOriginal}
            >
              {t("overlay.fallbackPasteOriginal")}
            </button>
            <button
              type="button"
              className="fbtn fbtn-ghost"
              disabled={retrying}
              onClick={handleCancelFallback}
            >
              {t("overlay.fallbackCancel")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ---- Live overlay: a pill that opens into a panel ----
  const liveNotice = state === "live_notice" ? shownNotice : null;
  if (state === "streaming" || liveNotice) {
    const hasText =
      streamText.committed.length > 0 || streamText.tentative.length > 0;
    const working = !liveNotice && phase === "working";
    const noticeText =
      liveNotice && !hasText
        ? (noticeDisplay(liveNotice.code).explanation?.(t) ?? liveNotice.detail)
        : null;
    const loadingNotice = !liveNotice && modelLoadSlow && !working && !hasText;
    const open = liveNotice
      ? hasText || !!noticeText
      : hasText || loadingNotice || (loadNoticeShown && !working);
    const collapsed = working && !hasText;

    return (
      <div dir={direction} className={`ov-stage ${position}`}>
        {noticeProbe}
        <div
          key={session}
          className={`scard ${open ? "open" : ""} ${collapsed ? "working" : ""} ${
            isVisible ? "" : "leaving"
          } ${noticeClass}`}
          style={liveNotice && !open ? { width: noticeWidth } : undefined}
          onClick={dismissNotice}
        >
          <div className="stext">
            <div className="stext-clip">
              <div
                className={`stext-cap ${overflowing ? "overflowing" : ""}`}
                ref={capRef}
                onScroll={handleStreamScroll}
              >
                <p>
                  {loadingNotice && (
                    <span className="sloading">
                      {t("overlay.loadingModel")}
                    </span>
                  )}
                  {noticeText && <span className="ndetail">{noticeText}</span>}
                  <span className="committed">
                    {streamText.committed ? streamText.committed + " " : ""}
                  </span>
                  <span className="tentative">{streamText.tentative}</span>
                  {!working && !loadingNotice && !liveNotice && (
                    <span className="scaret" />
                  )}
                </p>
              </div>
            </div>
          </div>
          {liveNotice
            ? noticeRow
            : working
              ? workingRow(
                  workKind === "polishing"
                    ? t("overlay.processing")
                    : transcribingLabel,
                )
              : listeningRow}
        </div>
      </div>
    );
  }

  // ---- Minimal overlay: one compact pill ----
  const working = state === "transcribing" || state === "processing";
  const workLabel =
    state === "processing" ? t("overlay.processing") : transcribingLabel;

  return (
    <div
      dir={direction}
      className={`ov-stage ${position} ov-fade ${isVisible ? "show" : ""}`}
    >
      {noticeProbe}
      <div
        className={`scard compact ${working && isVisible ? "cworking" : ""} ${noticeClass}`}
        style={shownNotice ? { width: noticeWidth } : undefined}
        onClick={dismissNotice}
      >
        {shownNotice
          ? noticeRow
          : working
            ? workingRow(workLabel)
            : listeningRow}
      </div>
    </div>
  );
};

export default RecordingOverlay;
