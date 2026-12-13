"use client";

import type { CSSProperties, ReactNode } from "react";

type Props = { children: ReactNode; className?: string; style?: CSSProperties };

// Older WebKit ignores relative positioning on <tr>. Keep the native link or
// button for keyboard access and forward only taps inside the same row.
export default function ActionRow({ children, className = "", style }: Props) {
  return (
    <tr
      className={"action-row " + className}
      style={style}
      onClick={(event) => {
        const target = event.target;
        if (!(target instanceof Element) || target.closest("a,button") || event.defaultPrevented) return;
        event.currentTarget.querySelector<HTMLElement>("a[href],button")?.click();
      }}
    >
      {children}
    </tr>
  );
}
