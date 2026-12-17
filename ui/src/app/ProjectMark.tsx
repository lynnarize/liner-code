/*
  A project's mark outside the sidebar, before its name in the session's header and on Home's chip, as the sidebar's Look menu
  has it (project-mark.ts): the folder icon or its initials, both in the project's own colour, or nothing.
*/
import { useSyncExternalStore, type CSSProperties } from "react";
import { I } from "./icons";
import { tileLetters } from "./letters";
import { look } from "./project-mark";
import { projectTint } from "./project-tint";

export const useProjectLook = () => useSyncExternalStore(look.on, look.get);

/** `open`: you are in it (the session's header), so its folder is open, as an open folder's is in the sidebar. `className`: the place's tile, for its initials. */
export function ProjectMark({ id, name, className, open }: { id: string; name: string; className: "lc-crumb-tile" | "lc-home-tile"; open?: boolean }) {
  const now = useProjectLook();
  if (now === "none") return null;
  const tint = { "--lc-tile": projectTint(id) } as CSSProperties;
  if (now === "folder")
    return (
      <span className="lc-pmark" style={tint} aria-hidden>
        {open ? <I.folderOpen size={16} /> : <I.folder size={16} />}
      </span>
    );
  return (
    <span className={className} style={tint} aria-hidden>
      {tileLetters(name)}
    </span>
  );
}
