/*
  Talking instead of typing: what turns speech into words on this computer. TinyASR (github.com/dkaraush/tinyasr, Apache-2.0) is the
  recognizer; the app carries its program and each language is a pack downloaded once, by the engine (engine/src/voice.ts), from that
  repository at one commit. A pack is used only when its size and SHA-256 are these, so what runs is what was looked at.
  A pack holds a few languages, and one recognition hears one of them.
*/

/** The commit the packs below were read from. */
export const VOICE_COMMIT = "c2e03f26442ab2e4b9e14c3919a85eede2f86d84";
export const VOICE_FROM = `https://raw.githubusercontent.com/dkaraush/tinyasr/${VOICE_COMMIT}/models`;

/** `speaks`: the recognizer's own code for each language, and the language's name in itself. */
export type VoicePack = { id: string; bytes: number; sha256: string; speaks: [code: string, name: string][] };

/** What tells speech from silence (Silero VAD): every language needs it, so it comes with the first one. */
export const VOICE_EAR = { id: "silero_vad", bytes: 1936861, sha256: "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13" };

export const VOICE_PACKS: VoicePack[] = [
  { id: "id-ms", bytes: 31307751, sha256: "6182c427226c7ac59e92690fb86cde8414eba8ecb41af1d048bfb19d0e552756", speaks: [["id", "Bahasa Indonesia"], ["ms", "Bahasa Melayu"]] },
  { id: "en-ru-uk", bytes: 33400935, sha256: "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53", speaks: [["en", "English"], ["ru", "Русский"], ["uk", "Українська"]] },
  { id: "en-es-it-pt", bytes: 32201841, sha256: "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20", speaks: [["es", "Español"], ["it", "Italiano"], ["pt", "Português"]] },
  { id: "fr-de", bytes: 32274593, sha256: "bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226", speaks: [["fr", "Français"], ["de", "Deutsch"]] },
  { id: "nl-sv-no-da-is-af", bytes: 38278216, sha256: "f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234", speaks: [["nl", "Nederlands"], ["sv", "Svenska"], ["no-Bokmål", "Norsk"], ["da", "Dansk"], ["is", "Íslenska"], ["af", "Afrikaans"]] },
  { id: "pl-cs-sk", bytes: 31813790, sha256: "571550b959e5214de3d8426db75cf108eda63bb532795200c32f0838fbb91849", speaks: [["pl", "Polski"], ["cs", "Čeština"], ["sk", "Slovenčina"]] },
  { id: "bg-sr-hr-bs-sl-mk", bytes: 36792926, sha256: "633afa5ce0d5f8395bf340c40d74135e8c688e9039d7a29b2f3793ceb1fe55a9", speaks: [["bg", "Български"], ["sr", "Српски"], ["hr", "Hrvatski"], ["bs", "Bosanski"], ["sl", "Slovenščina"], ["mk", "Македонски"]] },
  { id: "hu-fi-et", bytes: 37774766, sha256: "1a9748a89206e1dd0d34111d36e9c26e6ce81118da9258287601adcaaebca353", speaks: [["hu", "Magyar"], ["fi", "Suomi"], ["et", "Eesti"]] },
  { id: "ro-sq", bytes: 36809390, sha256: "3ded1e7a2330cf38ebabbf1521d90f91ab6f3c32fbf01be009910fc190546d91", speaks: [["ro", "Română"], ["sq", "Shqip"]] },
  { id: "lt-lv", bytes: 36807639, sha256: "908d833e27a77289c20ff114b9567e45836d33eb7b79af037df649906b7d6991", speaks: [["lt", "Lietuvių"], ["lv", "Latviešu"]] },
  { id: "el", bytes: 35845004, sha256: "d3f8672c1908d2bcc34c92ee33b32ea89deea0c0e94559b923d5b4a7f3cc2361", speaks: [["el", "Ελληνικά"]] },
  { id: "be", bytes: 36771925, sha256: "550c75a2e67f7d9a8f9a294a30d174ea3d4e6823035ce7905581f034c406f744", speaks: [["be", "Беларуская"]] },
  { id: "tr-az", bytes: 31313514, sha256: "84120b4649fa4d0d44888ef149d03cac9e4cdfd895d3dd17739f07cc63c85f67", speaks: [["tr", "Türkçe"], ["az", "Azərbaycan"]] },
  { id: "ka-hy", bytes: 36813389, sha256: "28977ea8f4dae34968e1bc8f717dc8c34773fdbad97e5991c4fa369e22e5d73b", speaks: [["ka", "ქართული"], ["hy", "Հայերեն"]] },
  { id: "kk-ky", bytes: 37766871, sha256: "8cebf29c2f128fbbeed46a93681f47303dc80d0418a723671ba56fe2c2da1f06", speaks: [["kk", "Қазақ тілі"], ["ky", "Кыргызча"]] },
  { id: "uz", bytes: 34192850, sha256: "525696fb30a35ca5adb5615faec55553f451b9c2aa5401b33fa15bec2ae833b6", speaks: [["uz-Latn", "Oʻzbekcha"]] },
  { id: "tg", bytes: 36742404, sha256: "33eaf337b15c98673606e8865be06aa5847c329aed16fd623ac80cdf46592785", speaks: [["tg", "Тоҷикӣ"]] },
  { id: "tk", bytes: 36778359, sha256: "17c8a03f92f6a80f3d20536fea81b685b8fe801f7b2226c767cf0f27fb27c967", speaks: [["tk", "Türkmençe"]] },
  { id: "tt-ba", bytes: 37754690, sha256: "ef115fb5378a2dfed47504c39383fb64a57561fdc417044e1732a2959b7feb7c", speaks: [["tt", "Татарча"], ["ba", "Башҡортса"]] },
  { id: "mn", bytes: 36715471, sha256: "4ad0c074a4996f2e7de27a96504b5967fb53dc218b1c701c7c7b34d87f50f295", speaks: [["mn", "Монгол"]] },
  { id: "ar", bytes: 31288207, sha256: "5fe1ead077de58c3ad899b9ca8f25bf64797872ca8f8a380d41a8ed927e8cbb4", speaks: [["ar", "العربية"]] },
  { id: "he", bytes: 37799563, sha256: "dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365", speaks: [["he", "עברית"]] },
  { id: "fa", bytes: 35815700, sha256: "aaec798b1752cac92070a21f76ade1eb5773d118990345006f92891978a81514", speaks: [["fa", "فارسی"]] },
  { id: "ku", bytes: 36787172, sha256: "9036cad19914bbdef6e57e75632c397bfea8a38fa2c247ac07098deb73e4b04a", speaks: [["ku-Kurmanji", "Kurdî (Kurmancî)"], ["ku-Sorani", "کوردی (سۆرانی)"]] },
  { id: "hi-mr-ur", bytes: 31845599, sha256: "5f537351717b1770462a9d5b5c073e02a8f861b7610afcf517f7b7127cff3840", speaks: [["hi", "हिन्दी"], ["mr", "मराठी"], ["ur", "اردو"]] },
  { id: "bn", bytes: 35834382, sha256: "acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791", speaks: [["bn", "বাংলা"]] },
  { id: "gu-bn-pa-si-or-as", bytes: 38290793, sha256: "5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d", speaks: [["gu", "ગુજરાતી"], ["pa", "ਪੰਜਾਬੀ"], ["si", "සිංහල"], ["or", "ଓଡ଼ିଆ"], ["as", "অসমীয়া"]] },
  { id: "ta-te-kn-ml", bytes: 38749394, sha256: "650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853", speaks: [["ta", "தமிழ்"], ["te", "తెలుగు"], ["kn", "ಕನ್ನಡ"], ["ml", "മലയാളം"]] },
  { id: "zh", bytes: 37248441, sha256: "5c381dab6ed388ac485c957835e3fe0d67edaebf00c98163b0666dabab478eea", speaks: [["zh-Hans", "简体中文"], ["zh-Hant", "繁體中文"]] },
  { id: "yue", bytes: 39728127, sha256: "8e7cce5aed5c546930259bb7f0eb5073b72194c2a403775b5b30e00c32fec29e", speaks: [["yue", "粵語"]] },
  { id: "ja", bytes: 38764152, sha256: "a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7", speaks: [["ja", "日本語"]] },
  { id: "ko", bytes: 37771646, sha256: "90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0", speaks: [["ko", "한국어"]] },
  { id: "vi", bytes: 36794081, sha256: "3181dd5e2382c447fb09e204b90dd43f5cf93d44dab32ee20bb2b162cee139bb", speaks: [["vi", "Tiếng Việt"]] },
  { id: "th-lo", bytes: 36804890, sha256: "eb8454822468b5d6b84846cd51ad92b1714278d435cefb818f8b43de68916e5c", speaks: [["th", "ไทย"], ["lo", "ລາວ"]] },
  { id: "en-km", bytes: 30127841, sha256: "3c967ecf85208ef859f8610084df306b844f01a82f072aeda1413f960774d590", speaks: [["km", "ខ្មែរ"]] },
  { id: "my", bytes: 35838550, sha256: "d0deec7b8c745e5f66424c3b98e745d300b0c5f881372a040216dfcbdffda7ce", speaks: [["my", "မြန်မာ"]] },
  { id: "am", bytes: 36730123, sha256: "51a75b6df8bdc1b1d220015c5a9849499dfe63b8e1c59b7e9d4fa5777f6bb827", speaks: [["am", "አማርኛ"]] },
];

/** The file of a pack, as it is named there and kept here. */
export const voiceFile = (id: string) => (id === VOICE_EAR.id ? `${id}.onnx.gz` : `${id}.tzf.gz`);
export const packOf = (code: string) => VOICE_PACKS.find((p) => p.speaks.some(([c]) => c === code));
export const voiceName = (code: string) => packOf(code)?.speaks.find(([c]) => c === code)?.[1] ?? code;
/** What a language would still download, in bytes: none once its pack is here. */
export const voiceLeft = (code: string, have: string[]) => {
  const pack = packOf(code);
  return !pack || have.includes(pack.id) ? 0 : pack.bytes + (have.length ? 0 : VOICE_EAR.bytes);
};
/** Megabytes, as a download is said. */
export const voiceMb = (bytes: number) => Math.round(bytes / 1e6);

/** What is here: `have` names packs ready to use. `getting` is the one download going on; `failed` why the last one ended. */
export type VoiceState = { have: string[]; getting?: { pack: string; done: number; total: number }; failed?: { pack: string; why: string } };
