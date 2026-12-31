/*
  Settings › Appearance, on top: a small Liner window as it looks now, which stays in sight while the choices under it scroll. It is drawn with the page's
  own colours (the ground, the sheet, the inks, the main buttons, the highlights), so a pick shows on it because it is on the page, a theme of
  your own and the text contrast too. The picture behind the work, the sea and the message box's glass are the look's.
*/
import type { BotFace as Face } from "@contracts";
import { useBackgroundUrl } from "../Backdrop";
import { BotFace } from "../bots/Face";
import { I } from "../icons";
import { homeShown, onDesktop, type Look } from "../look";

/** Two bots, drawn as every bot is. */
const COVE: Face = { shape: "ghost", tint: "ink" };
const PILOT: Face = { shape: "squircle", tint: "navy" };

export function LookPreview({ look }: { look: Look }) {
  const picture = useBackgroundUrl(look.background);
  const desk = onDesktop(look);
  const home = homeShown(look);
  return (
    <div className="lc-st-stick">
      <div className="lc-lkp" role="img" aria-label="How Liner looks now" data-glass={look.composer} style={picture ? { backgroundImage: `url("${picture}")` } : undefined}>
        <div className="lc-lkp-win" data-desk={desk || undefined} aria-hidden>
          <div className="lc-lkp-side">
            <span className="lc-lkp-lights">
              <i />
              <i />
              <i />
            </span>
            <span className="lc-lkp-row">
              <I.newSession size={13} />
              New session
            </span>
            <span className="lc-lkp-row" data-on>
              Add a week view
            </span>
            <span className="lc-lkp-row">Fix the midnight tide</span>
            <span className="lc-lkp-row" data-bot>
              <BotFace face={COVE} size={22} />
              Cove
            </span>
            <span className="lc-lkp-row" data-bot>
              <BotFace face={PILOT} size={22} />
              Pilot
            </span>
          </div>
          <div className="lc-lkp-paper">
            {picture && <span className="lc-lkp-pic" style={{ backgroundImage: `url("${picture}")`, filter: `blur(${(look.bgBlur ?? 28) / 4}px)`, opacity: look.bgShow ?? 0.45 }} />}
            {home === "sea" && <Sea />}
            {home === "dots" && <span className="lc-lkp-word">LINER</span>}
            <span className="lc-lkp-you">Show the tides as a week</span>
            <span className="lc-lkp-said">
              Done. Seven days, <b>week.tsx</b>, and the arrows move through it.
            </span>
            <span className="lc-lkp-box">
              Ask for a change
              <b>
                <I.send size={13} />
              </b>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The sea in two lines, as the picture of it and the preview draw it. */
export const Sea = () => (
  <svg className="lc-lkp-sea" viewBox="0 0 480 60" preserveAspectRatio="none" aria-hidden>
    <path d="M0 24q20-14 40 0t40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0M0 42q20-14 40 0t40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0" fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
  </svg>
);
