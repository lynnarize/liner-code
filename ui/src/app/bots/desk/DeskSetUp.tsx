/*
  Giving a server's bots computers of their own (engine/src/desk/setup.ts): what goes on it, and how that goes. It stands in the window and not
  in the server's page, since this Mac does it, over the same ssh as the rest. Where the server's administrator needs a password it is one
  line for the Terminal, which asks for it there: the app never sees it.
*/
import { useEffect, useRef, useState } from "react";
import type { DeskSetup } from "@contracts";
import { bridge, isNative } from "../../bridge";
import { rpcAt, rpcMac } from "../../engine";
import { I } from "../../icons";
import { Dialog } from "../../system";
import { toast } from "@liner/components/toast/toast";
import { useSheetGrow } from "../leaving";
import { setUpLine } from "./desk-words";
import "../always.css";
import "./desk.css";

const ASK_MS = 1500;

export function DeskSetUp({ server, onClose }: { server: { id: string; name: string }; onClose: () => void }) {
  const [run, setRun] = useState<DeskSetup | null>(null);
  const [failed, setFailed] = useState("");
  const inside = useRef<HTMLDivElement>(null);
  useSheetGrow(inside, `${run?.step ?? ""} ${failed}`);
  const going = Boolean(run && run.step !== "done" && run.step !== "failed");
  const begin = () => {
    setFailed("");
    void rpcMac("desk.setUp", { serverId: server.id, again: true }).then(setRun, (e: Error) => setFailed(e.message));
  };
  useEffect(() => {
    if (!going) return;
    let on = true;
    const t = window.setInterval(() => {
      // What only the Terminal can do is seen on the server itself, once it is done.
      if (run!.step === "terminal") void rpcAt(server.id, "desk.status", {}).then((s) => on && s.kind && setRun({ serverId: server.id, step: "done" }), () => {});
      else void rpcMac("desk.setUp", { serverId: server.id }).then((r) => on && setRun(r), () => {});
    }, ASK_MS);
    return () => ((on = false), clearInterval(t));
  }, [going, run?.step, server.id]);
  const terminal = () => {
    bridge.runInTerminal(run!.line!);
    if (!isNative()) toast("Copied the line to run in a terminal");
  };
  const why = failed || (run?.step === "failed" ? run.why : "");
  return (
    <Dialog
      onClose={onClose}
      title={run?.step === "done" ? "Your bots have computers" : "Give your bots computers?"}
      width={420}
      cancel={run?.step === "done" ? "Done" : going ? "Hide" : "Not now"}
      primary={run?.step === "done" ? undefined : run?.step === "terminal" ? { label: "Open Terminal", onClick: terminal } : { label: why ? "Try again" : "Set up", onClick: begin, disabled: going }}
    >
      <div ref={inside} className="lc-ka">
        {run?.step === "done" ? (
          <p role="status">Ask one to look something up, and open its computer to watch.</p>
        ) : run?.step === "terminal" ? (
          <p role="status">
            <b>{server.name}</b> asks for its administrator’s password. Type it in the Terminal, and this goes on by itself.
          </p>
        ) : (
          <>
            <p>
              Each bot on <b>{server.name}</b> gets a desktop with Chrome that it uses by itself. You can watch, and take control.
            </p>
            <p className="lc-ka-small">Takes 1 GB of disk. 4 GB of memory is best.</p>
          </>
        )}
        {going && run!.step !== "terminal" && (
          <p className="lc-dk-step" role="status">
            <I.server size={14} />
            <span className="l-shimmer">{setUpLine[run!.step as keyof typeof setUpLine]}</span>
          </p>
        )}
        {why && (
          <p role="alert" data-tone="warn">
            {why}
          </p>
        )}
      </div>
    </Dialog>
  );
}
