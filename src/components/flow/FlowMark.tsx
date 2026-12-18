import React from "react";
import flowMark from "@/assets/flow-mark.png";

interface FlowMarkProps {
  /** Height in px. The image is square. */
  size?: number;
  className?: string;
}

/** The Flow app mark. */
export const FlowMark: React.FC<FlowMarkProps> = ({
  size = 32,
  className = "",
}) => (
  <img
    src={flowMark}
    width={size}
    height={size}
    alt=""
    aria-hidden="true"
    draggable={false}
    className={`select-none rounded-[22%] ${className}`}
  />
);

export default FlowMark;
