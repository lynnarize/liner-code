/*
  The right end of a session's top row (the redesign, 2026-12-22): who runs it when a bot does, then ···, then the panel's button
  while the panel is shut. ··· is the session's one menu since 2026-12-26: the title's own went into it, and what was in it of the
  session's parts (the terminal, the Reviewer, what is allowed here) is on the list at the page's right.
*/
import { useState } from "react";
import { canFollow, type Project, type Thread } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { AllowedHere } from "./Allowed";
import { inYourList } from "./row-menu";
import { getState, rpc, useEngine } from "./engine";
import { I } from "./icons";
import { folderOf, OpenInRows } from "./Env";
import { MoveTo } from "./MoveProject";
import { RetitleRow } from "./Retitle";
import { reviewerSaid, ReviewerWord, type ReviewerSay } from "./OnSession";
import { lastAnswer } from "./session-copy.ts";
import { sessionLink } from "./session-link.ts";
import { EditIconMenu } from "./SessionIcon";
import { splitSession } from "./split.ts";
import { keys } from "./Switcher";
import { TripRows } from "./TripCard";
import { copyText, Pop, Row, saidCopied, Sep, SubMenu } from "./ui";
import { BotFace } from "./bots/Face";
import { botById } from "./bots/words";
import { runsWords } from "./run-by";
import * as os from "./os";

const fail = (e: unknown) => void toast.error(e instanceof Error ? e.message : String(e));

/** "Pilot runs this": the bot whose work this session is, and the way to its chat. A bot you deleted is its name with nothing to press. */
export function RunBy({ thread }: { thread: Thread }) {
  const bot = useEngine((s) => botById(s.bots, thread.work?.botId));
  if (!bot || thread.work?.helper) return null;
  const inside = (
    <>
      <BotFace face={bot.face} size={16} />
      <span>{runsWords(bot)}</span>
    </>
  );
  if (bot.retired)
    return (
      <span className="lc-runby" data-still title={`${bot.name} was deleted. Its work stays here.`}>
        {inside}
      </span>
    );
  return (
    <button type="button" className="lc-runby l-focus" title={`Talk to ${bot.name}`} onClick={() => window.dispatchEvent(new CustomEvent("lc:open-session", { detail: { id: bot.threadId } }))}>
      {inside}
    </button>
  );
}

/** Archives a session and leaves its page, with a way back. */
async function archive(t: Thread) {
  try {
    await rpc("thread.update", { id: t.id, archived: true });
  } catch (e) {
    return fail(e);
  }
  // The page goes on without it (App.tsx): the other half stays, or Home comes.
  window.dispatchEvent(new CustomEvent("lc:put-away", { detail: { id: t.id } }));
  toast(`Archived ${t.title}`, { action: { label: "Undo", onClick: () => void rpc("thread.update", { id: t.id, archived: false }).catch(fail) } });
}

/** Out of Archive, back where it stood: its page stays as it is. */
async function unarchive(t: Thread) {
  try {
    await rpc("thread.update", { id: t.id, archived: false });
  } catch (e) {
    return fail(e);
  }
  toast(`Brought ${t.title} back`, { description: "Out of Archive, back in the list.", action: { label: "Undo", onClick: () => void rpc("thread.update", { id: t.id, archived: true }).catch(fail) } });
}

/** Continue on…: the computer it is on with a tick, the server it can go on on (TripCard.tsx), and a way to add one. Only while sessions can go somewhere, or to bring back one that is away. */
function ContinueOn({ t, close }: { t: Thread; close: () => void }) {
  const on = useEngine((s) => s.tripsOn);
  if (!on && !t.lives) return null;
  return (
    <SubMenu title="Continue on…" icon={<I.goOn size={16} />} label="Continue on another computer">
      {() => (
        <>
          <Row title={os.Here} icon={<I.laptop size={16} />} on={!t.lives} disabled={Boolean(t.lives)} onPick={close} />
          <TripRows t={t} close={close} size={16} />
          <Sep />
          <Row title="Add a computer" icon={<I.plus size={16} />} onPick={() => (close(), window.dispatchEvent(new CustomEvent("lc:open-settings", { detail: "environments" })))} />
        </>
      )}
    </SubMenu>
  );
}

/** Copy: a link that opens this session, its last answer, all of it as Markdown, and where it works. */
function CopyRows({ t, project, close }: { t: Thread; project?: Project; close: () => void }) {
  // Asked as the menu opens, not kept up: a reply being written would draw the menu again at every word.
  const [answer] = useState(() => lastAnswer(getState().items[t.id] ?? []));
  const branch = t.worktree?.branch ?? (project?.git ? project.branch : undefined);
  const copy = (text: string | (() => Promise<string>), said: string) => (close(), void copyText(text).then((ok) => ok && saidCopied(said)));
  return (
    <>
      <Row title="Link to this session" icon={<I.link size={16} />} onPick={() => copy(sessionLink(t.id), "Copied the link")} />
      <Row title="Last answer" icon={<I.comment size={16} />} disabled={!answer} onPick={() => answer && copy(answer, "Copied the last answer")} />
      {/* All of it is written where it is kept: another computer's session has only what was pushed here. */}
      {!t.remote && <Row title="Everything, as Markdown" icon={<I.text size={16} />} onPick={() => copy(() => rpc("thread.export", { id: t.id, copy: true }).then((r) => r.text ?? ""), "Copied the whole session")} />}
      {project && <Sep />}
      {project && <Row title="Folder path" icon={<I.folder size={16} />} onPick={() => copy(folderOf(t, project), "Copied the path")} />}
      {branch && <Row title="Branch name" icon={<I.branch size={16} />} onPick={() => copy(branch, "Copied the branch name")} />}
    </>
  );
}

