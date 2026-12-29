/*
  The logo of an app a bot may use (Gmail, Slack, Notion), in its maker's own colours, for a row or a card about it. The drawings come
  from the sets named in THIRD_PARTY_NOTICES.md: gilbarbara/logos and Simple Icons (CC0), Lobe Icons (MIT), T3 Code's tracker marks
  (MIT) and Phosphor, whose filled logos take the maker's colour. One that is black and white itself is in the current ink, and one too
  dark for a dark window has a lighter shade there. An app with no drawing here has its first letter on a plain tile: a logo is never
  fetched, since asking for it would tell somebody which apps the person uses.
*/
import { useId, type CSSProperties } from "react";
import { DiscordLogoIcon, DropboxLogoIcon, GoogleDriveLogoIcon, InstagramLogoIcon, LinkedinLogoIcon, MicrosoftExcelLogoIcon, MicrosoftOutlookLogoIcon, MicrosoftTeamsLogoIcon, YoutubeLogoIcon, type Icon } from "@phosphor-icons/react";
import { ScmIcon } from "../../scm-icons";
import { letterOf } from "./app-words";
import "./apps.css";

/** `fill`: a colour, or none for the mark's own (`ink`, or the pair of `tint`). `box`: its view, square. */
type Drawn = { box: string; paths: { d: string; fill?: string }[]; tint?: [light: string, dark: string] };
const one = (d: string, light: string, dark = light): Drawn => ({ box: "0 0 24 24", paths: [{ d }], tint: [light, dark] });

