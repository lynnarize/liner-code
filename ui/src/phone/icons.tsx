/*
  The few icons the phone's page draws, from the same set as the app's (ui/src/app/icons.tsx). Named here one by one, since the app's own
  list brings every icon and logo it has, and this page is loaded over a phone's line.
*/
import { icon } from "../app/icon-draw.tsx";
import { Attach, Check, ChevronLeft, Cloud, Down, Laptop, OpenIn, Send, Stop, Warning } from "../app/icon-set.ts";

export const P = { back: icon(ChevronLeft, 18), send: icon(Send, 18), out: icon(OpenIn, 18), stop: icon(Stop, 18), down: icon(Down, 18), cloud: icon(Cloud, 18), laptop: icon(Laptop, 18), alert: icon(Warning, 18), check: icon(Check, 18), file: icon(Attach, 18) };
