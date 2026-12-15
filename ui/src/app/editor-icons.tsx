/*
  The editor's own mark in front of "Open in …" (the session details card and its list of editors): the app it opens is
  said by its drawing as well as its name. One drawing per editor the engine knows by id (engine/src/apps.ts); an editor
  with no drawing here keeps the pencil, a terminal the terminal's icon. Each fills the icon's 14px box and takes the
  row's own grey, as the icons round it do, but for one whose mark is its colour.
*/
import { BRANDS } from "./brands";
import { I } from "./icons";

/** The outline of each mark, in a square box of `box` units. `ink`: its own colour; none, the row's. */
const MARKS: Record<string, { box: number; paths: string[]; ink?: string }> = {
  "dev.zed.Zed": { box: 96, paths: ["M9 6a3 3 0 0 0-3 3v66H0V9a9 9 0 0 1 9-9h80.379c4.009 0 6.016 4.847 3.182 7.682L43.055 57.187H57V51h6v7.688a4.5 4.5 0 0 1-4.5 4.5H37.055L26.743 73.5H73.5V36h6v37.5a6 6 0 0 1-6 6H20.743L10.243 90H87a3 3 0 0 0 3-3V21h6v66a9 9 0 0 1-9 9H6.621c-4.009 0-6.016-4.847-3.182-7.682L52.757 39H39v6h-6v-7.5a4.5 4.5 0 0 1 4.5-4.5h21.257l10.5-10.5H22.5V60h-6V22.5a6 6 0 0 1 6-6h52.757L85.757 6H9Z"] },
  "com.microsoft.VSCode": { box: 100, ink: "#007ACC", paths: ["M70.912 99.317a6.223 6.223 0 0 0 4.96-.19l20.589-9.907A6.25 6.25 0 0 0 100 83.587V16.413a6.25 6.25 0 0 0-3.54-5.632L75.874.874a6.226 6.226 0 0 0-7.104 1.21L29.355 38.04 12.187 25.01a4.162 4.162 0 0 0-5.318.236l-5.506 5.009a4.168 4.168 0 0 0-.004 6.162L16.247 50 1.36 63.583a4.168 4.168 0 0 0 .004 6.162l5.506 5.01a4.162 4.162 0 0 0 5.318.236l17.168-13.032L68.77 97.917a6.217 6.217 0 0 0 2.143 1.4ZM75.015 27.3 45.11 50l29.906 22.701V27.3Z"] },
  "com.todesktop.230313mzl4w4u92": { box: 24, paths: BRANDS.cursor.paths },
};

/** Whether an editor has a drawing of its own (engine/test/editor-icons.test.ts). */
export const hasEditorMark = (id: string | undefined) => Boolean(id && MARKS[id]);

export function EditorIcon({ id, kind, size = 14 }: { id?: string; kind?: "editor" | "terminal"; size?: number }) {
  const mark = id ? MARKS[id] : undefined;
  if (!mark) return kind === "terminal" ? <I.terminal size={size} /> : <I.edit size={size} />;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${mark.box} ${mark.box}`} aria-hidden className="lc-edmark" fill={mark.ink ?? "currentColor"} fillRule="evenodd">
      {mark.paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
