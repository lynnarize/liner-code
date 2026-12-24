/*
  "Sessions it starts", in a bot's profile: the model its sessions run on, the one it asks for when a job is tricky, and when it
  asks you first. Each is this bot's own pick, or what Settings › Bots says for every bot (BotDefaults.tsx), which the row
  names in grey. A bot can change none of them (engine/src/bot-main.ts).
*/
import type { Bot, BotAsks } from "@contracts";
import { asksOf, strongPick, usualPick } from "@contracts";
import { toast } from "@liner/components/toast/toast";
import { rpc, useEngine } from "../engine";
import { I } from "../icons";
import { Pop, Row, Sep } from "../ui";
import { pickSaid } from "./page-words";
import { PickChip } from "./PickChip";

const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : String(e));
/** When a bot asks, in the words Settings and the profile share. */
export const ASKS: { id: BotAsks; label: string }[] = [
  { id: "every", label: "Every time" },
  { id: "stronger", label: "For a stronger one" },
  { id: "never", label: "Never" },
];
export const asksLabel = (a: BotAsks) => ASKS.find((x) => x.id === a)!.label;

export function SessionModels({ bot }: { bot: Bot }) {
  const providers = useEngine((s) => s.providers);
  const settings = useEngine((s) => s.settings);
  const usual = usualPick(bot, settings, providers);
  const strong = strongPick(bot, settings, providers);
  const asks = asksOf(bot, settings);
  const save = (p: Partial<Pick<Bot, "work" | "strong" | "asks">> | { work?: null; strong?: null; asks?: null }) => void rpc("bots.update", { id: bot.id, ...p }).catch(fail);
  // The way back to what Settings says, pinned over the models, with what that is now.
  const back = (key: "work" | "strong", close: () => void) => {
    const now = key === "work" ? usualPick({ ...bot, work: undefined }, settings, providers) : strongPick({ ...bot, strong: undefined }, settings, providers);
    return <Row title="As in Settings › Bots" note={now ? pickSaid(now, providers) : "Nothing stronger is listed"} keepNote rove on={!bot[key]} icon={<I.settings size={14} />} onPick={() => (bot[key] && save({ [key]: null }), close())} />;
  };
  return (
    <div className="lc-pf-card">
      <div className="lc-pf-set">
        <I.compose size={16} className="lc-pf-ic" />
        <span className="lc-pf-t">Usual model</span>
        <span className="lc-grow" />
        <PickChip label="Its sessions' usual model" value={bot.askOnce && !bot.work ? undefined : usual} empty="Not set yet" mark={false} tail={bot.work || (bot.askOnce && !bot.work) ? undefined : "Default"} first={(close) => back("work", close)} onPick={(p) => save({ work: p })} />
      </div>
      <div className="lc-pf-set">
        <I.effort size={16} className="lc-pf-ic" />
        <span className="lc-pf-t">For tricky jobs</span>
        <span className="lc-grow" />
        <PickChip label="Its model for tricky jobs" value={strong} empty="None stronger" mark={false} tail={strong && !bot.strong ? "Default" : undefined} first={(close) => back("strong", close)} onPick={(p) => save({ strong: p })} />
      </div>
      <div className="lc-pf-set">
        <I.hand size={16} className="lc-pf-ic" />
        <span className="lc-pf-t">Asks first</span>
        <span className="lc-grow" />
        <Pop
          label={`Asks first: ${asksLabel(asks)}. Change it`}
          menu
          align="end"
          width={240}
          triggerClass="lc-pf-sel"
          trigger={
            <>
              {asksLabel(asks)}
              <I.chevD size={11} />
            </>
          }
        >
          {(close) => (
            <>
              <Row title="As in Settings › Bots" note={asksLabel(settings.botDefaults?.asks ?? "stronger")} keepNote on={!bot.asks} onPick={() => (save({ asks: null }), close())} />
              <Sep />
              {ASKS.map((a) => (
                <Row key={a.id} title={a.label} on={bot.asks === a.id} onPick={() => (save({ asks: a.id }), close())} />
              ))}
            </>
          )}
        </Pop>
      </div>
    </div>
  );
}
