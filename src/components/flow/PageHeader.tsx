import React from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";

interface PageHeaderProps {
  /** Sidebar label key shown in the breadcrumb. */
  sectionKey: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

const BRAND = "Flow";

/** Breadcrumb, title and actions shared by every Flow page. */
export const PageHeader: React.FC<PageHeaderProps> = ({
  sectionKey,
  title,
  subtitle,
  actions,
}) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 px-1 pb-1">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">
          <span>{BRAND}</span>
          <ChevronRight className="h-3 w-3" aria-hidden="true" />
          <span className="text-logo-primary">{t(sectionKey)}</span>
        </div>
        <h1 className="mt-2 text-[28px] font-semibold leading-tight tracking-[-0.02em] text-text sm:text-[32px]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-2">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
};

export default PageHeader;
