/*
  Settings › General › Keyboard: a few shortcuts at General's foot, and every one of them on a page of its own, where each can be
  given other keys or written as JSON (keymap.ts). A press on a shortcut's keys, there or here, listens for the new ones, and only a press on the
  keys themselves: a press on the row did too, and then swallowed what was typed next.
*/
import { useEffect, useState } from "react";
import type { KeyBinding } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { useEngine } from "../engine";
import { bindingsOf, COMMANDS, FIXED, glyphs, onBindings, readBindings, specOf } from "../keymap";
import { plural } from "../model";
import * as os from "../os";
import { Kbd } from "../ui";
import { OpenRow, Row, Section, SmallButton } from "./parts";
import { KEYBOARD_PAGE } from "./places";
import { NONE, save } from "./shared";

/** The shortcuts shown at General's foot, by their command, each with what it does; one that isn't in the app is left out. */
const FEW: { is: (id: string) => boolean; title: string; note: string; bots?: boolean }[] = [
  { is: (id) => id === "new", title: "New session", note: "Or a new bot or design." },
  { is: (id) => id === "commands", title: "Search", note: "Sessions, messages and files." },
  // Only with bots, and only once the app has the command.
  { is: (id) => /pause/.test(id) && /bots/.test(id), title: "Pause all bots", note: "They stop until you go on.", bots: true },
];

/**
  The keys as they are and which command is listening for new ones. The next press with a modifier (or a function key) becomes its keys. Escape leaves
  them, and so does leaving the button: Tab, a press anywhere else, another window.
*/
function useKeys() {
  const mine = useEngine((x) => x.settings.keybindings) ?? NONE;
  const [recording, setRecording] = useState<string | null>(null);
  // Draws again when a shortcut is changed.
  const [, setSeen] = useState(0);
  useEffect(() => onBindings(() => setSeen((n) => n + 1)), []);
  const put = (list: KeyBinding[]) => save({ keybindings: list });
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      if (leaves(e)) return setRecording(null);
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
    const onPress = (e: Event) => void (!(e.target instanceof Element && e.target.closest(".lc-kb-rec[data-on]")) && setRecording(null));
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPress, true);
    return () => (window.removeEventListener("keydown", onKey, true), window.removeEventListener("pointerdown", onPress, true));
  }, [recording, JSON.stringify(mine)]);
  /** Back to the app's own keys; there only for a command you gave others. */
  const back = (id: string) => (mine.some((b) => b.command === id || b.command === `-${id}`) ? () => put(mine.filter((b) => b.command !== id && b.command !== `-${id}`)) : undefined);
  return { mine, put, recording, record: (id: string) => setRecording((r) => (r === id ? null : id)), stop: (id: string) => setRecording((r) => (r === id ? null : r)), back };
}
type Keys = ReturnType<typeof useKeys>;
/** Tab by itself goes on to the next thing, as it does from any button. */
export const leaves = (e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey">) => e.key === "Tab" && !e.metaKey && !e.ctrlKey && !e.altKey;

/** A command's keys, as they are set now: press it, then the new ones. */
export function KeyButton({ k, id, label }: { k: Pick<Keys, "recording" | "record" | "stop">; id: string; label: string }) {
  const now = bindingsOf(id);
  const on = k.recording === id;
  return (
    <button type="button" className="lc-kb-rec l-focus" data-on={on || undefined} aria-label={`Change the keys for ${label}`} title="Press, then press the new keys" onClick={() => k.record(id)} onBlur={() => k.stop(id)}>
      {on ? (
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
  );
}

/** A few shortcuts worth knowing, as they are set now, and the way to all of them. */
export function FewKeys({ onAll }: { onAll: () => void }) {
  const k = useKeys();
  const bots = useEngine((x) => x.bots.some((b) => !b.retired));
  return (
    <Section title="Keyboard" anchor="keyboard">
      {FEW.map((f) => {
        const c = COMMANDS.find((x) => f.is(x.id));
        if (!c || (f.bots && !bots)) return null;
        return (
          <Row key={c.id} title={f.title} note={f.note} words="shortcut keys" back={k.back(c.id)}>
            <KeyButton k={k} id={c.id} label={f.title} />
          </Row>
        );
      })}
      <OpenRow title="All shortcuts" note="See and change every key." to={KEYBOARD_PAGE} value={COMMANDS.length} onOpen={onAll} />
    </Section>
  );
}

export function Keyboard() {
  const k = useKeys();
  const { mine, put } = k;
  const [json, setJson] = useState(() => JSON.stringify(mine, null, 2));
  const [error, setError] = useState<string | undefined>();
  useEffect(() => setJson(JSON.stringify(mine, null, 2)), [JSON.stringify(mine)]);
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
        <Section key={g} title={g}>
          {COMMANDS.filter((c) => c.group === g).map((c) => {
            const when = bindingsOf(c.id)[0]?.when;
            return (
              <Row key={c.id} title={c.label} note={<span className="lc-mono lc-kb-id">{c.id}{when ? ` · when ${when}` : ""}</span>} back={k.back(c.id)}>
                <KeyButton k={k} id={c.id} label={c.label} />
              </Row>
            );
          })}
          {FIXED.filter((f) => f.group === g).map((f) => (
            <Row key={f.label} title={f.label}>
              <span className="lc-st-keys">
                {f.keys.map((x) => (
                  <Kbd key={x}>{x}</Kbd>
                ))}
              </span>
            </Row>
          ))}
          {/* What the window shows by itself while the key is held (jump-hints.ts): the keys of the rows, the card, Search, Hide and Settings. */}
          {g === "Anywhere" && (
            <Row title="See the keys in the window" note="Hold it for a moment.">
              <span className="lc-st-keys">
                <Kbd>{os.macKeys ? "⌘" : "Ctrl"}</Kbd>
              </span>
            </Row>
          )}
        </Section>
      ))}
      <Section title="As JSON" note={<>As VS Code's keybindings.json: <span className="lc-mono">-command</span> takes a command's keys away, and <span className="lc-mono">when</span> narrows one to session, composer, review, settings or textInput.</>}>
        <Row title="Your shortcuts" note={error ? undefined : mine.length ? `${plural(mine.length, "shortcut")} of your own` : "Liner Code's own, for now"} below>
          <textarea className="lc-input lc-mono lc-kb-json" value={json} onChange={(e) => (setJson(e.target.value), setError(undefined))} spellCheck={false} aria-label="Your shortcuts as JSON" rows={Math.min(14, Math.max(5, json.split("\n").length + 1))} placeholder={'[\n  { "key": "mod+shift+n", "command": "new" }\n]'} />
          <span className="lc-kb-f">
            {error && (
              <span className="lc-kb-err" role="alert">
                {error}
              </span>
            )}
            <span className="lc-grow" />
            {mine.length > 0 && <SmallButton onClick={() => put([])}>Back to the defaults</SmallButton>}
            <SmallButton main disabled={json.trim() === JSON.stringify(mine, null, 2).trim()} onClick={saveJson}>
              Save
            </SmallButton>
          </span>
        </Row>
      </Section>
    </>
  );
}
