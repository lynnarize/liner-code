/*
  The one place for updates, right after your circle at the start of the list's foot: Update with how many there are for Liner Code and the
  agent tools together, how far they are while they go in, and Restart once Liner Code is ready. It opens the list of them (Updates.tsx),
  up and to its right. With nothing to say it isn't there, and with the lists hidden it is in your menu instead (Rail.tsx).
*/
import { useEffect, useRef, useState } from "react";
import { andList } from "./list-words";
import { Pop } from "./ui";
import { ALL_IN } from "./update-notices";
import { UpdateList, updateIcon, useUpdates } from "./Updates";

/** `shown`: the lists stand beside the rail. As they hide it stays for their fade, shut. */
export function UpdateButton({ shown }: { shown: boolean }) {
  const { rows, face: now } = useUpdates();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!shown) setOpen(false);
  }, [shown]);
  // All of it went in while the list was open: it stays for as long as the list hangs from it.
  const face = now ?? (open ? ALL_IN : null);
  // Shut with nothing left to say, the button goes as well, and the keyboard goes on at your circle beside it.
  const shut = useRef(false);
  useEffect(() => {
    if (!shut.current) return;
    shut.current = false;
    if (!face && (document.activeElement ?? document.body) === document.body) document.querySelector<HTMLElement>(".lc-rail-me")?.focus({ preventScroll: true });
  });
  if (!face) return null;
  const names = andList(rows.map((r) => r.name));
  const bad = face.bad && `${face.bad} didn't go in`;
  const words = face.count ? `${face.word} ${face.count}` : face.word;
  return (
    <Pop
      side="top"
      open={open}
      onOpenChange={(to) => ((shut.current = !to), setOpen(to))}
      label={[names ? `${words}: ${names}` : words, bad].filter(Boolean).join(". ")}
      className="lc-up-pop"
      triggerClass="lc-up-b"
      triggerAttrs={{ "data-is": face.kind, title: bad || names || undefined }}
      trigger={
        <>
          {updateIcon(face)}
          <span>{face.word}</span>
          {face.count && <em>{face.count}</em>}
        </>
      }
    >
      {(close) => <UpdateList close={close} />}
    </Pop>
  );
}
