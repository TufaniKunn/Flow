import React from "react";

interface FlowWordmarkProps {
  className?: string;
  /** Show only the gradient mark, without the wordmark. */
  compact?: boolean;
}

/** The Flow brand mark: a clean waveform tile and the Flow wordmark. */
export const FlowWordmark: React.FC<FlowWordmarkProps> = ({
  className = "",
  compact = false,
}) => {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <span
        className={`flex items-center justify-center text-white shadow-logo ${
          compact
            ? "h-[40px] w-[40px] rounded-[13px]"
            : "h-9 w-9 rounded-[12px]"
        }`}
        style={{
          background:
            "linear-gradient(145deg, var(--color-logo-primary), color-mix(in srgb, var(--color-logo-primary) 58%, #0b1220))",
        }}
      >
        <svg
          width={compact ? 20 : 19}
          height={compact ? 20 : 19}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M5 10v4" />
          <path d="M9 7v10" />
          <path d="M13 4v16" />
          <path d="M17 8v8" />
          <path d="M21 11v2" />
        </svg>
      </span>
      {!compact && (
        // eslint-disable-next-line i18next/no-literal-string
        <span className="text-[17px] font-semibold tracking-tight text-text">
          Flow
        </span>
      )}
    </div>
  );
};