const DRAWN: Record<string, Drawn> = {
  slack: { box: "0 0 256 256", paths: [{ d: "M53.841 161.32c0 14.832-11.987 26.82-26.819 26.82S.203 176.152.203 161.32c0-14.831 11.987-26.818 26.82-26.818H53.84zm13.41 0c0-14.831 11.987-26.818 26.819-26.818s26.819 11.987 26.819 26.819v67.047c0 14.832-11.987 26.82-26.82 26.82c-14.83 0-26.818-11.988-26.818-26.82z", fill: "#e01e5a" }, { d: "M94.07 53.638c-14.832 0-26.82-11.987-26.82-26.819S79.239 0 94.07 0s26.819 11.987 26.819 26.819v26.82zm0 13.613c14.832 0 26.819 11.987 26.819 26.819s-11.987 26.819-26.82 26.819H26.82C11.987 120.889 0 108.902 0 94.069c0-14.83 11.987-26.818 26.819-26.818z", fill: "#36c5f0" }, { d: "M201.55 94.07c0-14.832 11.987-26.82 26.818-26.82s26.82 11.988 26.82 26.82s-11.988 26.819-26.82 26.819H201.55zm-13.41 0c0 14.832-11.988 26.819-26.82 26.819c-14.831 0-26.818-11.987-26.818-26.82V26.82C134.502 11.987 146.489 0 161.32 0s26.819 11.987 26.819 26.819z", fill: "#2eb67d" }, { d: "M161.32 201.55c14.832 0 26.82 11.987 26.82 26.818s-11.988 26.82-26.82 26.82c-14.831 0-26.818-11.988-26.818-26.82V201.55zm0-13.41c-14.831 0-26.818-11.988-26.818-26.82c0-14.831 11.987-26.818 26.819-26.818h67.25c14.832 0 26.82 11.987 26.82 26.819s-11.988 26.819-26.82 26.819z", fill: "#ecb22e" }] },
  // Google's drawing of 2020, flat: the newer one is all shades and blur, which say nothing at 14px.
  googlecalendar: { box: "0 0 256 256", paths: [{ d: "M195.368 60.632H60.632v134.736h134.736z", fill: "#fff" }, { d: "M195.368 256L256 195.368l-30.316-5.172l-30.316 5.172l-5.533 27.73z", fill: "#ea4335" }, { d: "M0 195.368v40.421C0 246.956 9.044 256 20.21 256h40.422l6.225-30.316l-6.225-30.316l-33.033-5.172z", fill: "#188038" }, { d: "M256 60.632V20.21C256 9.044 246.956 0 235.79 0h-40.422q-5.532 22.554-5.533 33.196q0 10.641 5.533 27.436q20.115 5.76 30.316 5.76T256 60.631", fill: "#1967d2" }, { d: "M256 60.632h-60.632v134.736H256z", fill: "#fbbc04" }, { d: "M195.368 195.368H60.632V256h134.736z", fill: "#34a853" }, { d: "M195.368 0H20.211C9.044 0 0 9.044 0 20.21v175.158h60.632V60.632h134.736z", fill: "#4285f4" }, { d: "M88.27 165.154c-5.036-3.402-8.523-8.37-10.426-14.94l11.689-4.816q1.59 6.063 5.558 9.398c2.627 2.223 5.827 3.318 9.566 3.318q5.734 0 9.852-3.487c2.746-2.324 4.127-5.288 4.127-8.875q0-5.508-4.345-8.994c-2.897-2.324-6.535-3.486-10.88-3.486h-6.754v-11.57h6.063q5.608 0 9.448-3.033c2.56-2.02 3.84-4.783 3.84-8.303c0-3.132-1.145-5.625-3.435-7.494c-2.29-1.87-5.188-2.813-8.708-2.813c-3.436 0-6.164.91-8.185 2.745a16.1 16.1 0 0 0-4.413 6.754l-11.57-4.817c1.532-4.345 4.345-8.185 8.471-11.503s9.398-4.985 15.798-4.985c4.733 0 8.994.91 12.767 2.745c3.772 1.836 6.736 4.379 8.875 7.613c2.14 3.25 3.2 6.888 3.2 10.93c0 4.126-.993 7.613-2.98 10.476s-4.43 5.052-7.327 6.585v.69a22.25 22.25 0 0 1 9.398 7.327c2.442 3.284 3.672 7.208 3.672 11.79c0 4.58-1.163 8.673-3.487 12.26c-2.324 3.588-5.54 6.417-9.617 8.472c-4.092 2.055-8.69 3.1-13.793 3.1c-5.912.016-11.369-1.685-16.405-5.087m71.797-58.005l-12.833 9.28l-6.417-9.734l23.023-16.607h8.825v78.333h-12.598z", fill: "#4285f4" }] },
  figma: { box: "-64 0 384 384", paths: [{ d: "M64 384c35.328 0 64-28.672 64-64v-64H64c-35.328 0-64 28.672-64 64s28.672 64 64 64", fill: "#0acf83" }, { d: "M0 192c0-35.328 28.672-64 64-64h64v128H64c-35.328 0-64-28.672-64-64", fill: "#a259ff" }, { d: "M0 64C0 28.672 28.672 0 64 0h64v128H64C28.672 128 0 99.328 0 64", fill: "#f24e1e" }, { d: "M128 0h64c35.328 0 64 28.672 64 64s-28.672 64-64 64h-64z", fill: "#ff7262" }, { d: "M256 192c0 35.328-28.672 64-64 64s-64-28.672-64-64s28.672-64 64-64s64 28.672 64 64", fill: "#1abcfe" }] },
  // Black and white itself.
  notion: { box: "0 0 24 24", paths: [{ d: "M15.257.055l-13.31.98C.874 1.128.5 1.83.5 2.667v14.559c0 .654.233 1.213.794 1.96l3.129 4.06c.513.653.98.794 1.962.745l15.457-.932c1.307-.093 1.681-.7 1.681-1.727V4.954c0-.53-.21-.684-.829-1.135l-.106-.078L18.34.755c-1.027-.746-1.45-.84-3.083-.7zm-8.521 4.63c-1.263.086-1.549.105-2.266-.477L2.647 2.76c-.186-.187-.092-.42.375-.466l12.796-.933c1.074-.094 1.634.28 2.054.606l2.195 1.587c.093.047.326.326.047.326l-13.216.794-.162.01zM5.263 21.193V7.287c0-.606.187-.886.748-.933l15.176-.886c.515-.047.748.28.748.886v13.81c0 .609-.093 1.122-.934 1.168l-14.523.84c-.842.047-1.215-.232-1.215-.98zm14.338-13.16c.093.422 0 .842-.422.89l-.699.139v10.264c-.608.327-1.168.513-1.635.513-.747 0-.934-.232-1.495-.932l-4.576-7.185v6.952l1.448.327s0 .84-1.169.84l-3.221.186c-.094-.187 0-.654.327-.747l.84-.232V9.853L7.832 9.76c-.093-.42.14-1.026.794-1.073l3.456-.232 4.763 7.279v-6.44l-1.214-.14c-.094-.513.28-.887.747-.933l3.223-.187z" }] },
  hubspot: one("M18.164 7.93V5.084a2.2 2.2 0 0 0 1.267-1.978v-.067A2.2 2.2 0 0 0 17.238.845h-.067a2.2 2.2 0 0 0-2.193 2.193v.067a2.2 2.2 0 0 0 1.252 1.973l.013.006v2.852a6.2 6.2 0 0 0-2.969 1.31l.012-.01l-7.828-6.095A2.497 2.497 0 1 0 4.3 4.656l-.012.006l7.697 5.991a6.2 6.2 0 0 0-1.038 3.446a6.2 6.2 0 0 0 1.147 3.607l-.013-.02l-2.342 2.343a2 2 0 0 0-.58-.095h-.002a2.033 2.033 0 1 0 2.033 2.033a2 2 0 0 0-.1-.595l.005.014l2.317-2.317a6.247 6.247 0 1 0 4.782-11.134l-.036-.005zm-.964 9.378a3.206 3.206 0 1 1 3.215-3.207v.002a3.206 3.206 0 0 1-3.207 3.207z", "#ff7a59"),
  linear: one("M2.886 4.18A11.98 11.98 0 0 1 11.99 0C18.624 0 24 5.376 24 12.009c0 3.64-1.62 6.903-4.18 9.105L2.887 4.18ZM1.817 5.626l16.556 16.556q-.787.496-1.65.866L.951 7.277q.371-.863.866-1.65ZM.322 9.163l14.515 14.515q-1.066.26-2.195.322L0 11.358a12 12 0 0 1 .322-2.195m-.17 4.862l9.823 9.824a12.02 12.02 0 0 1-9.824-9.824Z", "#5e6ad2", "#8b95f0"),
  stripe: one("M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409c0-.831.683-1.305 1.901-1.305c2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0C9.667 0 7.589.654 6.104 1.872C4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219c2.585.92 3.445 1.574 3.445 2.583c0 .98-.84 1.545-2.354 1.545c-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813c1.664-1.305 2.525-3.236 2.525-5.732c0-4.128-2.524-5.851-6.594-7.305z", "#635bff", "#8a84ff"),
  jira: one("M11.571 11.513H0a5.218 5.218 0 0 0 5.232 5.215h2.13v2.057A5.215 5.215 0 0 0 12.575 24V12.518a1.005 1.005 0 0 0-1.005-1.005zm5.723-5.756H5.736a5.215 5.215 0 0 0 5.215 5.214h2.129v2.058a5.218 5.218 0 0 0 5.215 5.214V6.758a1.001 1.001 0 0 0-1.001-1.001zM23.013 0H11.455a5.215 5.215 0 0 0 5.215 5.215h2.129v2.057A5.215 5.215 0 0 0 24 12.483V1.005A1.001 1.001 0 0 0 23.013 0Z", "#0052cc", "#4c9aff"),
};
const GLYPH: Record<string, { Glyph: Icon; tint: [light: string, dark: string] }> = {
  googledrive: { Glyph: GoogleDriveLogoIcon, tint: ["#1a73e8", "#669df6"] },
  outlook: { Glyph: MicrosoftOutlookLogoIcon, tint: ["#0078d4", "#4aa8ee"] },
  excel: { Glyph: MicrosoftExcelLogoIcon, tint: ["#107c41", "#3fa66d"] },
  microsoft_teams: { Glyph: MicrosoftTeamsLogoIcon, tint: ["#5059c9", "#8a91ec"] },
  discordbot: { Glyph: DiscordLogoIcon, tint: ["#5865f2", "#7d88f7"] },
  dropbox: { Glyph: DropboxLogoIcon, tint: ["#0061ff", "#4c91ff"] },
  linkedin: { Glyph: LinkedinLogoIcon, tint: ["#0a66c2", "#4b97e0"] },
  instagram: { Glyph: InstagramLogoIcon, tint: ["#d62976", "#ec5c9a"] },
  youtube: { Glyph: YoutubeLogoIcon, tint: ["#ff0033", "#ff3355"] },
};
/** The same mark for apps that are one thing under two names at Composio. */
const SAME: Record<string, string> = { discord: "discordbot", slackbot: "slack" };

