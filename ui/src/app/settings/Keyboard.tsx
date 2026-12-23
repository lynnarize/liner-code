/*
  Settings › General › Keyboard: a few shortcuts at General's foot, and every one of them on a page of its own, where each can be
  given other keys or written as JSON (keymap.ts).
*/
import { useEffect, useState } from "react";
import type { KeyBinding } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { useEngine } from "../engine";
import { I } from "../icons";
import { bindingsOf, COMMANDS, FIXED, glyphs, onBindings, readBindings, specOf } from "../keymap";
import { plural } from "../model";
import * as os from "../os";
import { Kbd } from "../ui";
import { Row as Field, Section as Group } from "./parts";
import { NONE, save } from "./shared";

/** The shortcuts shown at General's foot, by their command, each with what it does; one that isn't in the app is left out. */
const FEW: { is: (id: string) => boolean; title: string; note: string; bots?: boolean }[] = [
  { is: (id) => id === "new", title: "New session", note: "Or a new design or check, in those apps." },
  { is: (id) => id === "commands", title: "Search", note: "Sessions, messages, files and things to do." },
  // Only with bots, and only once the app has the command.
  { is: (id) => /pause/.test(id) && /bots/.test(id), title: "Pause all bots", note: "They stop until you resume.", bots: true },
];

/** Draws again when a shortcut is changed. */
function useBindings() {
  const [, setSeen] = useState(0);
  useEffect(() => onBindings(() => setSeen((n) => n + 1)), []);
}

/** A few shortcuts worth knowing, as they are set now, and the way to all of them. */
export function FewKeys({ onAll }: { onAll: () => void }) {
  useBindings();
  const bots = useEngine((x) => x.bots.some((b) => !b.retired));
  return (
    <Group
      title="Keyboard"
      end={
        <button type="button" className="lc-st-link l-focus" onClick={onAll}>
          All shortcuts
          <I.chevR size={14} />
        </button>
      }
    >
      {FEW.map((f) => {
        const c = COMMANDS.find((x) => f.is(x.id));
        if (!c || (f.bots && !bots)) return null;
        const key = bindingsOf(c.id)[0]?.key;
        return (
          <Field key={c.id} title={f.title} note={f.note}>
            <span className="lc-st-key">{key ? os.keys(key) : "None"}</span>
          </Field>
        );
      })}
    </Group>
  );
}

export function Keyboard() {
  const mine = useEngine((x) => x.settings.keybindings) ?? NONE;
  useBindings();
  const [recording, setRecording] = useState<string | null>(null);
  const [json, setJson] = useState(() => JSON.stringify(mine, null, 2));
  const [error, setError] = useState<string | undefined>();
  useEffect(() => setJson(JSON.stringify(mine, null, 2)), [JSON.stringify(mine)]);
  const put = (list: KeyBinding[]) => save({ keybindings: list });
  // Recording: the next press with a modifier (or a function key) becomes the command's keys.
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRecording(null);
      const spec = specOf(e);
      if (!spec) return;
      if (!/^(mod|ctrl|alt)\+/.test(spec) && !/^(shift\+)?f\d+$/.test(spec)) return toast(os.macKeys ? "Use ⌘, ⌃ or ⌥ with it" : "Use Ctrl or Alt with it", { description: "A key on its own would fire while you type." });
      const clash = COMMANDS.find((c) => c.id !== recording && bindingsOf(c.id).some((b) => b.key === spec));
      put([...mine.filter((b) => b.command !== recording && b.command !== `-${recording}`), { key: spec, command: recording }]);
      if (clash) toast(`${os.keys(spec)} is also ${clash.label.split(":")[0].toLowerCase()}`, { description: "The first in the list wins. Change one of them, or narrow it with when." });
      setRecording(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, JSON.stringify(mine)]);
  const groups = [...new Set([...COMMANDS.map((c) => c.group), ...FIXED.map((f) => f.group)])];
  const saveJson = () => {
    const r = readBindings(json);
    if (r.error) return setError(r.error);
    setError(undefined);
    put(r.list ?? []);
    toast.success("Shortcuts saved");
  };
  return (
    <>
      {groups.map((g) => (
        <Group key={g} title={g}>
          {COMMANDS.filter((c) => c.group === g).map((c) => {
            const now = bindingsOf(c.id);
            const changed = mine.some((b) => b.command === c.id || b.command === `-${c.id}`);
            return (
              <Field key={c.id} title={c.label} note={<span className="lc-mono lc-kb-id">{c.id}{now[0]?.when ? ` · when ${now[0].when}` : ""}</span>}>
                {changed && (
                  <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => put(mine.filter((b) => b.command !== c.id && b.command !== `-${c.id}`))}>
                    Reset
                  </button>
                )}
                <button type="button" className="lc-kb-rec l-focus" data-on={recording === c.id || undefined} aria-label={`Change the keys for ${c.label}`} title="Click, then press the new keys" onClick={() => setRecording((r) => (r === c.id ? null : c.id))}>
                  {recording === c.id ? (
                    <span className="lc-quiet">Press the keys</span>
                  ) : now.length ? (
                    <span className="lc-st-keys">
                      {glyphs(now[0].key).map((x, i) => (
                        <Kbd key={i}>{x}</Kbd>
                      ))}
                    </span>
                  ) : (
                    <span className="lc-quiet">None</span>
                  )}
                </button>
              </Field>
            );
          })}
          {FIXED.filter((f) => f.group === g).map((f) => (
            <Field key={f.label} title={f.label}>
              <span className="lc-st-keys">
                {f.keys.map((x) => (
                  <Kbd key={x}>{x}</Kbd>
                ))}
              </span>
            </Field>
          ))}
          {/* What the window shows by itself while the key is held (jump-hints.ts): the keys of the rows, the card, Search, Hide and Settings. */}
          {g === "Anywhere" && (
            <Field title="See the keys in the window: hold it for a moment" note="On the open list's first nine rows, New, Search, Hide and Settings.">
              <span className="lc-st-keys">
                <Kbd>{os.macKeys ? "⌘" : "Ctrl"}</Kbd>
              </span>
            </Field>
          )}
        </Group>
      ))}
      <Group title="As JSON" note={<>As VS Code's keybindings.json: <span className="lc-mono">-command</span> takes a command's keys away, and <span className="lc-mono">when</span> narrows one to session, composer, review, settings or textInput.</>}>
        <Field title="Your shortcuts" below>
          <textarea className="lc-input lc-mono lc-kb-json" value={json} onChange={(e) => (setJson(e.target.value), setError(undefined))} spellCheck={false} aria-label="Your shortcuts as JSON" rows={Math.min(14, Math.max(5, json.split("\n").length + 1))} placeholder={'[\n  { "key": "mod+shift+n", "command": "new" }\n]'} />
          <span className="lc-kb-f">
            <span className={error ? "lc-kb-err" : "lc-quiet"} role={error ? "alert" : undefined}>
              {error ?? (mine.length ? plural(mine.length, "shortcut") + " of your own" : "Liner Code's own shortcuts, for now")}
            </span>
            <span className="lc-grow" />
            {mine.length > 0 && (
              <button type="button" className="lc-btn" data-kind="ghost" data-size="sm" onClick={() => put([])}>
                Back to the defaults
              </button>
            )}
            <button type="button" className="lc-btn" data-kind="accent" data-size="sm" disabled={json.trim() === JSON.stringify(mine, null, 2).trim()} onClick={saveJson}>
              Save
            </button>
          </span>
        </Field>
      </Group>
    </>
  );
}
