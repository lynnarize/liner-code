/*
  The few icons the phone's page draws, the same Phosphor glyphs the app has for them (ui/src/app/icons.tsx), at the one weight it draws
  them at. Named here one by one, since the app's own list brings every icon and logo it has, and this page is loaded over a phone's line.
*/
import { ArrowDownIcon, ArrowUpIcon, ArrowUpRightIcon, CaretLeftIcon, CheckIcon, CloudIcon, LaptopIcon, PaperclipIcon, StopIcon, WarningIcon, type Icon } from "@phosphor-icons/react";

const ph = (Glyph: Icon, fill?: boolean) => {
  const I = ({ size = 18 }: { size?: number }) => <Glyph size={size} weight={fill ? "fill" : "regular"} aria-hidden focusable={false} />;
  return I;
};
export const P = { back: ph(CaretLeftIcon), send: ph(ArrowUpIcon), out: ph(ArrowUpRightIcon), stop: ph(StopIcon, true), down: ph(ArrowDownIcon), cloud: ph(CloudIcon), laptop: ph(LaptopIcon), alert: ph(WarningIcon), check: ph(CheckIcon), file: ph(PaperclipIcon) };
