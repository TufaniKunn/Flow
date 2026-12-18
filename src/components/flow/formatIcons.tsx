import type { LucideIcon } from "lucide-react";
import {
  AlignLeft,
  BookOpen,
  Briefcase,
  Code,
  FileText,
  GraduationCap,
  Languages,
  List,
  Mail,
  Maximize2,
  Megaphone,
  MessageSquare,
  Mic,
  Scissors,
  Smile,
  Sparkles,
  SpellCheck,
  Users,
  Wand2,
  Wrench,
} from "lucide-react";

export type FormatIconComponent = LucideIcon;

export const FORMAT_ICONS: Record<string, FormatIconComponent> = {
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

export const FORMAT_ICON_KEYS = Object.keys(FORMAT_ICONS);

export const getFormatIcon = (icon: string): FormatIconComponent =>
  FORMAT_ICONS[icon] ?? Wand2;
