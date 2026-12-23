import { I } from "../icons";
import "./server-page.css";

/** The server a bot lives on, beside its name in its chat's top row. */
export const ServerChip = ({ name }: { name: string }) => (
  <span className="lc-bc-at">
    <I.server size={12} />
    <span>{name}</span>
  </span>
);
