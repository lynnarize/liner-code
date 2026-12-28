/*
  Puts one drawing of the icon set (icon-set.ts) on the page. It stands apart from icons.tsx, which names every icon the app has, so the
  phone's page can draw its few without bringing the rest along.
  Each path says its own fill. The set is lines, and a rule that gives a logo its colour (`.lc-mark { fill: … }`) also meets the cube that
  stands where a model has no logo: left to inherit that, a line drawing would turn into a black shape.
*/
import type { CSSProperties } from "react";
import type { Drawing } from "./icon-set";

export type IconProps = { size?: number; className?: string; style?: CSSProperties };

/** An icon out of its drawing, at `fallback` size unless the call site asks for another. */
export const icon = ([line, fill]: Drawing, fallback = 16) => {
  const Icon = ({ size = fallback, className, style }: IconProps) => (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round" className={className} style={style} aria-hidden focusable={false}>
      {line && <path d={line} fill="none" />}
      {fill && <path d={fill} fill="currentColor" fillRule="evenodd" stroke="none" />}
    </svg>
  );
  return Icon;
};
