import React from "react";

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  variant?: "default" | "compact";
}

export const Input: React.FC<InputProps> = ({
  className = "",
  variant = "default",
  disabled,
  ...props
}) => {
  const baseClasses =
    "px-2 py-1 text-sm font-medium bg-field border border-line-strong rounded-[14px] text-start transition-all duration-200";

  const interactiveClasses = disabled
    ? "opacity-60 cursor-not-allowed bg-field border-line"
    : "hover:bg-card hover:border-option-line focus:outline-none focus:bg-field-active focus:border-field-focus-border focus:ring-2 focus:ring-focus-ring-soft";

  const variantClasses = {
    default: "px-3.5 py-2",
    compact: "px-2.5 py-1.5",
  } as const;

  return (
    <input
      className={`${baseClasses} ${variantClasses[variant]} ${interactiveClasses} ${className}`}
      disabled={disabled}
      {...props}
    />
  );
};
