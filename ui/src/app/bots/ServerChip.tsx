import { InstaboxMark } from "../colour-logos";
import { I } from "../icons";
import "./server-page.css";

/** The server a bot lives on, beside its name in its chat's top row. */
export const ServerChip = ({ name, instabox }: { name: string; /** It was made at Instabox, and has its mark. */ instabox?: boolean }) => (
  <span className="lc-bc-at">
    {instabox ? <InstaboxMark size={13} /> : <I.server size={12} />}
    <span>{name}</span>
  </span>
);
