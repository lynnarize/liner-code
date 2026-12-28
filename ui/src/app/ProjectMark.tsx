/*
  A project's mark outside the sidebar, before its name in the session's header and on Home's chip, as the sidebar's Look menu
  has it (project-mark.ts): the folder icon or its initials, both in the project's own colour, or nothing.
*/
import { useSyncExternalStore, type CSSProperties } from "react";
import { I } from "./icons";
import { tileLetters } from "./letters";
import { look } from "./project-mark";
import { NO_PROJECT_SAID } from "./no-project.ts";
import { NO_PROJECT_TINT, projectTint } from "./project-tint";

/** The colour a project is drawn in: its own from its id, and always the one for work with no project, whose folder has an id like any other. */
export const tintOf = (id: string | undefined, name?: string) => (id && name !== NO_PROJECT_SAID ? projectTint(id) : NO_PROJECT_TINT);

export const useProjectLook = () => useSyncExternalStore(look.on, look.get);

/**
  The same for a menu's row, in its icons' column: a project's folder in its own colour, also where the Look draws none (a list of names alone would leave
  the column empty), or its initials for someone who picked those. No id: work with no project. `size`: smaller where the icons beside it are (the line
  under the message box).
*/
export function ProjectRowMark({ id, name = "", size = 16 }: { id?: string; name?: string; size?: number }) {
  const now = useProjectLook();
  if (id && now === "letters") return <ProjectMark id={id} name={name} className="lc-crumb-tile" />;
  return (
    <span className="lc-pmark" style={{ "--lc-tile": tintOf(id, name), width: size, height: size } as CSSProperties} aria-hidden>
      <I.folder size={size} />
    </span>
  );
}

/** `open`: you are in it (the session's header), so its folder is open, as an open folder's is in the sidebar. `className`: the place's tile, for its initials. */
export function ProjectMark({ id, name, className, open }: { id: string; name: string; className: "lc-crumb-tile" | "lc-home-tile"; open?: boolean }) {
  const now = useProjectLook();
  if (now === "none") return null;
  const tint = { "--lc-tile": tintOf(id, name) } as CSSProperties;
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
