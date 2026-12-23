/*
  Share a copy: a bot as a file for someone else, or for later. What goes is picked here and said by name, its files one by one and
  none of them ticked at first; what never goes is said too, and the file is made as you press Save, with folders of this computer and your name taken out of its words (the engine's
  bot-share.ts); if anything was, it says so before the file is saved. All of the file's words show here, to read before it goes.
*/
import { useEffect, useMemo, useState } from "react";
import type { Bot, BotFile, BotFileDoc, BotSkill, RpcResult } from "@contracts";
import { eventOf } from "@contracts";
import { rpc, useEngine } from "../../engine";
import { I } from "../../icons";
import { Dialog } from "../../system";
import { BotFace } from "../Face";
import { jobLine } from "../words";
import { kitWhenWords, linesIn, sizeWords } from "./kit-words";
import { Whole } from "./Whole";
import "../newbot.css";
import "./settings.css";

/** Hands the person the copy as a download: into the folder their browser or the app saves to. With files in it, it is an archive. */
function save(file: RpcResult<"bots.share">) {
  const { name, text, data } = file;
  const url = URL.createObjectURL(data === undefined ? new Blob([text], { type: "application/json" }) : new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ShareCopy({ bot, skills, files, onClose }: { bot: Bot; skills: BotSkill[]; files: BotFile[]; onClose: () => void }) {
  const all = useEngine((s) => s.botRoutines);
  const mine = skills.filter((s) => s.on);
  const routines = useMemo(() => all.filter((r) => r.botId === bot.id && r.when.kind !== "once" && (r.when.kind !== "check" || eventOf(r.when.command))), [all, bot.id]);
  const [pick, setPick] = useState({ skills: true, routines: true });
  // By name, and none at first: a file goes only because you ticked that one.
  const [ticked, setTicked] = useState<string[]>([]);
  const goes = files.filter((f) => ticked.includes(f.name)).map((f) => f.name);
  const with_ = { skills: pick.skills && mine.length > 0, routines: pick.routines && routines.length > 0 };
  // Made as the choice changes, so what was taken out, and what stops it, is said before Save.
  const [made, setMade] = useState<{ file?: RpcResult<"bots.share">; error?: string }>({});
  useEffect(() => {
    let on = true;
    setMade({});
    void rpc("bots.share", { id: bot.id, ...with_, ...(goes.length ? { files: goes } : {}) }).then(
      (file) => on && setMade({ file }),
      (e: Error) => on && setMade({ error: e.message }),
    );
    return () => void (on = false);
  }, [bot.id, bot.version, with_.skills, with_.routines, goes.join("\n")]);
  const names = (l: { name?: string; title?: string }[]) => l.map((x) => x.name ?? x.title).join(", ");
  return (
    <Dialog
      onClose={onClose}
      width={460}
      className="lc-newbot lc-share"
      title={
        <span className="lc-share-t">
          <BotFace face={bot.face} size={20} />
          Share a copy of {bot.name}
        </span>
      }
      primary={{ label: "Save as a file", disabled: !made.file, onClick: () => made.file && (save(made.file), onClose()) }}
    >
      <div className="lc-share-b">
        <p className="lc-bs-ln lc-share-d">The copy is a new bot for someone else. Nothing it does reaches your {bot.name}.</p>
        <h3 className="lc-share-h">Goes in the copy</h3>
        <Part name="Face, name and job" line={`${bot.name}${jobLine(bot.job) ? `, ${jobLine(bot.job)}` : ""}`} on fixed />
        <Part name="Skills" line={mine.length ? names(mine) : "It has none switched on"} on={with_.skills} fixed={!mine.length} onPick={(skills) => setPick({ ...pick, skills })} />
        <Part name="Routines" line={routines.length ? `${names(routines)} · arrive switched off` : "It has none that can go along"} on={with_.routines} fixed={!routines.length} onPick={(routines) => setPick({ ...pick, routines })} />
        {files.length > 0 && (
          <div role="group" aria-labelledby="lc-share-files">
            <h3 id="lc-share-files" className="lc-share-h lc-share-f">
              Its files, only the ones you tick
            </h3>
            {files.map((f) => (
              <Part key={f.name} name={f.name} line={sizeWords(f.size)} on={ticked.includes(f.name)} onPick={(on) => setTicked(on ? [...ticked, f.name] : ticked.filter((n) => n !== f.name))} />
            ))}
          </div>
        )}
        <h3 className="lc-share-h">Never goes</h3>
        <p className="lc-bs-note">
          <I.lock size={14} />
          <span>Its memory, keys, logins, chats and sessions stay with you{files.length > 0 ? ", and so does every file you don't tick" : ""}.</span>
        </p>
        <div role="status">
          {made.error && <p className="lc-bs-err">{made.error}</p>}
          {made.file?.out.map((x) => (
            <p key={x} className="lc-bs-warn">
              {x}
            </p>
          ))}
        </div>
        {made.file && <InCopy text={made.file.text} />}
        <p className="lc-bs-ln">They open it with Import bots › A bot file.</p>
      </div>
    </Dialog>
  );
}

/** Every word the file holds, read from the file itself as it will be saved: names a machine can't know are the person's to spot. */
function InCopy({ text }: { text: string }) {
  const b = useMemo(() => (JSON.parse(text) as BotFileDoc).bots[0], [text]);
  return (
    <>
      <h3 className="lc-share-h">What they will read</h3>
      <Whole label={`Everything in the copy of ${b.name}`} className="lc-nb-what" lines={linesIn(b.job, ...(b.quick ?? []), ...b.skills.map((s) => s.text), ...b.routines.map((r) => r.what))}>
        <div>
          <b>{b.name}</b>
          <p>{b.job || "It has no job."}</p>
        </div>
        {b.quick && <p>{`Quick asks: ${b.quick.join(" · ")}`}</p>}
        {b.skills.map((s) => (
          <div key={s.name}>
            <b>{s.name}</b>
            <span>For when {s.when}</span>
            <p>{s.text}</p>
          </div>
        ))}
        {b.routines.map((r, i) => (
          <div key={i}>
            <b>{r.title}</b>
            <span>{kitWhenWords(r.when)}</span>
            <p>{r.what}</p>
          </div>
        ))}
      </Whole>
    </>
  );
}

function Part({ name, line, on, fixed, onPick }: { name: string; line: string; on: boolean; fixed?: boolean; onPick?: (on: boolean) => void }) {
  return (
    <label className="lc-share-p" data-fixed={fixed || undefined}>
      <input type="checkbox" className="lc-tick l-focus" checked={on} disabled={fixed} onChange={(e) => onPick?.(e.target.checked)} />
      <span className="lc-bs-tx">
        <span className="lc-bs-nm">{name}</span>
        <span className="lc-bs-ln">{line}</span>
      </span>
    </label>
  );
}
