/*
  Settings › General › Voice: one row that sets it up, and once it is, the mic's own switch, the language, the microphone and what was
  downloaded. All of it is this computer's (voice/prefs.ts, voice/packs.ts), so it reads the same in a server's settings.
*/
import { lazy, Suspense, useEffect, useState } from "react";
import { packOf, VOICE_PACKS, voiceMb, voiceName } from "@contracts";
import * as os from "../os";
import { MenuFoot, Pop, Row as MenuRow } from "../ui";
import { ready, removePack, usePacks } from "../voice/packs";
import { setVoicePrefs, speak, useVoicePrefs } from "../voice/prefs";
import { ActionRow, ChoiceRow, Row, Section, SwitchRow } from "./parts";
import { fail } from "./shared";

const VoiceSetup = lazy(() => import("../voice/Setup").then((m) => ({ default: m.VoiceSetup })));
const MORE = "more";

/** The microphones there are, by name. The browser names them only once one was allowed. */
function useMics() {
  const [mics, setMics] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    let on = true;
    const look = () => void media.enumerateDevices().then((all) => on && setMics(all.filter((d) => d.kind === "audioinput" && d.label && d.deviceId !== "default" && d.deviceId !== "communications").map((d) => ({ id: d.deviceId, name: d.label }))), () => {});
    look();
    media.addEventListener("devicechange", look);
    return () => ((on = false), media.removeEventListener("devicechange", look));
  }, []);
  return mics;
}

export function VoiceGroup() {
  const prefs = useVoicePrefs();
  const packs = usePacks();
  const mics = useMics();
  const [setup, setSetup] = useState<{ get?: string } | null>(null);
  const here = packs?.have ?? [];
  const langs = prefs.langs.filter((l) => ready(packs, l));
  const kept = VOICE_PACKS.filter((p) => here.includes(p.id));
  /** A pack goes by the languages you picked of it, or by its first. */
  const nameOf = (id: string) => prefs.langs.filter((l) => packOf(l)?.id === id).map(voiceName).join(", ") || VOICE_PACKS.find((p) => p.id === id)!.speaks[0][1];
  const remove = (id: string) =>
    removePack(id).then((s) => {
      const left = prefs.langs.filter((l) => ready(s, l));
      setVoicePrefs({ langs: left, lang: left.includes(prefs.lang) ? prefs.lang : (left.at(-1) ?? "") });
    }, fail);
  const same = os.windows ? "Same as Windows" : "Same as macOS";
  return (
    <>
      <Section title="Voice" anchor="voice">
        {!ready(packs, prefs.lang) ? (
          <ActionRow title="Talk instead of typing" note={`Your voice stays on ${os.here}.`} words="voice dictation microphone speech speak mic" action="Set up" onAct={() => setSetup({})} />
        ) : (
          <>
            <SwitchRow title="Microphone button" note="Shows beside Send." words="voice dictation speech speak mic talk" checked={prefs.button} onChange={(button) => setVoicePrefs({ button })} back={prefs.button ? undefined : () => setVoicePrefs({ button: true })} />
            <ChoiceRow title="Language you speak" note="You can also switch while you speak." words="voice dictation speech" value={prefs.lang} options={[...langs.map((l) => ({ value: l, label: voiceName(l) })), { value: MORE, label: "More languages" }]} onPick={(l) => (l === MORE ? setSetup({}) : speak(l))} />
            <ChoiceRow title="Microphone" note="Which one Liner listens to." words="voice input device headset" value={mics.some((m) => m.id === prefs.mic) ? prefs.mic : "system"} options={[{ value: "system", label: same }, ...mics.map((m) => ({ value: m.id, label: m.name }))]} onPick={(m) => setVoicePrefs({ mic: m === "system" ? "" : m })} back={prefs.mic ? () => setVoicePrefs({ mic: "" }) : undefined} />
          </>
        )}
        {kept.length > 0 && (
          <Row title="Downloaded languages" note={`${kept.map((p) => nameOf(p.id)).join(", ")} · ${voiceMb(kept.reduce((n, p) => n + p.bytes, 0))} MB`} words="voice remove delete space storage">
            <Pop label="Downloaded languages" menu align="end" triggerClass="lc-btn lc-st-btn" triggerAttrs={{ "data-kind": "box" }} trigger="Remove">
              {(close) => (
                <>
                  {kept.map((p) => (
                    <MenuRow key={p.id} title={nameOf(p.id)} label={`Remove ${nameOf(p.id)}`} end={`${voiceMb(p.bytes)} MB`} onPick={() => (close(), void remove(p.id))} />
                  ))}
                  <MenuFoot>It can be downloaded again.</MenuFoot>
                </>
              )}
            </Pop>
          </Row>
        )}
      </Section>
      {setup && (
        <Suspense fallback={null}>
          <VoiceSetup get={setup.get} done="Done" onClose={() => setSetup(null)} onDone={() => setSetup(null)} />
        </Suspense>
      )}
    </>
  );
}
