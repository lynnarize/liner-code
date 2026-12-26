/*
  Settings › Appearance › Your themes, a page of its own inside that place: Liner's look and the themes you have, one of them in use, then the ways to add
  one: a few colours of your choosing, or a VS Code theme from its file or its JSON (themes.ts). A theme sets the look, the canvas and the highlights.
*/
import { useRef, useState } from "react";
import { toast } from "@liner/components/toast/toast";
import { I } from "../icons";
import { canvasOf, type Canvas } from "../canvas";
import { sideOf, type Look } from "../look";
import { current, fromVSCode, readThemes, saveThemes, type Theme } from "../themes";
import { Select } from "../Select";
import { takeFocus, Unfold, UnfoldRows } from "../ui";
import { ActionRow, Row, Section, SmallButton } from "./parts";

export function Themes({ look, set }: { look: Look; set: (p: Partial<Look>) => void }) {
  const [list, setList] = useState<Theme[]>(readThemes);
  const [making, setMaking] = useState<Theme | null>(null);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const keep = (next: Theme[]) => (saveThemes(next), setList(next));
  // While one of your themes is on, the page's colours are its: Liner's chip names its own axes so it shows what Use gives.
  // Your own accent is already on the page, over the theme's, so the chip takes it from there. The canvas is the page's alone, so
  // one that isn't the first is handed over as colours.
  const side = sideOf(look);
  const canvas = canvasOf(look, side);
  const liner = look.custom ? { theme: side, canvas: canvas.id === "grey" ? undefined : canvas, accent: look.accent === "own" ? (look.accentColor ? undefined : "blue") : look.accent } : undefined;
  const take = (text: string, name?: string) => {
    const r = fromVSCode(text, name);
    if (!r.theme) return void toast.error(r.error ?? "That theme didn't read.");
    keep([...list, r.theme]);
    set({ custom: r.theme.id });
    setPasting(false);
    setPasted("");
    toast.success(`Using ${r.theme.name}`, { description: r.theme.base === "dark" ? "A dark theme from VS Code" : "A light theme from VS Code" });
  };
  const make = () => {
    const base = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    setMaking({ id: `t${Date.now().toString(36)}`, name: "", base, from: "mine", colors: current(base) });
  };
  return (
    <>
      <Section title="Your themes">
        <ThemeRow name="Liner" note="The look and highlights you picked." colors={null} liner={liner} on={!look.custom} onUse={() => set({ custom: undefined })} />
        <UnfoldRows className="lc-st-unrows">
          {list.map((t) => (
            <ThemeRow
              key={t.id}
              name={t.name}
              note={`${t.base === "dark" ? "Dark" : "Light"}${t.from === "vscode" ? ", from VS Code." : ", your own."}`}
              colors={t.colors}
              on={look.custom === t.id}
              onUse={() => set({ custom: t.id })}
              onEdit={t.from === "mine" ? () => setMaking(t) : undefined}
              onRemove={() => {
                keep(list.filter((x) => x.id !== t.id));
                if (look.custom === t.id) set({ custom: undefined });
              }}
            />
          ))}
        </UnfoldRows>
      </Section>
      <Section title="Add one">
        <ActionRow title="Make one" note="A name and four colours." action="Make" onAct={make} disabled={Boolean(making)} />
        <Unfold open={Boolean(making)} className="lc-st-unfold">
          {making && (
            <div className="lc-st-form lc-th-make">
              <div className="lc-st-form-g">
                <label>
                  <span>Name</span>
                  <input className="lc-input" ref={takeFocus} value={making.name} onChange={(e) => setMaking({ ...making, name: e.target.value })} placeholder="Evening" />
                </label>
                <div>
                  <span>Look</span>
                  <Select name="Look" value={making.base} onValueChange={(base) => setMaking({ ...making, base: base as Theme["base"] })} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
                </div>
                <span className="lc-th-colors lc-st-form-w">
                  {(["bg", "surface", "ink", "accent"] as const).map((k) => (
                    <label key={k} className="lc-th-color">
                      <input type="color" value={making.colors[k]} onChange={(e) => setMaking({ ...making, colors: { ...making.colors, [k]: e.target.value } })} />
                      <span>{{ bg: "Window", surface: "Paper", ink: "Words", accent: "Highlights" }[k]}</span>
                    </label>
                  ))}
                </span>
              </div>
              <div className="lc-st-form-f">
                <SmallButton onClick={() => setMaking(null)}>Cancel</SmallButton>
                <SmallButton
                  main
                  disabled={!making.name.trim()}
                  onClick={() => {
                    const t = { ...making, name: making.name.trim() };
                    keep(list.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t]);
                    set({ custom: t.id });
                    setMaking(null);
                  }}
                >
                  {list.some((x) => x.id === making.id) ? "Save" : "Use it"}
                </SmallButton>
              </div>
            </div>
          )}
        </Unfold>
        <ActionRow title="From VS Code" note="A colour theme’s file, .json or .jsonc." action="Choose a file" onAct={() => file.current?.click()} />
        <input
          ref={file}
          type="file"
          accept=".json,.jsonc,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void f.text().then((t) => take(t, f.name));
            e.target.value = "";
          }}
        />
        {/* In VS Code, Developer: Generate Color Theme From Current Settings writes one. */}
        <ActionRow title="Paste its JSON" note="VS Code writes it: Generate Color Theme From Current Settings." action="Paste" onAct={() => setPasting(true)} disabled={pasting} />
        <Unfold open={pasting} className="lc-st-unfold">
          <div className="lc-st-form">
            <textarea className="lc-input lc-mono" rows={6} ref={takeFocus} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder='{ "name": "My theme", "type": "dark", "colors": { "editor.background": "#1e1e2e", … } }' spellCheck={false} aria-label="A VS Code theme's JSON" />
            <div className="lc-st-form-f">
              <SmallButton onClick={() => setPasting(false)}>Cancel</SmallButton>
              <SmallButton main disabled={!pasted.trim()} onClick={() => take(pasted)}>
                Use it
              </SmallButton>
            </div>
          </div>
        </Unfold>
      </Section>
    </>
  );
}

function ThemeRow({ name, note, colors, liner, on, onUse, onEdit, onRemove }: { name: string; note: string; colors: Theme["colors"] | null; liner?: { theme: string; canvas?: Canvas; accent?: string }; on: boolean; onUse: () => void; onEdit?: () => void; onRemove?: () => void }) {
  return (
    <Row
      lead={
        <span className="lc-th-chip" aria-hidden data-theme={liner?.theme} data-accent={liner?.accent} style={colors ? { background: colors.bg } : liner?.canvas && { background: liner.canvas.tab }}>
          <span style={colors ? { background: colors.surface, color: colors.ink } : liner?.canvas && { background: liner.canvas.card }}>Aa</span>
          <i style={colors ? { background: colors.accent } : undefined} />
        </span>
      }
      title={name}
      note={note}
    >
      {onEdit && (
        <SmallButton label={`Change ${name}`} onClick={onEdit}>
          Change
        </SmallButton>
      )}
      {on ? (
        <span className="lc-st-fact">In use</span>
      ) : (
        <SmallButton label={`Use ${name}`} onClick={onUse}>
          Use
        </SmallButton>
      )}
      {onRemove && (
        <button type="button" className="lc-ib l-focus" aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}>
          <I.trash size={16} />
        </button>
      )}
    </Row>
  );
}
