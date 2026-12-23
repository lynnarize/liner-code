/*
  The rows every Settings page is made of, so a page written in another file (Source control, Liner MCP) reads as the
  rest do: a 15px title over each group, the group a bordered card, and in it rows of a name, one line on why, and one
  control at the right end. A row can open sub-rows under it (RowMore), and a thing found on this Mac (Git, gh, a
  tunnel) leads its row with a small tile and a dot that says whether it is there (HostTile). The look is in
  settings.css and app.css (.lc-st-*); Settings.tsx uses these same parts.
  So a busy page reads plainly, it says how it stands first (Status, a line of Pills under its title), keeps what most
  people never change in Folds that show their value while shut, and sets things side by side in Boxes.
*/
import { Children, createContext, useContext, useId, useState, type ReactNode } from "react";
import { I } from "../icons";

/** Set inside a Part, so the groups in it take the next heading down. */
const InPart = createContext(false);

/**
  A part of a page that was a place of its own (Worktrees in Projects and git): its name over its groups, a size up from
  theirs, one line when it needs it, and the `anchor` a jump or an old link brings up (settings/places.ts).
*/
export function Part({ title, anchor, note, end, children }: { title: string; anchor: string; note?: ReactNode; end?: ReactNode; children: ReactNode }) {
  return (
    <section className="lc-st-part" data-anchor={anchor} aria-label={title}>
      <header className="lc-st-part-h">
        <span>
          <h2>{title}</h2>
          {note && <p>{note}</p>}
        </span>
        {end}
      </header>
      <InPart value={true}>{children}</InPart>
    </section>
  );
}

/**
  A titled group of rows on a card. `end` sits at the right of the title (a Look again, a count); `aside` is quiet words
  there ("Most people never change these"), before any `end`; `note` is one quiet line under the title; `anchor` names
  it, so Settings can open a place at this group (an old place that moved here). `flush` drops the card's side padding,
  for a list that draws its own; `bare` drops the card, for cards of their own (the modes' grid, Boxes). With no `title` it is
  the card alone, for a Part's first group, which the part's own name already names.
*/
export function Section({ title, tag, note, aside, end, anchor, flush, bare, children }: { title?: string; tag?: ReactNode; note?: ReactNode; aside?: ReactNode; end?: ReactNode; anchor?: string; flush?: boolean; bare?: boolean; children: ReactNode }) {
  const H = useContext(InPart) ? "h3" : "h2";
  return (
    <section className="lc-st-group" data-anchor={anchor}>
      {title && (
        <header>
          <span>
            <H data-title={title}>
              {title}
              {tag}
            </H>
            {note && <p>{note}</p>}
          </span>
          {aside && <span className="lc-st-aside">{aside}</span>}
          {end}
        </header>
      )}
      {bare ? (
        children
      ) : (
        <div className="lc-st-card" data-flush={flush || undefined}>
          {children}
        </div>
      )}
    </section>
  );
}

/**
  One setting: its name, one line on why, and its control at the right end. `lead` goes before the words (a mark, a
  HostTile); `below` puts the control under the words, for one too wide to sit beside them (pictures, a list); `off`
  quiets a row that doesn't apply now.
*/
export function Row({ title, note, lead, below, off, children }: { title: ReactNode; note?: ReactNode; lead?: ReactNode; below?: boolean; off?: boolean; children?: ReactNode }) {
  return (
    <div className="lc-st-row" data-below={below || undefined} data-off={off || undefined}>
      {lead && <span className="lc-st-lead">{lead}</span>}
      <span className="lc-st-t">
        <b>{title}</b>
        {note && <small>{note}</small>}
      </span>
      {children && <span className="lc-st-c">{children}</span>}
    </div>
  );
}

/** What a row holds when it is opened: quieter sub-rows under it, set in line with its words. Put SubRows (or anything) in it, right after the Row. */
export function RowMore({ children, lead = true }: { children: ReactNode; lead?: boolean }) {
  return (
    <div className="lc-st-more" data-lead={lead || undefined}>
      {children}
    </div>
  );
}

/** One line in a RowMore: a name on the left, its value or a small control on the right. */
export function SubRow({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="lc-st-sub">
      <span className="lc-st-sub-t">{title}</span>
      {children && <span className="lc-st-sub-v">{children}</span>}
    </div>
  );
}

/**
  A logo on a small tile, for a row about something found on this Mac or an app outside: a green dot when it is there
  and working (`on`), a grey one when it isn't, none when `on` is left out. `mono` draws a logo in its own colours in the
  text's ink instead (board 5: logos in one ink), so in a column of them the green dot is the one colour left.
*/
export function HostTile({ children, on, label, mono }: { children: ReactNode; on?: boolean; label?: string; mono?: boolean }) {
  return (
    <span className="lc-st-tile" data-mono={mono || undefined} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {children}
      {on !== undefined && <i className="lc-st-dot" data-on={on || undefined} />}
    </span>
  );
}