/**
  The page's ··· menu: everything that acts on the session itself. The page in two (`splits`, where the page has halves), its name (yours, or a new one written from what was said), its pin
  and its icon, whether this computer stays awake for its sessions, a copy of it that goes on by itself, where it goes on and where it
  belongs, what can be copied of it, the apps its folder opens in, and Archive. What the session holds (its changes, its files, the
  Reviewer) is the list at the page's right (OnSession.tsx); only while that isn't on the page (the panel is open, an app's view is up, or
  the page is too narrow for the rail) are the two of it that nothing else reaches here: the Reviewer and what is allowed here (`reviewer`).
  Liner Security puts its sessions away and forks none, so those rows stay out there. An archived one offers the way back in Archive's
  place, and nothing of where it stands in the list it isn't in, as its row's menu in the sidebar has it.
*/
export function SessionMore({ thread: t, project, splits, onRename, onOpen, reviewer }: { thread: Thread; project?: Project; splits?: boolean; /** Unset where it can't be renamed from here. */ onRename?: () => void; /** Shows another session: the fork, once it is made. */ onOpen: (id: string) => void; reviewer?: ReviewerSay }) {
  const keepAwake = useEngine((s) => s.settings.keepAwake !== false);
  // A window that shows a server's own engine: its folders open in nothing here, and the computer that would stay awake isn't this one.
  const there = useEngine((s) => Boolean(s.server));
  const own = !t.security;
  // One that runs on another computer: that computer stays awake, forks and moves it by itself, and its folder is there.
  const away = Boolean(t.remote);
  return (
    <Pop label="More for this session" menu align="end" triggerClass="lc-sw-b lc-top-more" tip="More" trigger={<I.more size={16} />}>
      {(close) => (
        <>
          {splits && !t.archived && (
            <>
              <Row title="Split down" icon={<I.splitDown size={16} />} onPick={() => (close(), splitSession(t.id, "down"))} />
              <Row title="Split right" icon={<I.split size={16} />} end={keys("split")} onPick={() => (close(), splitSession(t.id, "right"))} />
              <Sep />
            </>
          )}
          {reviewer && (
            <>
              <SubMenu title="Reviewer" icon={<I.reviewer size={16} />} value={<ReviewerWord key={reviewer.word} reviewer={reviewer} />} label={reviewerSaid(reviewer)}>
                {() => reviewer.menu(close)}
              </SubMenu>
              <AllowedHere thread={t} close={close} />
              <Sep />
            </>
          )}
          {!t.archived && inYourList(t) && <Row title={t.pinned ? "Unpin" : "Pin"} icon={<I.pin size={16} />} onPick={() => (close(), void rpc("thread.update", { id: t.id, pinned: !t.pinned }).catch(fail))} />}
          {onRename && <Row title="Rename" icon={<I.edit size={16} />} end="F2" onPick={() => (close(), onRename())} />}
          <RetitleRow t={t} close={close} size={16} />
          {own && (
            <SubMenu title="Edit icon" icon={<I.smile size={16} />} label="Edit icon">
              {() => <EditIconMenu thread={t} close={close} />}
            </SubMenu>
          )}
          {!there && !away && <Row title={`Keep ${os.here} awake`} note="While a session works, for every session" icon={<I.coffee size={16} />} sw={keepAwake} onPick={() => void rpc("settings.save", { keepAwake: !keepAwake }).catch(fail)} />}
          {canFollow(t) && <Row title={`Follow #${t.pr!.number}`} note="The agent gets a turn when its checks fail, a teammate comments or it stops merging cleanly" icon={<I.pr size={16} />} sw={Boolean(t.follow)} onPick={() => void rpc("thread.update", { id: t.id, follow: !t.follow }).catch(fail)} />}
          {!away && <Sep />}
          {own && !away && <Row title="Fork" note="A copy of this session, which goes on by itself" icon={<I.fork size={16} />} onPick={() => (close(), void rpc("thread.create", { projectId: t.projectId, forkOf: t.id }).then((f) => onOpen(f.id), fail))} />}
          {!t.archived && !away && inYourList(t) && (own || t.lives) && <ContinueOn t={t} close={close} />}
          {!t.archived && !away && inYourList(t) && <MoveTo t={t} close={close} />}
          {(own || Boolean(t.lives)) && <Sep />}
          <SubMenu title="Copy" icon={<I.copy size={16} />} label="Copy">
            {() => <CopyRows t={t} project={project} close={close} />}
          </SubMenu>
          {project && !there && !away && (
            <SubMenu title="Open in" icon={<I.openIn size={16} />} label="Open its folder in">
              {() => <OpenInRows cwd={folderOf(t, project)} close={close} />}
            </SubMenu>
          )}
          {own && (
            <>
              <Sep />
              {t.archived ? <Row title="Bring it back" note="Out of Archive, back in the list" icon={<I.undo size={16} />} onPick={() => (close(), void unarchive(t))} /> : <Row title="Archive" icon={<I.box size={16} />} onPick={() => (close(), void archive(t))} />}
            </>
          )}
        </>
      )}
    </Pop>
  );
}
