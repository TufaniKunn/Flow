import React from "react";
import { useTranslation } from "react-i18next";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  BookOpenText,
  CircleHelp,
  Cpu,
  FlaskConical,
  History,
  Home,
  Keyboard,
  LayoutTemplate,
  Monitor,
  Moon,
  RefreshCw,
  Settings,
  Sun,
} from "lucide-react";
import type { Theme } from "@/bindings";
import { commands } from "@/bindings";
import { FlowWordmark } from "./flow/FlowWordmark";
import { Tooltip } from "./ui/Tooltip";
import { useSettings } from "../hooks/useSettings";
import { applyTheme } from "@/lib/utils/theme";
import { HistorySettings } from "./settings";
import {
  FormatsSettings,
  DictionarySettings,
  ShortcutsSettings,
  FlowSettings,
} from "./flow";

export type SidebarSection = keyof typeof SECTIONS_CONFIG;

interface IconProps {
  width?: number | string;
  height?: number | string;
  size?: number | string;
  className?: string;
  [key: string]: any;
}

interface SectionConfig {
  labelKey: string;
  icon: React.ComponentType<IconProps>;
  /** `null` when App renders the section itself (Home, AI Models, Debug). */
  component: React.ComponentType | null;
  enabled: (settings: any) => boolean;
}

export const SECTIONS_CONFIG = {
  home: {
    labelKey: "sidebar.home",
    icon: Home,
    component: null,
    enabled: () => true,
  },
  history: {
    labelKey: "sidebar.history",
    icon: History,
    component: HistorySettings,
    enabled: () => true,
  },
  models: {
    labelKey: "sidebar.aiModels",
    icon: Cpu,
    component: null,
    enabled: () => true,
  },
  formats: {
    labelKey: "sidebar.formats",
    icon: LayoutTemplate,
    component: FormatsSettings,
    enabled: () => true,
  },
  dictionary: {
    labelKey: "sidebar.dictionary",
    icon: BookOpenText,
    component: DictionarySettings,
    enabled: () => true,
  },
  shortcuts: {
    labelKey: "sidebar.shortcuts",
    icon: Keyboard,
    component: ShortcutsSettings,
    enabled: () => true,
  },
  settings: {
    labelKey: "sidebar.settings",
    icon: Settings,
    component: FlowSettings,
    enabled: () => true,
  },
  debug: {
    labelKey: "sidebar.debug",
    icon: FlaskConical,
    component: null,
    enabled: (settings) => settings?.debug_mode ?? false,
  },
} as const satisfies Record<string, SectionConfig>;

interface SidebarProps {
  activeSection: SidebarSection;
  onSectionChange: (section: SidebarSection) => void;
}

const NEXT_THEME: Record<Theme, Theme> = {
  system: "light",
  light: "dark",
  dark: "system",
};

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSectionChange,
}) => {
  const { t } = useTranslation();
  const { settings, updateSetting } = useSettings();
  const theme: Theme = settings?.theme ?? "system";

  const availableSections = Object.entries(SECTIONS_CONFIG)
    .filter(([_, config]) => config.enabled(settings))
    .map(([id, config]) => ({ id: id as SidebarSection, ...config }));

  const ThemeIcon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  const themeLabel = t(
    theme === "light"
      ? "flow.utility.themeLight"
      : theme === "dark"
        ? "flow.utility.themeDark"
        : "flow.utility.themeSystem",
  );

  const cycleTheme = () => {
    const next = NEXT_THEME[theme];
    applyTheme(next);
    void updateSetting("theme", next);
  };

  const openHelp = () => {
    void openUrl("https://github.com/sahilshaikh/flow#readme").catch(() => {});
  };

  const checkUpdates = () => {
    void commands.triggerUpdateCheck().catch(() => {});
  };

  return (
    <aside className="bento-rail flex h-full w-[68px] flex-none flex-col items-center px-2 py-3">
      <div className="flex h-[40px] w-[40px] items-center justify-center">
        <FlowWordmark compact />
      </div>

      <nav className="mt-4 flex w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {availableSections.map((section) => {
          const Icon = section.icon;
          const isActive = activeSection === section.id;
          const label = t(section.labelKey);

          return (
            <Tooltip key={section.id} text={label} placement="right">
              <button
                type="button"
                aria-label={label}
                aria-current={isActive ? "page" : undefined}
                onClick={() => onSectionChange(section.id)}
                className={`a-press flex h-[40px] w-[40px] cursor-pointer items-center justify-center rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
                  isActive
                    ? "bg-rail-active text-rail-active-fg"
                    : "text-rail-icon hover:bg-rail-hover hover:text-text"
                }`}
              >
                <Icon
                  key={isActive ? "active" : "idle"}
                  width={19}
                  height={19}
                  className={`shrink-0 ${isActive ? "a-pop" : ""}`}
                  strokeWidth={isActive ? 2.2 : 1.9}
                />
              </button>
            </Tooltip>
          );
        })}
      </nav>

      <div className="mt-3 flex w-full flex-col items-center gap-1.5">
        <Tooltip text={themeLabel} placement="right">
          <button
            type="button"
            aria-label={themeLabel}
            onClick={cycleTheme}
            className="a-press flex h-[40px] w-[40px] cursor-pointer items-center justify-center rounded-full text-rail-icon transition-colors duration-200 hover:bg-rail-hover hover:text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <ThemeIcon
              key={theme}
              width={18}
              height={18}
              strokeWidth={1.9}
              className="a-pop"
            />
          </button>
        </Tooltip>
        <Tooltip text={t("flow.utility.updates")} placement="right">
          <button
            type="button"
            aria-label={t("flow.utility.updates")}
            onClick={checkUpdates}
            className="a-press flex h-[40px] w-[40px] cursor-pointer items-center justify-center rounded-full text-rail-icon transition-colors duration-200 hover:bg-rail-hover hover:text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <RefreshCw width={18} height={18} strokeWidth={1.9} />
          </button>
        </Tooltip>
        <Tooltip text={t("flow.utility.help")} placement="right">
          <button
            type="button"
            aria-label={t("flow.utility.help")}
            onClick={openHelp}
            className="a-press flex h-[40px] w-[40px] cursor-pointer items-center justify-center rounded-full text-rail-icon transition-colors duration-200 hover:bg-rail-hover hover:text-text focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <CircleHelp width={18} height={18} strokeWidth={1.9} />
          </button>
        </Tooltip>
      </div>
    </aside>
  );
};