/** Decorative: the app's name is always said beside it. */
export function AppLogo({ app, size = 18 }: { app: { slug: string; name: string }; size?: number }) {
  const slug = SAME[app.slug] ?? app.slug;
  if (slug === "gmail") return <Gmail size={size} />;
  if (slug === "trello") return <Trello size={size} />;
  if (slug === "github" || slug === "gitlab" || slug === "bitbucket") return <span className="lc-app-logo"><ScmIcon id={slug} size={size} /></span>;
  const glyph = Object.hasOwn(GLYPH, slug) ? GLYPH[slug] : undefined;
  if (glyph) return <span className="lc-app-logo" data-tint="" style={tint(glyph.tint)}><glyph.Glyph size={size} weight="fill" aria-hidden focusable={false} /></span>;
  const drawn = Object.hasOwn(DRAWN, slug) ? DRAWN[slug] : undefined;
  if (!drawn)
    return (
      <span className="lc-app-logo lc-app-letter" aria-hidden style={{ width: size, height: size, fontSize: Math.round(size * 0.58) }}>
        {letterOf(app.name)}
      </span>
    );
  return (
    <svg className="lc-app-logo" data-tint={drawn.tint ? "" : undefined} style={drawn.tint && tint(drawn.tint)} width={size} height={size} viewBox={drawn.box} fill="currentColor" fillRule="evenodd" aria-hidden focusable={false}>
      {drawn.paths.map((p) => (
        <path key={p.d} d={p.d} fill={p.fill} />
      ))}
    </svg>
  );
}
const tint = ([light, dark]: [string, string]) => ({ "--lc-app-light": light, "--lc-app-dark": dark }) as CSSProperties;

