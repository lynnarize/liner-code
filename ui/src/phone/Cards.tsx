/*
  What a bot waits for the person with, on the phone: its question a page at a time, a reply to a customer before it goes out, something
  it wants to do in an app, and what only the Mac can answer. The first answer wins: one given on the Mac or on another phone closes the
  card here, and it says so. A press names what was on the screen (a customer's card its `v`), and one in a card's first moments is let go
  by: it was meant for what stood there before. None of them can say "always": that is a rule, and rules are made on the Mac.
  What would go out stands on a ground of its own, a long text folded, and who gets it stands with the button (plain.ts): nothing written
  in a text can pass for the card's own words, or push them out of sight.
*/
import { Fragment, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { PhoneBot, PhoneDo, PhoneItem } from "../../../contracts/src/phone.ts";
import { answersOf, goesOn, hasAny, NONE, pick, write, type Picked } from "./answers.ts";
import { Grows } from "./Grows.tsx";
import { P } from "./icons.tsx";
import { alsoNamed, foldOf, isAddress, looksLike, whomOf } from "./plain.ts";
import type { Press } from "./store.ts";
import { appWords, noYes, overLine, pressLine } from "./words.ts";

type Of<K extends PhoneItem["kind"]> = Extract<PhoneItem, { kind: K }>;
export type CardProps<K extends PhoneItem["kind"]> = { it: Of<K>; bot: PhoneBot; press: Press | undefined; elsewhere: boolean; computer: string; onPress: (d: PhoneDo) => void };

/** How long a card is new. */
const FRESH_MS = 450;
/** Lets no press through in the first moments of what `key` names. */
function useFresh(key: string) {
  const shown = useRef({ key: "", at: 0 });
  if (shown.current.key !== key) shown.current = { key, at: Date.now() };
  return (e: MouseEvent) => {
    if (Date.now() - shown.current.at >= FRESH_MS || !(e.target as Element).closest("button")) return;
    e.preventDefault();
    e.stopPropagation();
  };
}

function Card({ title, label, fresh, error, children }: { title?: ReactNode; label: string; fresh: string; error?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="ph-card" aria-label={label} aria-describedby={error ? id : undefined} onClickCapture={useFresh(fresh)}>
      {title && <h2>{title}</h2>}
      {children}
      {error && (
        <p id={id} className="ph-wrong" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** A card that is over: one line, and what it was behind a press. */
function Over({ line, was }: { line: string; was?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ph-over">
      <p>
        <P.check size={15} />
        <span>{line}</span>
        {was && (
          <button type="button" className="ph-link" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide" : "Show"}
          </button>
        )}
      </p>
      {open && <div className="ph-card">{was}</div>}
    </div>
  );
}

/** A text as it would go out, or as somebody wrote it: whole when it is short, else its beginning (`end`: its end) and how much there is. */
function Text({ children: text, className, end }: { children: string; className: string; end?: boolean }) {
  const [all, setAll] = useState(false);
  const f = foldOf(text, end);
  return (
    <>
      <div className={className} dir="auto">
        {f.folded && !all ? f.text : text}
      </div>
      {f.folded && (
        <button type="button" className="ph-link ph-all" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show less" : f.lines > 1 ? `Show all ${f.lines} lines` : "Show all of it"}
        </button>
      )}
    </>
  );
}
/** Who gets it, each kept to their own direction, and an address in letters that can be told apart. */
const Who = ({ who }: { who: readonly string[] }) =>
  who.map((x, i) => (
    <Fragment key={x}>
      {i > 0 && ", "}
      <bdi className="ph-who-is" data-address={isAddress(x) || undefined} dir={isAddress(x) ? "ltr" : "auto"}>
        {x}
      </bdi>
    </Fragment>
  ));
/** The foot of a card that sends something: who gets it, then the buttons, under a line of their own. */
function Foot({ who, children }: { /** By the id the button is described with. */ who?: { id: string; line: ReactNode; also?: ReactNode }; children: ReactNode }) {
  return (
    <div className="ph-do" data-says={who ? "" : undefined}>
      {who && (
        <p id={who.id} className="ph-whom">
          {who.line}
        </p>
      )}
      {who?.also && <p className="ph-small">{who.also}</p>}
      <div className="ph-acts">{children}</div>
    </div>
  );
}

/* ---------- Its question ---------- */

/** What was picked on a card that is left and come back to, for as long as the page lives. */
const begun = new Map<string, { page: number; picked: readonly Picked[] }>();

export function AskCard({ it, bot, press, elsewhere, computer, onPress }: CardProps<"ask">) {
  const [at, setAt] = useState(() => begun.get(it.id) ?? { page: 0, picked: it.questions.map(() => NONE) });
  const keep = (x: typeof at) => (begun.set(it.id, x), setAt(x));
  if (!it.open) {
    begun.delete(it.id);
    return (
      <div className="ph-card ph-asked">
        {it.questions.map((q, i) => (
          <div key={i}>
            <p className="ph-q">{q.q}</p>
            {it.answers?.[i] && <p className="ph-a">{it.answers[i]}</p>}
          </div>
        ))}
        {(elsewhere || !it.answers) && <p className="ph-small">{overLine(it, elsewhere)}</p>}
      </div>
    );
  }
  const n = it.questions.length;
  const page = Math.min(at.page, n - 1);
  const q = it.questions[page];
  const p = at.picked[page] ?? NONE;
  const going = press?.is === "going";
  const last = page === n - 1;
  const go = (picked: readonly Picked[]) => {
    if (!last) return keep({ page: page + 1, picked });
    keep({ page, picked });
    if (picked.some(hasAny)) onPress({ do: "answer", bot: bot.id, item: it.id, answers: answersOf(it.questions, picked) });
  };
  const set = (x: Picked) => at.picked.map((y, i) => (i === page ? x : y));
  // What several answers, words of the person's own or a card of many pages need, and one press on one answer doesn't.
  const foot = n > 1 || q.several || Boolean(p.own.trim()) || (Boolean(press) && hasAny(p));
  return (
    <Card title={q.q} label={`${bot.name} asks`} fresh={`${it.id} ${page}`} error={pressLine(press, computer)}>
      {(q.header || n > 1) && <p className="ph-small ph-qh">{[q.header, n > 1 ? `${page + 1} of ${n}` : ""].filter(Boolean).join(" · ")}</p>}
      <div className="ph-opts" role="group" aria-label={q.q}>
        {q.options.map((o) => {
          const on = p.labels.includes(o.label);
          return (
            <button key={o.label} type="button" className="ph-opt" role={q.several ? "checkbox" : undefined} aria-checked={q.several ? on : undefined} aria-pressed={q.several ? undefined : on} data-on={on || undefined} disabled={going} onClick={() => ((x) => (goesOn(q, x) ? go(set(x)) : keep({ page, picked: set(x) })))(pick(q, p, o.label))}>
              <span>
                <b>{o.label}</b>
                {o.note && <small>{o.note}</small>}
              </span>
              {on && <P.check size={17} />}
            </button>
          );
        })}
      </div>
      <Grows className="ph-own" label="Write your own answer" placeholder="Write your own answer" value={p.own} readOnly={going} max={5} onChange={(own) => keep({ page, picked: set(write(q, p, own)) })} />
      {foot && (
        <div className="ph-acts">
          <button type="button" className="ph-btn" data-main disabled={going || (last ? !at.picked.some(hasAny) : !hasAny(p))} onClick={() => go(at.picked)}>
            {going ? "Sending…" : last ? "Send" : "Next"}
          </button>
          {n > 1 && !going && !(last && !at.picked.some((x, i) => i !== page && hasAny(x))) && (
            <button type="button" className="ph-btn" onClick={() => go(set(NONE))}>
              Skip
            </button>
          )}
          {page > 0 && !going && (
            <button type="button" className="ph-btn" onClick={() => keep({ page: page - 1, picked: at.picked })}>
              Back
            </button>
          )}
        </div>
      )}
    </Card>
  );
}

/* ---------- A reply to a customer ---------- */

/** The person's own words for a customer, by who it is and which ask: a new message of theirs doesn't take them away. */
const mine = new Map<string, string>();

export function CustomerCard({ it, bot, press, elsewhere, computer, onPress }: CardProps<"customer">) {
  const key = `${bot.id} ${it.key}`;
  const [own, setOwn] = useState<string | undefined>(() => mine.get(key));
  const from = useRef(it.v);
  const field = useRef<HTMLTextAreaElement>(null);
  const [edit, setEdit] = useState(false);
  const whom = useId();
  useLayoutEffect(() => {
    if (edit) (field.current?.focus(), field.current?.setSelectionRange(field.current.value.length, field.current.value.length));
  }, [edit]);
  const type = (s: string | undefined) => {
    if (own === undefined) from.current = it.v;
    if (s === undefined) mine.delete(key);
    else mine.set(key, s);
    setOwn(s);
  };
  if (!it.open) {
    mine.delete(key);
    return (
      <Over
        line={overLine(it, elsewhere)}
        was={
          <>
            <Said it={it} />
            {it.reply && <Text className="ph-reply">{it.reply}</Text>}
          </>
        }
      />
    );
  }
  const going = press?.is === "going";
  const writes = own !== undefined || !it.reply;
  const text = (own ?? it.reply ?? "").trim();
  const send = () => text && onPress({ do: "customer", bot: bot.id, key: it.key, v: it.v, what: "send", ...(own !== undefined && text !== it.reply ? { text } : {}) });
  return (
    <Card title={it.reply && own === undefined ? "Send this answer?" : "Your answer"} label={`${bot.name} asks: an answer to ${it.from}`} fresh={`${it.id} ${it.v}`} error={pressLine(press, computer)}>
      <Said it={it} />
      {writes ? <Grows ref={field} className="ph-own" label={`Your answer to ${it.from}`} placeholder="Write your answer" value={own ?? ""} readOnly={going} max={9} onChange={type} /> : <Text className="ph-reply">{it.reply ?? ""}</Text>}
      {it.note && <p className="ph-small">{it.note}</p>}
      {own !== undefined && from.current !== it.v && <p className="ph-small">{it.from} wrote again since you began. Read it before you send.</p>}
      <Foot
        who={{
          id: whom,
          line: (
            <>
              Send to <Who who={[it.from]} /> on Telegram?
            </>
          ),
          also: looksLike(it.from) ? "Some letters of this name only look like plain ones." : undefined,
        }}
      >
        <button type="button" className="ph-btn" data-main aria-describedby={whom} disabled={going || !text} onClick={send}>
          {going ? "Sending…" : "Send"}
        </button>
        {!writes && !going && (
          <button type="button" className="ph-btn" onClick={() => (type(it.reply), setEdit(true))}>
            Edit
          </button>
        )}
        {!going && (
          <button type="button" className="ph-btn" onClick={() => onPress({ do: "customer", bot: bot.id, key: it.key, v: it.v, what: "mine" })}>
            {it.way === "bot" ? "Don’t answer" : "I’ll answer"}
          </button>
        )}
      </Foot>
    </Card>
  );
}
/** What the customer wrote: a stranger's words, drawn as plain ones. */
const Said = ({ it }: { it: Of<"customer"> }) => (
  <div className="ph-said">
    <p className="ph-small">
      <bdi>{it.from}</bdi>
    </p>
    <Text className="ph-quote" end>
      {it.said.join("\n")}
    </Text>
  </div>
);

/* ---------- Something in an app ---------- */

export function AppCard({ it, bot, press, elsewhere, computer, onPress }: CardProps<"app">) {
  const [all, setAll] = useState(false);
  const id = useId();
  const fields = (list: Of<"app">["fields"]) => (
    <dl className="ph-fields">
      {list.map((f, i) => (
        <div key={i}>
          <dt>{f.label}</dt>
          <dd>
            <Text className="ph-val">{f.value}</Text>
          </dd>
        </div>
      ))}
    </dl>
  );
  if (!it.open) return <Over line={overLine(it, elsewhere)} was={fields(it.fields)} />;
  const aside = it.fields.filter((f) => f.aside);
  const words = appWords(it);
  const whom = whomOf(it.fields, Boolean(it.sends), it.public);
  const media = whom && "all" in whom ? (it.media ?? []) : [];
  const also = alsoNamed(it.fields).slice(0, 3);
  const going = press?.is === "going";
  return (
    <Card title={it.title} label={`${bot.name} asks: ${it.title}, ${it.app}`} fresh={it.id} error={pressLine(press, computer)}>
      <p className="ph-small ph-qh">{it.app}</p>
      {fields(it.fields.filter((f) => !f.aside || all))}
      {aside.length > 0 && (
        <button type="button" className="ph-link" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show less" : `Show everything it sends: ${aside.length} more`}
        </button>
      )}
      <Foot
        who={
          whom && {
            id,
            line:
              "no" in whom ? (
                noYes(whom.no)
              ) : "all" in whom ? (
                <>Post publicly on {it.app}?</>
              ) : it.verb === "send" || !it.verb ? (
                <>
                  Send to <Who who={whom.who} /> with {it.app}?
                </>
              ) : (
                <>
                  This goes to <Who who={whom.who} />, with {it.app}.
                </>
              ),
            also: media.length > 3 ? (
              <>{media.length} pictures or videos go with it, named above.</>
            ) : media.length ? (
              <>
                With <Who who={media} />.
              </>
            ) : also.length ? (
              <>
                It also names <Who who={also} />.
              </>
            ) : undefined,
          }
        }
      >
        {!(whom && "no" in whom) && (
          <button type="button" className="ph-btn" data-main aria-describedby={whom ? id : undefined} disabled={going} onClick={() => onPress({ do: "app", bot: bot.id, item: it.id, yes: true })}>
            {going ? words.going : words.yes}
          </button>
        )}
        {!going && (
          <button type="button" className="ph-btn" onClick={() => onPress({ do: "app", bot: bot.id, item: it.id, yes: false })}>
            {words.no}
          </button>
        )}
      </Foot>
    </Card>
  );
}

/* ---------- What only the Mac can answer ---------- */

export function OtherCard({ it, bot }: { it: Of<"other">; bot: PhoneBot }) {
  if (!it.open) return <Over line={it.title} />;
  return (
    <section className="ph-card" aria-label={`${bot.name} asks`}>
      <h2>{it.title}</h2>
      <p className="ph-small ph-mac">
        <P.laptop size={16} />
        Answer this on your Mac.
      </p>
    </section>
  );
}
