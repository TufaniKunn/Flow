import React from "react";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?:
    | "primary"
    | "primary-soft"
    | "secondary"
    | "outline"
    | "warning"
    | "danger"
    | "danger-ghost"
    | "ghost";
  size?: "sm" | "md" | "lg";
}

export const Button: React.FC<ButtonProps> = ({
  children,
  className = "",
  variant = "primary",
  size = "md",
  ...props
}) => {
  const baseClasses =
    "a-press inline-flex items-center justify-center whitespace-nowrap font-semibold rounded-full border focus:outline-none transition-[background-color,border-color,color,opacity] duration-200 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer";

  const variantClasses = {
    primary:
      "text-primary-fg bg-logo-primary border-logo-primary hover:opacity-90 focus:ring-1 focus:ring-focus-ring",
    "primary-soft":
      "text-text bg-soft-btn border-soft-btn-border hover:bg-soft-btn-hover focus:ring-1 focus:ring-focus-ring",
    secondary:
      "bg-card border-bento-line-strong text-text hover:bg-wash focus:outline-none",
    // For screens where secondary's grey fill reads as disabled (onboarding)
    outline:
      "text-text bg-panel border-line-strong hover:border-plum focus-visible:ring-1 focus-visible:ring-focus-ring",
    // Secondary's neutral resting look, but hover/focus use the semantic
    // --color-warning token (theme.css) instead of the pink accent — for
    // buttons sitting on warning surfaces like SecureInputWarning
    warning:
      "text-text bg-wash border-line hover:bg-warning-wash hover:border-warning focus:ring-1 focus:ring-warning",
    danger:
      "text-background bg-error border-error hover:bg-error/80 hover:border-error/80 focus:ring-1 focus:ring-error",
    "danger-ghost":
      "text-error border-transparent hover:bg-error-wash focus:bg-error-wash",
    ghost:
      "text-current border-transparent hover:bg-wash hover:border-hover-border focus:bg-line",
  };

  const sizeClasses = {
    sm: "px-3 py-1.5 text-xs",
    md: "px-4 py-1.5 text-sm",
    lg: "px-5 py-2.5 text-base",
  };

  return (
    <button
      className={`${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
};