/** Its gradients have ids of this drawing's own, so two on one page don't share theirs. */
function Gmail({ size }: { size: number }) {
  const id = useId();
  return (
    <svg className="lc-app-logo" width={size} height={size} viewBox="0 -26 256 256" aria-hidden focusable={false}>
      <defs>
        <linearGradient id={`${id}-a`} x1="165" x2="165" y1="44" y2="166" gradientUnits="userSpaceOnUse">
          <stop stopColor="#60d673" />
          <stop offset=".17" stopColor="#42c868" />
          <stop offset=".39" stopColor="#0ebc5f" />
          <stop offset=".62" stopColor="#00a9bb" />
          <stop offset=".86" stopColor="#3c90ff" />
          <stop offset="1" stopColor="#3186ff" />
        </linearGradient>
        <linearGradient id={`${id}-b`} x1="8" x2="184" y1="46.13" y2="46.13" gradientUnits="userSpaceOnUse">
          <stop offset=".08" stopColor="#ff63a0" />
          <stop offset=".3" stopColor="#fc413d" />
          <stop offset=".65" stopColor="#fc413d" />
          <stop offset=".72" stopColor="#fc5c30" />
          <stop offset=".86" stopColor="#feb10c" />
          <stop offset=".91" stopColor="#fec700" />
          <stop offset=".96" stopColor="#ffdb0f" />
        </linearGradient>
      </defs>
      <path fill={`url("#${id}-a")`} d="M146 44h38v110c0 6.627-5.373 12-12 12h-20a6 6 0 0 1-6-6z" transform="translate(-11.636 -37.818)scale(1.45454)" />
      <path fill="#fc413d" d="M55.273 26.182H0v160c0 9.638 7.816 17.454 17.455 17.454h29.09a8.727 8.727 0 0 0 8.728-8.728z" />
      <path fill={`url("#${id}-b")`} d="M39.226 30.456c-8.033-6.752-20.018-5.714-26.77 2.319c-6.752 8.032-5.714 20.017 2.319 26.77l76.078 63.949a8 8 0 0 0 10.295 0l76.078-63.95c8.032-6.752 9.07-18.737 2.318-26.77c-6.752-8.032-18.737-9.07-26.769-2.318L96 78.18z" transform="translate(-11.636 -37.818)scale(1.45454)" />
    </svg>
  );
}
const Trello = ({ size }: { size: number }) => (
  <svg className="lc-app-logo" width={size} height={size} viewBox="0 0 256 256" aria-hidden focusable={false}>
    <rect width="256" height="256" rx="25" fill="#0079bf" />
    <rect width="78.08" height="112" x="144.64" y="33.28" rx="12" fill="#fff" />
    <rect width="78.08" height="176" x="33.28" y="33.28" rx="12" fill="#fff" />
  </svg>
);
