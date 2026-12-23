/*
  How each environment added over SSH stands right now (environments.links, by computer id), for Settings › Computers and devices
  and Home's place chip. The engine keeps the tunnels and sends no event when one drops, so it is asked as a page opens and
  every few seconds while an SSH environment is listed.
*/
import { useEffect, useState } from "react";
import type { Computer, SshLink } from "@contracts";
import { rpc } from "../engine";

const LINKS_EVERY_MS = 5_000;

export function useLinks(list: Computer[]) {
  const any = list.some((c) => c.ssh);
  const [links, setLinks] = useState<Record<string, SshLink>>({});
  useEffect(() => {
    if (!any) return;
    let live = true;
    const read = () => void rpc("environments.links", {}).then((l) => live && setLinks(l)).catch(() => {});
    read();
    const t = window.setInterval(read, LINKS_EVERY_MS);
    return () => ((live = false), clearInterval(t));
  }, [any]);
  return links;
}
