import type { ReactNode } from "react";

import { CHIP_OFF } from "./classes";

/** A line offered to send with one click: an opening suggestion, or one of the host's actions. */
export function Chip({
  children,
  onClick,
  disabled = false,
  title,
}: {
  children: ReactNode;
  onClick: () => void;
  /** Shown but not clickable, while the line cannot be sent. */
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      className={`${CHIP_OFF} disabled:cursor-default disabled:opacity-50 disabled:hover:border-wfo-line disabled:hover:text-wfo-ink`}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
