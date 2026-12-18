import React from "react";

interface SettingsGroupProps {
  title?: string;
  description?: string;
  children: React.ReactNode;
}

export const SettingsGroup: React.FC<SettingsGroupProps> = ({
  title,
  description,
  children,
}) => {
  return (
    <div className="space-y-2.5">
      {title && (
        <div className="px-1.5">
          <h2 className="text-[11px] font-semibold text-ink-3 uppercase tracking-[0.14em]">
            {title}
          </h2>
          {description && (
            <p className="text-xs text-ink-3 mt-1 leading-relaxed">
              {description}
            </p>
          )}
        </div>
      )}
      <div className="bento-card overflow-hidden">
        <div className="divide-y divide-bento-line">{children}</div>
      </div>
    </div>
  );
};