/** A small tag beside a name or a title: the app's one tag (ui.tsx Tag, board 5 topic 4), so Settings' New, In use and Beta read as every other. */
export { Tag } from "../ui";

/** A version or a command in a row's name or line, in mono and quiet. */
export function Mono({ children }: { children: ReactNode }) {
  return <code className="lc-st-code">{children}</code>;
}

/** How a thing stands, as a Pill's dot shows it: green when it is ready, amber when it needs you, grey when it is off or not there. */
export type Tone = "ok" | "warn" | "off";

/** A small label with a dot before it when it says how something stands ("Ready", "Needs sign-in"), or plain grey words ("58 models", "Not set"). */
export function Pill({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className="lc-st-pill" data-tone={tone}>
      {tone && <i className="lc-st-pip" aria-hidden />}
      {children}
    </span>
  );
}

/**
  The line under a busy page's title that answers first: how its things stand, as Pills ("4 ready", "1 needs you"), and
  at its right end one quiet action for the whole page (`end`, a Look again). A pill whose label is empty isn't drawn,
  so a page can pass its counts as they are.
*/
export function Status({ pills, end }: { pills: { tone?: Tone; label: ReactNode }[]; end?: ReactNode }) {
  return (
    <div className="lc-st-status">
      {pills.map((p, i) => (p.label === "" || p.label == null || p.label === false ? null : <Pill key={i} tone={p.tone}>{p.label}</Pill>))}
      {end && <span className="lc-st-status-end">{end}</span>}
    </div>
  );
}

/**
  A row that opens and shuts what most people never change, inside a card: a chevron, its name, and at its right end
  the value it holds now (`value`), so the page reads whole while it is shut. Several sit in one card and each opens
  on its own. Shut, what it holds stays drawn (it keeps what you typed) but can't take the keyboard or be read out.
  It keeps its own open state, or a page holds it (`open` with `onOpenChange`), say to open it on an `anchor` Settings
  was asked for. Put Rows in it; they sit a step in, on a quieter fill.
*/
export function Fold({ title, value, open, defaultOpen = false, onOpenChange, anchor, children }: { title: ReactNode; value?: ReactNode; open?: boolean; defaultOpen?: boolean; onOpenChange?: (open: boolean) => void; anchor?: string; children: ReactNode }) {
  const [own, setOwn] = useState(defaultOpen);
  const shown = open ?? own;
  const id = useId();
  const flip = () => {
    if (open === undefined) setOwn(!shown);
    onOpenChange?.(!shown);
  };
  return (
    <div className="lc-st-fold" data-open={shown || undefined} data-anchor={anchor}>
      <button type="button" className="lc-st-fold-h" aria-expanded={shown} aria-controls={id} onClick={flip}>
        <I.chevR size={14} className="lc-st-fold-chev" />
        <span className="lc-st-fold-t">{title}</span>
        {value != null && value !== "" && <span className="lc-st-fold-v">{value}</span>}
      </button>
      <div className="lc-fold">
        <div id={id} className="lc-st-fold-in" inert={!shown || undefined}>
          {children}
        </div>
      </div>
    </div>
  );
}

/**
  Cards side by side, two or three across, as equal columns; one under another on a narrow sheet. `joined` sets a quiet
  arrow between each, for things that hand on to the next (a lead, its sidekick, the Reviewer). Put Boxes in it.
*/
export function Boxes({ joined, children }: { joined?: boolean; children: ReactNode }) {
  return (
    <div className="lc-st-boxes" data-joined={joined || undefined}>
      {joined ? Children.toArray(children).flatMap((c, i) => (i ? [<I.forward key={`a${i}`} size={14} className="lc-st-boxes-arrow" />, c] : [c])) : children}
    </div>
  );
}

/**
  One card in Boxes: a small grey heading (`kicker`, "LEAD", which may carry a switch at its right), a tile and a name,
  one or two lines on what it is, anything else it holds, and its control at its foot (`foot`), level with its
  neighbours' however long their words run.
*/
export function Box({ kicker, lead, title, tag, note, foot, children }: { kicker?: ReactNode; lead?: ReactNode; title?: ReactNode; tag?: ReactNode; note?: ReactNode; foot?: ReactNode; children?: ReactNode }) {
  return (
    <div className="lc-st-box">
      {kicker && <span className="lc-st-box-k">{kicker}</span>}
      {(lead || title) && (
        <span className="lc-st-box-h">
          {lead}
          {title && <b>{title}</b>}
          {tag}
        </span>
      )}
      {note && <p>{note}</p>}
      {children}
      {foot && <span className="lc-st-box-foot">{foot}</span>}
    </div>
  );
}
