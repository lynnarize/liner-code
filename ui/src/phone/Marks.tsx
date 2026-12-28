/*
  A bot's words drawn: the pieces marks.ts found, as elements. Nothing it wrote is ever put in as HTML. A link opens apart, and the page it
  opens learns nothing of this one. After its words stands the site it leads to, in a mark no words of a link's can draw.
*/
import { memo, type ReactNode } from "react";
import { P } from "./icons.tsx";
import { blocksOf, type Bit, type Block } from "./marks.ts";

const bits = (list: readonly Bit[]): ReactNode[] =>
  list.map((b, i) =>
    b.is === "text" ? (
      b.text
    ) : b.is === "code" ? (
      <code key={i}>{b.text}</code>
    ) : b.is === "bold" ? (
      <strong key={i}>{bits(b.bits)}</strong>
    ) : (
      <a key={i} href={b.to} target="_blank" rel="noopener noreferrer nofollow">
        <bdi>{b.text}</bdi>
        {b.host && (
          <>
            {" "}
            <bdi className="ph-host" dir="ltr">
              <P.out size={11} />
              {b.host}
            </bdi>
          </>
        )}
      </a>
    ),
  );

function List({ items }: { items: Extract<Block, { is: "list" }>["items"] }) {
  return (
    <ul className="ph-list">
      {items.map((it, i) => (
        <li key={i} data-deep={it.deep || undefined}>
          <span className="ph-li">{it.n === undefined ? "•" : `${it.n}.`}</span>
          <span>{bits(it.bits)}</span>
        </li>
      ))}
    </ul>
  );
}

export const Marks = memo(function Marks({ text }: { text: string }) {
  return blocksOf(text).map((b, i) =>
    b.is === "words" ? (
      <p key={i}>{bits(b.bits)}</p>
    ) : b.is === "list" ? (
      <List key={i} items={b.items} />
    ) : (
      <pre key={i} tabIndex={0}>
        <code>{b.text}</code>
      </pre>
    ),
  );
});
