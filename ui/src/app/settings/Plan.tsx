/*
  Settings › Liner plan: what is coming, and nothing more. There is no plan to buy yet, so nothing here can be pressed (the choice at its foot is off and saves nothing), and no
  request goes out from this page or about it.
*/
import { I } from "../icons";
import * as os from "../os";
import { Segmented } from "@liner/components/segmented/segmented";
import { Tag } from "../ui";
import { Row, Section } from "./parts";
import "./plan.css";

const PLANS: { name: string; price: string; per: string; now?: boolean; has: string[] }[] = [
  { name: "Your own", price: "$0", per: "today", now: true, has: ["Your Claude Code, Codex and keys", `Bots on ${os.here} or your own server`, "Every feature in the app"] },
  { name: "Plus", price: "$20", per: "a month", has: ["Cloud computer: 2 CPUs, 4 GB", "Open models included, about 240 bot jobs a month", "Sleeps when idle, wakes for a message"] },
  { name: "Pro", price: "$50", per: "a month", has: ["Cloud computer: 4 CPUs, 8 GB", "Open models included, about 800 bot jobs a month", "Daily backups"] },
];

export function PlanPlace() {
  return (
    <>
      <ul className="lc-plan-cards">
        {PLANS.map((p) => (
          <li key={p.name} className="lc-plan-card" data-on={p.now || undefined}>
            <span className="lc-plan-n">
              <b>{p.name}</b>
              <Tag tone="muted">{p.now ? "Current" : "Soon"}</Tag>
            </span>
            <span className="lc-plan-p">
              <b>{p.price}</b> {p.per}
            </span>
            {p.has.map((h) => (
              <span key={h} className="lc-plan-h">
                <I.check size={14} />
                <span>{h}</span>
              </span>
            ))}
          </li>
        ))}
      </ul>
      <p className="lc-plan-wait">Not ready yet. It opens here when it is; until then Liner sends nothing about it.</p>
      <Section title="With your own plans">
        <Row title="Your own plans will still work" note="Claude Code and Codex sign in on the cloud computer themselves. Liner never sells their use." />
        <Row title="When the included use runs out" note="Never an extra charge. You will choose here what happens then." off>
          <Tag tone="muted">Soon</Tag>
          <Segmented size="sm" value="ask" onValueChange={() => {}} options={[{ value: "ask", label: "Ask me", disabled: true }, { value: "wait", label: "Wait", disabled: true }, { value: "own", label: "Use my own plan", disabled: true }]} aria-label="When the included use runs out, coming later" />
        </Row>
      </Section>
    </>
  );
}
