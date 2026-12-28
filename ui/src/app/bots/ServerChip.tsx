import { InstaboxMark } from "../colour-logos";
import { useEngine } from "../engine";
import { I } from "../icons";
import { isHome } from "./always-words";
import "./server-page.css";
import "./always.css";

/** Where a bot lives, beside its name in its chat's top row: a small cloud for the computer that keeps your bots on (contracts/src/always-on.ts), as nearly all of them are there, and any other server by its name. */
export function ServerChip({ id, name, instabox }: { id: string; name: string; /** It was made at Instabox, and has its mark. */ instabox?: boolean }) {
  const home = useEngine((s) => isHome(s.alwaysOn, id) || (!s.alwaysOn?.home && s.servers.length === 1));
  // One that sleeps when nothing runs isn't always on.
  const naps = useEngine((s) => isHome(s.alwaysOn, id) && s.alwaysOn?.home?.staysOn === false);
  const says = naps ? `Lives on ${name}` : `Always on, on ${name}`;
  return home ? (
    <span className="lc-bc-on" role="img" aria-label={says} title={says}>
      <I.cloud size={15} />
    </span>
  ) : (
    <Chip name={name} instabox={instabox} />
  );
}
const Chip = ({ name, instabox }: { name: string; instabox?: boolean }) => (
  <span className="lc-bc-at">
    {instabox ? <InstaboxMark size={13} /> : <I.server size={12} />}
    <span>{name}</span>
  </span>
);
