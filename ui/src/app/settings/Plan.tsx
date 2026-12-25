/*
  Settings › Liner plan: what is coming, and nothing more. There is no plan to buy yet, so nothing here can be pressed, and no request goes out from this
  page or about it.
*/
import { I } from "../icons";
import * as os from "../os";
import { Tag } from "../ui";
import { FactRow, Picture, Section } from "./parts";
import "./plan.css";

const PLANS: { name: string; price: string; per?: string; now?: boolean; has: string[] }[] = [
  { name: "Your own", price: "$0", now: true, has: ["Your own AI plans and keys", `${os.Here} or your own server`, "Every feature"] },
  { name: "Plus", price: "$20", per: "a month", has: ["Cloud computer, 4 GB", "2 CPUs, sleeps when idle", "Models included", "About 240 bot jobs a month"] },
  { name: "Pro", price: "$50", per: "a month", has: ["Cloud computer, 8 GB", "4 CPUs, daily backups", "Models included", "About 800 bot jobs a month"] },
];

export function PlanPlace() {
  return (
    <Section title="Plans" anchor="plans">
      <Picture>
        <ul className="lc-plan-cards">
          {PLANS.map((p) => (
            <li key={p.name} className="lc-plan-card" data-on={p.now || undefined}>
              <span className="lc-plan-n">
                <b>{p.name}</b>
                <Tag tone="muted">{p.now ? "Now" : "Soon"}</Tag>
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
      </Picture>
      <FactRow title="Not ready yet" note="It opens here. Until then Liner sends nothing about it." />
      <FactRow title="Your own plans still work" note={<span className="lc-st-whole">Claude Code and Codex will sign in on the cloud computer themselves. Liner never sells their use.</span>} />
      <FactRow title="When the included use runs out" note="Never an extra charge. You will choose what happens." fact="Soon" />
    </Section>
  );
}
