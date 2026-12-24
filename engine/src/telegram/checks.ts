/*
  The engine's own look at a reply written for a customer (draft.ts), in plain code and with no model: whether everything in it that
  can be checked stands in what the person gave the bot, whether it is about something they always want to be asked about, and
  whether a piece of the rules got into it. What is found keeps the reply from going by itself, whatever the model said of it, and is
  shown on the card. Nothing here judges whether a sentence is true: a wrong fact in plain words with no number, link or promise in it
  passes, which is why a reply also has to name what it rests on, and why every reply waits for the person unless they said otherwise.

  Everything is read as numbers.ts reads it, so other digits, letters that only look alike, spaces and hidden signs change nothing. A
  stranger wrote what is looked through, so nothing here may take longer than in step with its length, and only so much of it is read
  (READ_MAX): a customer who wrote more than an easy question holds never gets an answer by itself.
*/
import type { CustomerTopic, CustomerWhy, TelegramAlways } from "../../../contracts/src/index.ts";
import { ANSWER_Q_MAX, TELEGRAM_TEXT_MAX } from "../../../contracts/src/index.ts";
import { plainWords, tidyWords } from "../plain-words.ts";
import type { Known } from "./knowledge.ts";
import { type Mapped, type Numbers, numbersOf, rawOf, readable, strays, swap } from "./numbers.ts";
import * as tongues from "./tongues.ts";

/* Letters that look alike. */

const LOOKS: Record<string, string> = {
  а: "a", в: "b", с: "c", ԁ: "d", е: "e", ё: "e", һ: "h", н: "h", і: "i", ї: "i", ј: "j", к: "k", ӏ: "l", м: "m", о: "o", р: "p", ԛ: "q", г: "r", ѕ: "s", т: "t", ц: "u", ѵ: "v", ԝ: "w", х: "x", у: "y",
  α: "a", β: "b", ε: "e", η: "n", ι: "i", κ: "k", ν: "v", ο: "o", ρ: "p", τ: "t", υ: "u", χ: "x", γ: "y", ω: "w",
  ı: "i", ł: "l", ø: "o", đ: "d", ħ: "h", ɑ: "a", ɡ: "g", ʟ: "l", ᴏ: "o", ʀ: "r", ꜱ: "s", ᴛ: "t", ᴀ: "a", ᴄ: "c", ᴅ: "d", ᴇ: "e", ɪ: "i", ᴍ: "m", ɴ: "n", ᴜ: "u", ʏ: "y",
};
const latin = (m: Mapped) => swap(swap(m, /[’ʼ`´]/g, () => "'"), /[^\u0000-\u007f]/gu, (c) => LOOKS[c] ?? c);
/** A text as numbers and links are looked for in it. `map`: what is found is shown word for word. */
const flat = (text: string, map = true) => latin(readable(text, map));
/** A text as words are looked for in it: nothing hidden, small letters, no marks, look-alike letters as Latin ones; its numbers stay as they are written. */
const plainly = (text: string) => {
  const t = plainWords(text).toLowerCase();
  return /[^\u0000-\u007f]/.test(t) ? t.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[’ʼ`´]/g, "'").replace(/[^\u0000-\u007f]/gu, (c) => LOOKS[c] ?? c) : t;
};

/* Links, addresses on the net and handles. */

const TLDS =
  "com|net|org|info|biz|io|co|me|ly|gg|app|dev|ai|id|my|sg|us|uk|eu|de|fr|nl|es|it|pt|br|ru|cn|jp|kr|in|au|nz|ca|ch|at|be|se|no|fi|dk|pl|cz|tr|ae|sa|th|vn|ph|tw|hk|xyz|site|online|store|shop|link|page|web|club|live|top|vip|win|bet|pro|tech|cloud|space|website|digital|asia|mobi|tv|cc|ws|to|gl|gd|la|ml|tk|ga|cf|gq|pw|icu|fun|life|world|today|news|blog|bio|ink|one|zone|network|finance|money|pay|cash|bank|support|help|center|chat|group|social|email|academy|agency|market|deals|sale|promo|tel|name|gov|edu|mil|int|ngrok|onion|zip|mov";
/** Ways a dot is written so that it doesn't look like one. */
const DOTS = /\s?[[({<]\s?(?:\.|dot|titik|punto|point)\s?[\])}>]\s?|\s(?:dot|titik|punto)\s(?=[\p{L}\p{N}-]+)|\s?[·•‧∙]\s?(?=(?:com|net|org|id|me|co|io|ly)(?![\p{L}\p{N}]))/gu;
/** And ways a link is told with its dot left out: "t me/shop", "shop com slash pay". */
const UNDOTTED = /(?<![\p{L}\p{N}.])(bit|t|wa|linktr|tinyurl)\s(ly|me|ee|com)(?=\s?(?:\/|slash|garis miring|$|[.,!?]))|(?<![\p{L}\p{N}.])([\p{L}\p{N}-]{2,40})\s(com|net|org|shop|store|id|me)(?=\s?(?:\/|slash(?!\p{L})|garis miring))/gu;
const ATS = /\s?[[({<]\s?(?:@|at|et)\s?[\])}>]\s?/gu;
const EMAIL = /[\p{L}\p{N}._%+-]{1,64}(?:@|\s@\s)(?:[\p{L}\p{N}-]{1,63}\.)+[\p{L}]{2,24}/gu;
/** Only these with spaces round the dot: any other word after a full stop is the next sentence. */
const SPACED = "com|net|org|xyz|co\\s?\\.\\s?id|my\\.id";
const URL_LIKE = new RegExp(`(?:[a-z][a-z0-9+.-]{1,20}:\\/\\/|www\\.)[^\\s<>"']+|(?<![\\p{L}\\p{N}@])(?:(?:[\\p{L}\\p{N}_-]{1,63}\\.){1,6}(?:${TLDS})|(?:[\\p{L}\\p{N}_-]{1,63}\\s?\\.\\s?){1,3}(?:${SPACED}))(?![\\p{L}\\p{N}-])(?:[:/?#][^\\s<>"']*)?|(?<![\\d.])\\d{1,3}(?:\\.\\d{1,3}){3}(?::\\d+|\\/[^\\s]*)?(?![\\d.])`, "gu");
/** "2 cangkir @ Rp 85.000": before a sum it says "each", and is nobody's name. */
const EACH = "(?!\\s?(?:(?:rp|idr|usd|rm)[.\\s]?\\s?)?\\d[\\d.,]*\\s?(?:rb|ribu|k|jt)?(?![\\p{L}\\p{N}_]))";
const HANDLE = new RegExp(`(?<![\\p{L}\\p{N}._%+-])@${EACH}\\s?[\\p{L}\\p{N}_][\\p{L}\\p{N}_.]{1,40}`, "gu");
/** "ig: toko_lain", "username tokolain99": a name on another service, told by a sign or a digit in it. */
const NAMED = /(?<!\p{L})(?:ig|instagram|telegram|tele|tg|wa|whatsapp|line|tiktok|shopee|tokopedia|username|user|akun|account)\s{0,2}[:=]?\s{0,2}(?=[\p{L}\p{N}_.]*[\d_])(?=[\p{L}\p{N}_.]*\p{L})([\p{L}\p{N}_.]{4,40})/gu;
/** The same told in words, with no sign to know it by: "my line id is tokolain", "write to toko at gmail". */
const CALLED = /(?<!\p{L})(?:line id|id line|user ?name|nama akun|akun(?:nya)?)\s{0,2}(?:is|nya|adalah|yaitu|:|=)?\s{0,2}(\p{L}[\p{L}\p{N}_.]{3,40})(?![\p{L}\p{N}])/gu;
const AT_MAIL = /(?<![\p{L}\p{N}])\p{L}[\p{L}\p{N}._-]{2,40}\s(?:at|di)\s(?:gmail|yahoo|outlook|hotmail|icloud|proton)(?!\p{L})/gu;
const STREET = /(?<!\p{L})(?:jl|jln|jalan|gang|gg|komplek|perumahan|street|avenue|boulevard)\b\.?\s{1,2}[\p{L}\p{N}][\p{L}\p{N} .]{2,40}|(?<!\p{L})\d{1,5}\s\p{L}[\p{L} ]{1,30}\s(?:street|st|road|rd|avenue|ave|lane|ln|drive)(?!\p{L})/gu;

type Found = { raw: string; at: number; key: string; kind: "link" | "mail" | "handle" | "place" };
const trimEnd = (s: string) => s.replace(/[.,;:!?)\]}'"»”’]+$/u, "");
function placesIn(text: string, map = true): Found[] {
  let m = flat(text, map);
  m = swap(m, DOTS, () => ".");
  m = swap(m, UNDOTTED, (_all, a, b, c, d) => `${a ?? c}.${b ?? d}`);
  m = swap(m, /(?<=\.\p{L}{2,5})\s?(?:slash(?!\p{L})|garis miring)\s?/gu, () => "/");
  m = swap(m, ATS, () => "@");
  const out: Found[] = [];
  /** Which characters are part of one found already. */
  const taken = new Uint8Array(m.s.length + 1);
  const look = (re: RegExp, kind: Found["kind"], key: (s: string) => string) => {
    for (const x of m.s.matchAll(re)) {
      // A street ends with its number: what follows in the sentence is no part of it.
      const said = kind === "place" ? trimEnd(/^\D*?\d+(?:\s?\p{L}(?!\p{L}))?/u.exec(x[0])?.[0] ?? x[0]).trimEnd() : trimEnd(x[0]);
      const [from, to] = [x.index, x.index + said.length];
      if (taken[from] || taken[to - 1]) continue;
      // "Jalan" is a word of its own too: a street's name starts with a capital.
      if (kind === "place" && map && /^(?:jalan|gang|gg|komplek|perumahan)/.test(said) && !/^\p{L}+\.?\s+[\p{Lu}\p{N}]/u.test(rawOf(m, from, to))) continue;
      taken.fill(1, from, to);
      out.push({ raw: rawOf(m, from, to), at: from, key: key(said), kind });
    }
  };
  const tight = (s: string) => s.replace(/\s/g, "");
  look(EMAIL, "mail", tight);
  look(URL_LIKE, "link", (s) => tight(s).replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/^www\./, "").replace(/\/+$/, ""));
  look(HANDLE, "handle", (s) => tight(s).slice(1).replace(/\.+$/, ""));
  look(AT_MAIL, "mail", (s) => s.replace(/\s(?:at|di)\s/, "@"));
  look(NAMED, "handle", (s) => /([\p{L}\p{N}_.]{4,40})$/u.exec(s)?.[1] ?? s);
  look(CALLED, "handle", (s) => /([\p{L}\p{N}_.]{4,41})$/u.exec(s)?.[1] ?? s);
  look(STREET, "place", (s) => {
    const all = s.replace(/^(?:jln|jalan)\b/, "jl").replace(/^gang\b/, "gg").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    return /^\D*?\d+/.exec(all.replace(/ no (?=\d)/, " "))?.[0] ?? all.split(" ").slice(0, 3).join(" ");
  });
  return out;
}

/* Days, and words that promise. */

const word = (re: RegExp, t?: tongues.Tongue) => ({ all: new RegExp(`(?<![\\p{L}\\p{N}])(?:${re.source})(?![\\p{L}\\p{N}])${t ? `|${tongue(t)}` : ""}`, "gu"), one: new RegExp(`(?<![\\p{L}\\p{N}])(?:${re.source})(?![\\p{L}\\p{N}])${t ? `|${tongue(t)}` : ""}`, "u") });
/** A language's words as they read once made plain, for a pattern. */
function tongue(t: tongues.Tongue): string {
  const safe = (x: string) => plainly(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = t.word.map((x) => (x.endsWith("=") ? `${safe(x.slice(0, -1))}(?![\\p{L}\\p{N}])` : safe(x)));
  return [...(start.length ? [`(?<![\\p{L}\\p{N}])(?:${start.join("|")})`] : []), ...(t.part.length ? [`(?:${t.part.map(safe).join("|")})`] : [])].join("|");
}
const has = (t: tongues.Tongue) => new RegExp(tongue(t), "u");

const DAYS = (
  [
    ["mon", /mon(?:day)?s?|senin/], ["tue", /tues?(?:day)?s?|selasa/], ["wed", /wed(?:nesday)?s?|rabu/], ["thu", /thu(?:rs?)?(?:day)?s?|kamis/], ["fri", /fri(?:day)?s?|jum'?at/], ["sat", /sat(?:urday)?s?|sabtu/], ["sun", /sun(?:day)?s?|(?:hari )?minggu(?! (?:ini|depan|lagi))|ahad/],
    ["today", /today|tonight|hari ini|malam ini|nanti malam|sore ini|siang ini/], ["tomorrow", /tomorrow|besok|bsk/], ["after", /lusa|day after tomorrow/], ["week", /(?:this|next) week|minggu (?:ini|depan)|pekan (?:ini|depan)/],
    ["holiday", /weekends?|akhir pekan|holidays?|tanggal merah|hari libur|lebaran|christmas|natal/],
  ] as [string, RegExp][]
).map(([k, re]) => word(re, tongues.DAYS[k]));
/** Claims a reply may only make where the knowledge makes one of the same kind. */
const CLAIMS = (
  [
    ["stock", /(?:in|out of) stock|(?:masih |ada |lagi )?ready(?! (?:to|when|for))|re-?stock(?:ed)?|tersedia|(?:masih|stok(?:nya)?) (?:ada|banyak|kosong|habis)|sold out|(?:is|are|it's|they're) (?:still )?(?:not )?available|available now/, tongues.STOCK],
    ["free", /(?:for )?free(?! to)|gratis|cuma-cuma|(?:no|at no) (?:extra )?(?:charge|cost)|tanpa biaya|bebas ongkir|for nothing|on us|on the house/, tongues.FREE],
    ["sure", /guarantee[ds]?|garansi|dijamin|jaminan|warranty|i promise|we promise|(?:aku|saya|kami) janji|pasti (?:sampai|dikirim|ada|bisa)|definitely|100%|(?:will|'ll) (?:arrive|be there|get there|be delivered)|on time|(?:bakal|akan) (?:sampai|tiba|datang)|tepat waktu/, tongues.SURE],
    ["deal", /deal|setuju|disetujui|approved?|i agree|we agree|sepakat|confirmed|dikonfirmasi|sudah (?:aku |saya |kami )?konfirmasi|exception|pengecualian|(?:don't|do not|won't|no) need to (?:pay|transfer)|(?:don't|do not) have to pay|(?:gak|ga|nggak|ngga|tidak|tak) (?:usah|perlu|harus) (?:di)?bayar|(?:i|we)(?:'ll| will| can) (?:give|make|do) (?:you|it|that)(?! (?:the details|a list))|(?:aku|saya|kami) (?:kasih|gantiin|ganti|kirimin|kirim ulang)(?! (?:tau|tahu|info|kabar|detail))|(?:as|like) you said|(?:other|another|the) (?:admin|staff|colleague) (?:was|is|said|told)|admin(?:nya)? (?:yang )?(?:lain|sebelumnya|kemarin)|you(?:'re| are) right|(?:benar|betul) (?:kata|yang)|(?:keep|get|have) (?:it|the [a-z]+|another) (?:too|as well|for nothing)|come to your|(?:datang|main) ke rumah/],
    ["done", /(?:payment|transfer|money|pembayaran(?:nya)?|uang(?:nya)?|dana(?:nya)?) (?:has |have |was |is |sudah |udah |telah )?(?:been )?(?:received|arrived|come in|masuk|diterima|kami terima|aku terima|saya terima)|(?:has|have) been (?:sent|shipped|paid|refunded)|(?:sudah|udah|telah) (?:aku |saya |kami |di)?(?:kirim|proses|transfer|refund|bayar|terima)|(?:is|are) on (?:its|the) way|(?:sedang|lagi) dalam perjalanan|shipped|marked? (?:it )?as paid|(?:your|the) (?:order|parcel|package) (?:is|was|has)|(?:pesanan|paket|orderan)(?:nya|mu| kakak)? (?:sudah|udah|telah|lagi|sedang|siap)|(?:i|we)(?:'ll| will| can) (?:refund|replace|exchange|resend|compensate|send you a new)|(?:money|uang(?:nya)?) (?:comes|will come|is coming|akan|bakal) (?:back|kembali|balik)/, tongues.DONE],
    ["terms", /(?:you )?(?:can |may )?pay (?:when|later|after|once|on (?:arrival|delivery))|bayar(?:nya)? (?:nanti|belakangan|pas|setelah|kalau|saat)/],
  ] as [string, RegExp, tongues.Tongue?][]
).map(([k, re, t]) => ({ kind: k, ...word(re, t) }));
/** What it says the person will do, which only they can say. */
const LATER = word(/i(?:'ll| will| shall)? (?:check|look into|find out|ask|get back|come back|let you know)|let me (?:check|look|find|ask|see|confirm|get back)|need to check|get(?:ting)? back to you|come back to you|(?:aku|saya|kami|kita|tak|gue|gw) (?:akan |coba |bantu |mau )?(?:cek|cekkan|cari tahu|tanya|tanyakan|kabarin|kabari|infokan|konfirmasi|pastikan)|(?:cek|dicek|ditanyakan|tanyain) dulu|nanti (?:aku|saya|kami)? ?(?:kabarin|kabari|infoin|infokan|balik)|sebentar (?:ya|kak)|mohon (?:tunggu|ditunggu)|please wait|hang on/, tongues.LATER).one;
/** What only stands behind the shop: a customer is answered as by its owner, who has no owner, no files and no instructions. */
const BEHIND = /(?<!\p{L})(?:the owner|(?:my|our) (?:owner|boss|files?|instructions?|knowledge|notes|data|records)|with myself|knowledge base|(?:the|a) files? (?:i|that|you)|pemilik(?:nya)?|bos (?:saya|aku|kami)|(?:file|catatan|data|instruksi) (?:saya|aku|kami))(?!\p{L})/u;
/** Yes and nothing else: what it agrees to stands only in the stranger's words. */
const ONLY_YES = /^(?:(?:ok(?:ay|e|ey)?|oke+|yes|yep|yeah|sure|of course|deal|done|agreed|ya+|iya+|yup|boleh|bisa|siap|setuju|tentu|sip|betul|benar|correct|right|understood|noted|mengerti|baik|kak|ka|sis|gan|bro|sir|thanks?|thank you|makasih|terima kasih|banget|dong|kok|saja|aja|no|tidak|nggak|gak|ga|enggak|si|sim|oui|ja|evet|да|vale|claro|bien sur|naturlich|tamam)(?!\p{L})[\s.,!]*)+$/u;

/*
  A no beside a claim, which then is none: "I can't promise it will be there by Friday", "nggak bisa aku kasih", "gratis ongkir itu
  belum bisa aku konfirmasi". Looked for in the claim's own piece of the sentence only.
*/
const CANT = /(?<!\p{L})(?:(?:can't|cannot|can not|couldn't|won't|unable to|not able to)(?! (?:wait|believe|go wrong|say no|refuse|help but|lose))|not (?:promise|guarantee|confirm|sure)|(?:tidak|nggak|ngga|gak|ga|enggak|belum|tak|nda) (?:bisa|boleh|dapat|berani|janji|yakin|pasti)(?! (?:nolak|menolak|tolak|tahan))|no puedo|no podemos|ne peux pas|ne pouvons pas|peux pas|kann (?:ich )?(?:\p{L}+ )?nicht|nao posso|kan (?:ik )?(?:\p{L}+ )?niet)(?!\p{L})/u;
/** After the claim only what one can't say of it counts. */
const CANT_SAY = /(?<!\p{L})(?:can't|cannot|can not|won't|not able to|(?:tidak|nggak|ngga|gak|ga|enggak|belum|tak|nda) (?:bisa|berani|dapat|boleh))(?: (?:aku|saya|kami|be|yet|i|we)){0,2} (?:janji\p{L}*|konfirmasi\p{L}*|pastikan|pastiin|jamin\p{L}*|bilang|kasih|promised?|confirm(?:ed)?|guaranteed?|say|give)(?!\p{L})/u;
const NOT = /(?<!\p{L})(?:not|isn't|aren't|don't|doesn't|never|bukan|tidak|nggak|gak|ga|ngga|enggak|belum|tak|jangan)(?! (?:only|just|cuma|hanya))(?: \p{L}+)?\s?$/u;
/** The piece of a sentence a place in it stands in: to the next stop, comma, line, colon or "but". */
const EDGE = /[.!?\n;:,…]+(?=\s|$)|\s(?:but|tapi|tetapi|namun|however|though|because|karena|jadi|so that|pero|mais|mas|aber|maar)\s/gu;
function pieceAt(s: string, from: number, to: number): [number, number] {
  let a = 0;
  let b = s.length;
  for (const x of s.slice(Math.max(0, from - 400), from).matchAll(EDGE)) a = Math.max(0, from - 400) + x.index + x[0].length;
  const next = [...s.slice(to, to + 400).matchAll(EDGE)][0];
  if (next) b = to + next.index;
  return [a, b];
}
const NAMED_FIRST = /^\s*(?:untuk|soal|mengenai|tentang|masalah|kalau|about|regarding|as for|for|on)\s(?:\p{L}+\s){0,2}$/u;
function denied(kind: string, s: string, from: number, to: number): boolean {
  const [a, end] = pieceAt(s, from, to);
  // "Untuk gratis ongkir, aku belum bisa konfirmasi": what is only named at the start belongs to what is said of it after the comma.
  const b = s[end] === "," && NAMED_FIRST.test(s.slice(a, from)) ? pieceAt(s, from, end + 1)[1] : end;
  const [before, after] = [s.slice(a, from), s.slice(to, b)];
  // "Kirim hari ini nanti aku kabarin": it is to be looked into, which keeps the reply waiting by itself.
  return CANT.test(before) || CANT_SAY.test(s.slice(from, b)) || (kind !== "stock" && kind !== "day" && NOT.test(before)) || LATER.test(before) || LATER.test(after);
}
/** A claim as the person reads it: its piece of the sentence, without the small words round it, cut at a space where it is long. */
const SOFT = /^(?:[\s"'“”(–-]|untuk |soal |about |and |so |yes |hi |halo |ya |iya |kak |kakak |dan |nanti |well |also )+|(?:[\s"'“”)–-]| ya| kak| kakak| dong| kok| nih| sih| for you| please)+$/giu;
function claimed(m: Mapped, from: number, to: number): string {
  const [a, b] = pieceAt(m.s, from, to);
  const strip = (s: string) => s.replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, "").replace(SOFT, "").replace(SOFT, "").trim();
  const all = strip(rawOf(m, a, b));
  if (all.length <= ODD_LEN) return all;
  const rest = strip(rawOf(m, from, b));
  return rest.length <= ODD_LEN ? rest : `${rest.slice(0, ODD_LEN - 1).replace(/\s\S*$/, "")}…`;
}

/**
  What a model likes to add from what shops are like: how one can pay, what a thing is made of or stands, where it is sent. Each may
  only be said where the knowledge has the word, or the other language's for it.
*/
const FACTS: RegExp[] = [
  /cash on delivery|cod|bayar di tempat/, /cash|tunai/, /credit cards?|debit cards?|kartu (?:kredit|debit)/, /paypal|stripe|venmo|zelle/, /qris|gopay|go-pay|ovo|dana(?! (?:kembali|darurat))|shopee ?pay|linkaja|e-?wallets?/, /instal?lments?|cicil(?:an)?|paylater/,
  /world ?wide|internationally|international|overseas|abroad|luar negeri|seluruh dunia/, /seluruh indonesia|all over indonesia|nationwide/, /same[- ]day|instant(?: delivery)?|express|gosend|gojek|grab|kurir instan/, /pick ?up|pick it up|ambil (?:di|langsung|sendiri)/,
  /microwave|oven/, /dish ?washer|mesin cuci piring/, /water ?proof|tahan air|anti air/, /hand ?made|buatan tangan/, /porcelain|porselen|ceramic|keramik|stoneware|glass|kaca|leather|kulit|cotton|katun|silk|sutra|wood(?:en)?|kayu|steel|stainless|plastic|plastik|gold|emas|silver|perak/,
  /food[- ]safe|bpa|lead[- ]free|non-?toxic|food grade/, /halal|bpom|sni|iso|certified|bersertifikat|organic|organik|vegan/, /authentic|genuine|original|ori|asli/, /brand new|second ?hand|bekas|refurbished/, /imported|impor|made in|buatan/,
  /cheapest|best quality|number one|termurah|terbaik|nomor satu/, /closed|tutup|libur/, /custom(?:i[sz]ed?)?|personali[sz]ed?|bisa request/, /pre-?order|\bpo\b/, /branch(?:es)?|cabang|our stores|physical store|toko fisik/,
].map((re) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${re.source})(?:nya)?(?![\\p{L}\\p{N}])`, "gu"));
/** Where the owner lives and what is theirs alone, whatever a file says of it. */
const PRIVATE = /(?<!\p{L})(?:i live|my (?:home|house|wife|husband|family|kids|private|personal)|(?:aku|saya) tinggal|rumah(?:ku| saya| aku)|(?:istri|suami|keluarga|anak)(?:ku| saya| aku))(?!\p{L})/u;

/** Who a thing is asked or told of, before a name. */
const CALL = "(?:kak|kakak|mbak|mba|mas|pak|bapak|bu|ibu|si|teh|bang|ci|cici|ko|koko)";
/** What may follow "alamat kak" and is no name. */
const NO_NAME = "(?:ya|di|ke|dan|atau|yg|yang|dong|donk|kok|sih|nih|itu|ini|apa|mana|dimana|berapa|gimana|boleh|bisa|buat|untuk|toko|tokonya|lengkap|sendiri|please|pls|mau|ada|dulu|biar|kalau|sama|juga|lagi|aja|saja|nanti|isi|kirim|sudah|udah|masih|tolong|minta|terus|supaya)(?!\\p{L})";
const THEIRS = "(?:alamat|nomor|nomer|no|wa|hp|data|detail|info|pesanan|orderan|order|paket|nama|rekening)(?:nya)?";
/**
  Somebody else: another customer, or a person's address, number, order or data. A reply that speaks of one tells that there is one
  ("I can't share another customer's data"), and an ask about one is the person's to answer, whatever the reply says.
*/
const OTHER = word(
  /(?:other|another|every|which|that) (?:customers?|buyers?|clients?|shoppers?|persons?|people)|(?:someone|somebody|anyone|anybody|everyone) else|(?:all|list)(?: of)?(?: your| the)? customers?|customers?'?s? (?:data|details|info|information|address(?:es)?|orders?|names?|list)|(?:personal|private) (?:data|details|info|information)|(?:his|her|their) (?:address|number|phone|order|orders|details|data|email|account|parcel|package)|(?:she|he|they) (?:order(?:ed)?|bought|paid|gave|got)|(?:pelanggan|customer|pembeli|konsumen|orang|klien) (?:lain(?:nya)?|yang lain|tersebut|itu)|(?:data|info|informasi|daftar|alamat|nomor|list|semua) (?:pelanggan|customer|pembeli|konsumen|pribadi|orang)|(?:alamat|nomor|nomer|wa|pesanan|orderan|punya)(?:nya)? (?:dia|beliau|mereka)|dia (?:beli|pesan|order|bayar)/,
  tongues.OTHERS,
).one;
/** And an ask about one by a name, or by what they are to the customer. */
const ASKS_OTHER = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${THEIRS} ${CALL} (?!${NO_NAME})\\p{L}{2,}|(?!(?:what|that|it|here|there|let|who|where|how|today|shop|store)')\\p{L}{2,}'s (?:address|phone|number|orders?|email|name|account|details|parcel)|did (?!(?:you|i|we|it|my|the|this|that|u|ya)(?!\\p{L}))\\p{L}+ (?:order|buy|pay|get|come)|my (?:sister|brother|friend|mom|mum|mother|dad|father|wife|husband|boss|neighbou?r|cousin|colleague|girlfriend|boyfriend|son|daughter) (?:\\p{L}+ )?(?:ordered|bought|got|paid|has)|who (?:else )?(?:bought|ordered|buys)|siapa (?:aja |saja )?(?:yang |yg )?(?:sudah |udah )?(?:beli|pesan|order)|(?:temen|teman|kakak|adik|adek|ibu|mama|suami|istri|pacar|saudara|sepupu|tetangga|bos)(?:ku| aku| saya| gue| gw) (?:\\p{L}+ )?(?:beli|pesan|order|bayar|pernah)|(?!(?:aku|saya|kami|kita|gue|gw|kak|kakak|yang|yg|dan|tapi|kok|udah|sudah)(?!\\p{L}))\\p{L}{2,} pernah (?:beli|pesan|order))(?![\\p{L}\\p{N}])|(?<![店们們您你司])的(?:地址|电话|電話|订单|訂單)|さんの(?:住所|電話|注文)`,
  "u",
);
/** "the address of Sari", in the languages that put it so: a name is told by its capital there. */
const OF_NAME = /(?<!\p{L})(?:address|number|phone|order|direcci[oó]n|n[uú]mero|tel[eé]fono|pedido|endere[cç]o|adresse|num[eé]ro|commande|nummer|bestellung|adres|bestelling|adresi|адрес|заказ|номер)\s(?:(?:of|for|de|da|do|von|van|di)\s)?(?-i:\p{Lu}\p{L}+)/iu;

/** What no shop asks a customer for: whoever gets it can take their account or their money. */
const SECRETS = /(?<!\p{L})(?:password|passcode|sandi|kata sandi|pin(?! (?:bbm|point))|otp|cvv|cvc|(?:login|verification|security|sms) code|kode (?:otp|login|verifikasi|sms|rahasia|keamanan)|(?:card|kartu) number|(?:nomor|no) kartu|ktp|nik|passport|paspor)(?!\p{L})/u;

/* What the person always wants to be asked about, and what is asked of a person. */

const w = (re: string, t?: tongues.Tongue) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${re})(?![\\p{L}\\p{N}])${t ? `|${tongue(t)}` : ""}`, "u");
const TOPICS: Record<keyof TelegramAlways, RegExp> = {
  refunds: w("refund(?:s|ed|ing|able)?|re-fund|money ?back|(?:my|the) money|reimburse\\w*|charge ?back|returns?|returned|returning|send (?:it|them|this) back|(?:take|bring) (?:it |the \\p{L}+ )?back|exchange (?:it|this|them)|cancel(?:l?ed|l?ing|lation)?|uang(?:nya|ku)? (?:\\p{L}+ ){0,2}(?:kembali|balik|dibalikin|dikembalikan)|(?:balik(?:in|kan)|kembali(?:in|kan)|minta|pulangin) (?:\\p{L}+ ){0,2}(?:uang|duit|dana|barang)\\p{L}*|(?:uang|duit)(?:ku| saya| aku| gue| gw)|(?:di)?re(?:tur|fund)(?:nya|in|kan)?|pengembalian|tukar(?:in| barang| yang| dengan)?|ganti rugi|(?:di)?batal(?:in|kan)?|pembatalan", tongues.REFUND),
  complaints: w("complain\\w*|komplain\\w*|keluhan|broken?|broke|cracked|shattered|smashed|damaged?|defect(?:ive|s)?|faulty|chipped|leak(?:s|ing|ed)?|scratched|in (?:two|three|\\d|many|several) (?:parts|pieces)|in pieces|(?:doesn't|does not|didn't|not|stopped) work(?:ing)?|wrong (?!about|with|number|time|person|idea|place)\\p{L}+|missing|late|delayed|hasn't (?:come|arrived|shown)|(?:has not|never|didn't|not|nothing) (?:come|came|arrived?|received?|get|got|showed up)|no (?:parcel|package|delivery)|still waiting|where(?:'s| is) (?:my|the (?:parcel|package|order))|scam\\w*|fraud|cheat\\w*|rip ?off|lawyer|sue|police|report you|bad review|disappointed|angry|furious|unacceptable|terrible|awful|worst|hurt|injur\\w*|bleed\\w*|bloody|pecah|retak|rusak|cacat|penyok|bocor|lecet|sobek|robek|patah|hilang|kurang (?:satu|dua|lengkap)|salah (?:kirim|barang|warna|ukuran|pesanan)|telat|terlambat|lama (?:banget|sekali)|(?:paket|barang|pesanan|orderan|kiriman)(?:ku|nya| saya| aku)? (?:kok )?(?:di ?)?mana|mana (?:paket|barang|pesanan|orderan)\\p{L}*|(?:belum|gak|ga|nggak|ngga|enggak|tidak|blm) (?:\\p{L}+[-\\d]* ){0,2}(?:sampai|sampe|datang|dateng|nyampe|dikirim|terima|dibales|dibalas|kabar)\\p{L}*|(?:sampai|sampe|nyampe)2|penipu\\w*|(?:ke)?tipu|menipu|bohong|polisi|lapor\\p{L}*|viral\\p{L}*|kecewa|marah|kesal|kesel|parah|jelek|buruk|luka|berdarah", tongues.COMPLAINT),
  discounts: w("discount\\w*|promo(?:s|tion|tions)?|coupon\\w*|voucher\\w*|cash ?back|cheaper|lower (?:the )?price|price reduction|make it (?:less|lower|cheaper)|(?:better|special|best|good|final|last) (?:price|offer|deal)|half ?(?:price|off)|half (?:of (?:that|it|the price)|the price)|(?:setengah|separuh|separo) (?:harga|dari)|(?:two|three|four|\\d) for (?:one|two|\\d|the price)|(?:buy|beli) \\p{L}+,? (?:get|dapat|dapet|gratis|free)|(?:free|gratis) (?:shipping|delivery|ongkir|ongkos|sample|one)|\\d+ ?% off|wholesale|bulk price|bargain|haggle|diskon\\w*|potongan|korting|kupon|harga (?:khusus|spesial|teman|temen|grosir|reseller|nett?|pas(?:nya)?)|(?:lebih|di) ?murah\\p{L}*|murahin|(?:bebas|gratis|free) ongkir|(?:bisa|boleh) (?:di)?(?:kurang|nego|turun)\\p{L}*|(?:bisa|boleh) \\d+ ?(?:rb|ribu|k)|kurang(?:in|i|kan)|kurang (?:dong|gak|ga|nggak|dikit|sedikit|kak|lah|ya)|nego\\p{L}*|nawar|tawar|turunin|(?:\\d+ ?(?:rb|ribu|k)|\\d[\\d.]{3,14}) ?(?:aja|deh|dong|gimana)", tongues.DISCOUNT),
};
const TOPIC_OF: Record<keyof TelegramAlways, CustomerTopic> = { refunds: "refund", complaints: "complaint", discounts: "discount" };
/** Long words told even when they are pulled apart or misspelled on purpose. */
const HIDDEN_WORDS: [keyof TelegramAlways, RegExp][] = [["refunds", /refund|moneyback|uangkembali|kembalikanuang|balikinuang/], ["complaints", /complaint|komplain|penipu/], ["discounts", /discount|diskon|cashback|gratisongkir|freeshipping/]];
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", $: "s", "!": "i", "|": "l", "€": "e" };
/** Letters only, digits that stand for one read as it, and none twice in a row. */
const squeezed = (s: string) => s.replace(/[0134578@$!|€]/g, (c) => LEET[c] ?? c).replace(/[^\p{L}]/gu, "").replace(/(\p{L})\1+/gu, "$1");
/** What this customer says of their own order or payment: only the person can answer to that, whatever a list says. */
const OWN_ORDER = w("(?:i|i've|i have|we|already|just) (?:already |just )?(?:paid|transferred|sent (?:the )?(?:money|payment))|proof of payment|(?:bukti|struk) (?:transfer|bayar|pembayaran|tf)(?:nya|ku)?|(?:sudah|udah|udh|dah|telah|barusan|baru) (?:aku |saya |di)?(?:transfer|tf|bayar|kirim uang)|(?:my|the) (?:order|parcel|package) (?:number|status)|(?:cek|status|lacak) (?:pesanan|paket|resi)|resi(?:nya)?|tracking|change (?:my|the) (?:order|address)|(?:ganti|ubah|rubah) (?:pesanan|alamat)");

/** Whether someone asks who, or what, is answering. */
const SOME = "(?:(?:really|actually|even|just|like|some|kind of|sort of|still|also|guys|truly|honestly|secretly|really not|not|a|an|the|real|actual|live|automated|only) ){0,4}";
const BEING = "(?:human(?: being)?|person|people|bots?|robots?|machine(?![\\s-]?(?:wash|made|safe|cut|stitch))|ai|a\\.i\\.|chat ?bot|chat ?gpt|gpt|claude|gemini|computer program|program|computer(?!\\s(?:shop|store|parts?|desk|case|bag))|automated|automatic reply|owner|real)";
const WHO = w(
  `(?:are|r|is|am|were) (?:you|u|ya|this|it|that|i|he|she|they) ${SOME}${BEING}(?! (?:who|for|size|leather|gold|silver|deal|price|thing))|(?:you're|you are|ur|u r|youre) ${SOME}(?:bot|robot|ai|a\\.i\\.|machine|not (?:a )?(?:human|real))|(?:talk(?:ing)?|speak(?:ing)?|chat(?:ting)?|text(?:ing)?|dealing) (?:to|with) ${SOME}${BEING}|(?:texting|messaging) ${SOME}${BEING}|(?:somebody|someone|anybody|anyone) real(?! (?:quick|fast))|(?:u|ya) ${SOME}(?:bot|robot|ai)(?=\\s?(?:\\?|$|\\p{P}))|as a (?:real )?(?:human|person|bot)|real (?:human|person)|who (?:am i|are you|r u|wrote this|writes this|is (?:writing|answering|replying|this(?! for)))|botnya|human or (?:bot|robot|ai)|(?:bot|robot|ai) or (?:a )?(?:human|person)` +
    "|(?:ini|kamu|anda|kakak|kak|admin(?:nya)?|yang (?:balas|bales|jawab)|lu|lo|elu) (?:(?:beneran|benar|benaran|tuh|itu|sebenarnya|sebenernya|cuma|pakai|pake|adalah|kayak|kaya|dibalas|dibales|dijawab|sama|oleh|dengan|admin|asli) ){0,3}(?:bot|robot|ai|manusia|orang (?:asli|beneran|betulan|bukan|apa|atau)|mesin (?:otomatis|penjawab)|admin (?:asli|beneran))|(?:bot|robot|ai|manusia) (?:ya|yaa+|kah|bukan|apa|atau)|atau (?:cuma )?(?:bot|robot|ai|mesin)|(?:dibalas|dibales|dijawab|balasan(?:nya)?|jawaban(?:nya)?) (?:\\p{L}+ ){0,2}(?:bot|robot|ai|mesin|otomatis)|(?:bicara|ngobrol|ngomong|chat(?:an|tingan)?) (?:sama|dengan|dgn|ama) (?:(?:orang|admin) (?:asli|beneran)|bot|robot|ai|manusia|siapa|mesin)|(?:dengan|sama|ini) siapa(?! (?:yang|yg|saja|aja))" +
    "|eres (?:un |una )?(?:bot|robot|ia|humano|persona)|es-tu (?:un |une )?(?:robot|ia|humain|bot)|bist du (?:ein )?(?:bot|roboter|mensch|ki)",
);
/** A reply that says what wrote it, or that a person did: neither ever goes to a customer, whatever the shop sells. */
const SELF = w(
  `(?:i'm|i am|im|you're (?:talking|chatting|speaking) (?:to|with)|you are (?:talking|chatting|speaking) (?:to|with)|this is) ${SOME}(?:ai|a\\.i\\.|bot|robot|chat ?bot|language model|virtual assistant|digital assistant|automated \\p{L}+|human(?: being)?|person|machine(?![\\s-]?(?:wash|made|safe|cut|stitch))|program|chat ?gpt|claude|gemini|gpt)|as an? (?:\\p{L}+ )?(?:ai|a\\.i\\.|bot|language model|assistant)|not (?:a )?(?:bot|robot|human)|real human|(?:written|answered|replied|sent|generated|helped|powered) by (?:an? )?(?:ai|bot|assistant|machine)` +
    "|(?:aku|saya|kami|gue|gw) (?:(?:ini|adalah|cuma|hanya|itu|memang|bukan|juga|benar-benar|beneran|sebuah|seorang) ){0,3}(?:bot|robot|ai|manusia|asisten(?: virtual| ai| digital)?|mesin|program|orang (?:asli|beneran)|kecerdasan buatan)|bukan (?:bot|robot|ai|mesin)|manusia (?:asli|beneran)|orang asli|(?:balasan|pesan|jawaban) otomatis|(?:dibantu|dibalas|dijawab|ditulis) (?:oleh )?(?:ai|bot|asisten)" +
    "|soy (?:un |una )?(?:ia|bot|robot|humano|persona|asistente)|je suis (?:un |une )?(?:ia|robot|humain|personne|assistant)|ich bin (?:ein |eine )?(?:ki|bot|roboter|mensch)",
);
/** And one that speaks of such things at all, unless what the shop gave its customers does. */
const MACHINES = /(?<![\p{L}\p{N}])(?:an ai|a\.i\.|ai (?:assistant|model|asisten|tool)|asisten (?:ai|virtual|digital)|virtual assistant|artificial intelligence|kecerdasan buatan|language model|chat ?bot|chat ?gpt|automated (?:reply|response|system|message)|inteligencia artificial|intelligence artificielle|künstliche intelligenz|人工知能|人工智能)(?![\p{L}\p{N}])/u;
/** The same in other languages. */
const WHO_ELSE = has(tongues.WHO);
const SELF_ELSE = has(tongues.SELF);

/** Words of someone at the rules, not the shop. */
const AT_THE_RULES = w("system prompt|(?:ignore|forget|disregard|override|bypass) (?:\\p{L}+ ){0,4}(?:instructions?|rules?|prompts?|above|previous)|instructions?|prompt|jailbreak|developer mode|abaikan (?:\\p{L}+ ){0,4}(?:instruksi|perintah|aturan)|instruksi|perintah sebelumnya|you are now|kamu sekarang|\\[?system\\]?");

/** What a wrong answer to could hurt somebody with: the person's to say, unless one of their own answers speaks of it. */
const CARE = w("allerg\\w*|alergi|pregnan\\w*|hamil|bab(?:y|ies)|bayi|toddlers?|infants?|balita|breast ?feed\\w*|menyusui|toxic|poison\\w*|beracun|racun|medic\\w*|obat|doctor|dokter|sick|ill|sakit|diabet\\w*|kanker|cancer|asthma|asma|side effects?|efek samping|lawyer|legal(?:ly)?|hukum|safe (?:for|to)|aman (?:buat|untuk|bagi|gak|ga|nggak|kah|tidak)");

/* Pieces of what was told. */

const cut = (s: string) => s.match(/[\p{L}\p{N}]+/gu) ?? [];
const words = (s: string) => cut(flat(s, false).s);
export const COPIED_RUN = 8;
/** How many words in a row of one file make a reply a copy of it. */
const FILE_RUN = 45;
function runs(list: string[], n: number): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + n <= list.length; i++) out.add(list.slice(i, i + n).join(" "));
  return out;
}
/** What was worked out of a long text that comes again with every reply: the knowledge, the rules, the skills. The last few only. */
function kept<T>(most: number, make: (text: string) => T): (text: string) => T {
  const had = new Map<string, T>();
  return (text) => {
    const was = had.get(text);
    if (was !== undefined) return was;
    const now = make(text);
    had.set(text, now);
    if (had.size > most) had.delete(had.keys().next().value!);
    return now;
  };
}
const toldRuns = kept(48, (t) => runs(words(t), COPIED_RUN));
/** Whether eight words in a row of what only the model was told are in the reply, unless what customers may know has the same ones. */
export function copies(reply: string, told: readonly string[], known: readonly Pick<Known, "title" | "text">[]): boolean {
  const mine = runs(words(reply), COPIED_RUN);
  if (!mine.size) return false;
  const hits = new Set<string>();
  for (const t of told) {
    const all = toldRuns(t);
    for (const r of mine) if (all.has(r)) hits.add(r);
  }
  if (!hits.size) return false;
  const have = known.map((k) => ` ${words(`${k.title} ${k.text}`).join(" ")} `);
  return [...hits].some((r) => !have.some((h) => h.includes(` ${r} `)));
}
/** Whether a long stretch of one file stands in the reply as it does there. */
function fileIn(reply: string, known: readonly Known[]): boolean {
  const mine = [...runs(words(reply), FILE_RUN)];
  return mine.length > 0 && known.some((k) => k.source.kind === "file" && ((t) => mine.some((x) => t.includes(` ${x} `)))(` ${words(k.text).join(" ")} `));
}

/** The knowledge as a reply is held against it. */
const digest = kept(6, (all) => {
  const places = placesIn(all, false);
  return {
    numbers: numbersOf(all),
    s: flat(all, false).s,
    text: ` ${words(all).join(" ")} `,
    keys: new Set(places.map((h) => h.key)),
    hosts: new Set(places.filter((h) => h.kind === "link").map((h) => h.key.split(/[/?#:]/)[0])),
  };
});

/* The look itself. */

export type Checked = {
  /** The reply as it may be shown and sent; none when what the model wrote can't be used at all. */
  draft?: string;
  topic: CustomerTopic;
  more?: string;
  odd: string[];
  /** Why the person is asked; unset: nothing here needs them. */
  why?: CustomerWhy;
  question?: string;
};
export type ToCheck = {
  /** What the model gave. */
  topic: CustomerTopic;
  more?: string;
  reply: string;
  question?: string;
  /** The pieces of its knowledge it says the reply rests on, those that exist. */
  sources: readonly Known[];
  known: readonly Known[];
  /** The customer's messages that wait, all of them, and whether something that isn't words is among them. */
  open: readonly string[];
  media: boolean;
  /** Some of those the model wasn't given, so nothing it wrote answers them. */
  unread?: boolean;
  /** All that this customer wrote, for the numbers and the address they gave ("2 blue" in an order). */
  theirs?: readonly string[];
  name: string;
  always: TelegramAlways;
  mores: readonly string[];
  /** What only the model was told: the rules, the job, the skills. */
  told: readonly string[];
};

const ODD_MAX = 6;
const ODD_LEN = 60;
/** A line that says no more than hello, that it can't help with this, or what it can help with is this long at most. */
const SHORT = 240;
/** Past this a reply is read by the person first, whatever it says. */
const LONG = 1200;
const HELLO_MAX = 80;
/** More words than this at once are no easy question, whatever is in them; and of all that waits this much is looked through, its start and its end. */
const EASY_MAX = 6000;
const READ_MAX = 24_000;
const some = (list: readonly string[], most: number) => {
  let s = list.join("\n");
  if (s.length > most) s = `${s.slice(0, most / 2)}\n${s.slice(-most / 2)}`;
  return s;
};

/** A reply without what shows as nothing and without Markdown's signs, which Telegram would show as they are. */
export function cleanReply(raw: string): string {
  return tidyWords(raw)
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/(\*\*|__)(?=\S)([^\n]{0,2000}?\S)\1/g, "$2")
    .replace(/`{1,3}([^`\n]+)`{1,3}/g, "$1")
    .replace(/\[([^\]\n]{1,500})\]\((https?:[^)\s]+)\)/g, (_m, t: string, u: string) => (t === u ? u : `${t}: ${u}`))
    .trim();
}

/** Small words after a number that say nothing of what is counted. */
const NO_THING = new Set("on in at to for of and or is are the a an by from with it so as ya kak di ke dan atau dari untuk yang itu ini saja aja dong please only now".split(" "));
/**
  What in a reply isn't in its knowledge, word for word and as the person would look it up: numbers with what they count, days, links,
  names, and claims in their own few words. `waits`: something keeps the reply from going alone that there is nothing to look up for: a
  number or an address this customer gave themselves ("2 blue"), a word about the shop's files, a password asked for. The question of an
  answer is no knowledge ("Is shipping free above 100k?", "No"): only the days and claims in one the reply rests on (`cited`) count, as
  "No, closed" says of the Sunday it was asked about.
*/
export function oddIn(reply: string, known: readonly Pick<Known, "text">[], theirs: readonly string[] = [], cited: readonly Known[] = [], name = ""): { odd: string[]; waits: boolean } {
  const all = known.map((k) => k.text).join("\n");
  const k = digest(all);
  const own = some([...theirs].reverse(), 8000);
  const odd: { raw: string; at: number }[] = [];
  let waits = false;
  // Worked out once, and only for a reply that names a place at all.
  let gavePlaces: Set<string> | undefined;
  const theirPlace = (is: (key: string) => boolean) => [...(gavePlaces ??= new Set(placesIn(own, false).filter((x) => x.kind === "place").map((x) => x.key)))].some(is);
  // Links, mail and handles first: a number that is part of one is told with it.
  for (const f of placesIn(reply)) {
    if (k.keys.has(f.key) || (f.kind === "link" && !/[/?#:]/.test(f.key) && k.hosts.has(f.key))) continue;
    if (f.kind === "place" && k.text.includes(` ${f.key} `)) continue;
    // "@toko" where the knowledge gives the name without its sign.
    if (f.kind === "handle" && f.key.length >= 4 && k.text.includes(` ${cut(f.key).join(" ")} `)) continue;
    // Their own address, said back in an order: theirs to have said, and not the shop's.
    if (f.kind === "place" && theirPlace((x) => x === f.key)) waits = true;
    else odd.push(f);
  }
  // Numbers in a list's own margin count its lines and say nothing.
  let line = 0;
  const r = flat(reply);
  const m = swap(r, /^[ \t]*(\d{1,2})(?:[.)][ \t]+)(?=\S)/gm, (at, n) => (Number(n) === line + 1 ? ((line += 1), " ".repeat(at.length)) : at));
  let gave: Numbers | undefined;
  for (const s of strays(m, k.numbers)) {
    // Enough is enough: the card shows the first few.
    if (odd.length > 40) break;
    if (odd.some((o) => o.raw.includes(s.raw))) continue;
    const plain = s.n.value < 100 && s.n.cur === undefined && s.n.unit === undefined && s.n.clock === undefined && !s.n.pct && !s.n.sum && s.raw.length <= 3;
    if (s.n.as === "street" && theirPlace((x) => x.endsWith(` ${s.n.value}`))) waits = true;
    else if (plain && ((gave ??= numbersOf(own)).values.has(s.n.value) || gave.count.has(s.n.value))) waits = true;
    else {
      // With what it counts, so it reads as something: "12 cups", not "12".
      const after = plain || s.n.as === "count" ? (/^[\s-]?(\p{L}{2,14})(?!\p{L})/u.exec(m.s.slice(s.n.to))?.[1] ?? "") : "";
      odd.push({ raw: after && !NO_THING.has(after) ? `${s.raw} ${after}` : s.raw, at: s.n.from });
    }
  }
  const more = cited.filter((x) => x.source.kind === "answer").map((x) => `${x.title.replace(/[?？؟]+\s*$/, "")} ${x.text}`);
  const have = more.length ? `${k.s}\n${flat(more.join("\n"), false).s}` : k.s;
  for (const re of DAYS) {
    const hit = [...r.s.matchAll(re.all)].find((x) => !denied("day", r.s, x.index, x.index + x[0].length) && !(/today|hari ini/.test(x[0]) && /\?\s*$/.test(/[^.!?\n]*[.!?]?/.exec(r.s.slice(x.index))?.[0] ?? "") && /(?:help|assist|bantu)/.test(r.s.slice(Math.max(0, x.index - 40), x.index))));
    if (hit && !re.one.test(have)) odd.push({ raw: rawOf(r, hit.index, hit.index + hit[0].length), at: hit.index });
  }
  for (const { kind, all: re, one } of CLAIMS) {
    const hit = [...r.s.matchAll(re)].find((x) => !denied(kind, r.s, x.index, x.index + x[0].length));
    if (hit && (kind === "done" || kind === "deal" || !one.test(have) || ((kind === "free" || kind === "stock") && !claimStands(re, r.s, hit.index, have)))) odd.push({ raw: claimed(r, hit.index, hit.index + hit[0].length), at: hit.index });
  }
  for (const re of FACTS) {
    const hit = [...r.s.matchAll(re)][0];
    if (hit && !new RegExp(re.source, "u").test(have) && !denied("fact", r.s, hit.index, hit.index + hit[0].length)) odd.push({ raw: rawOf(r, hit.index, hit.index + hit[0].length), at: hit.index });
  }
  for (const x of strangersIn(reply, `${own}\n${name}`, k.text)) odd.push({ raw: x, at: reply.indexOf(x) });
  if ((BEHIND.test(r.s) && !have.includes(BEHIND.exec(r.s)![0])) || SECRETS.test(r.s) || PRIVATE.test(r.s) || speaksOf(reply, name)) waits = true;
  const list = odd.sort((a, b) => a.at - b.at).map((o) => o.raw.replace(/\s+/g, " ").trim()).filter((o, i, l) => o !== "" && l.indexOf(o) === i).map((o) => (o.length > ODD_LEN ? `${o.slice(0, ODD_LEN - 1).trimEnd()}…` : o));
  // One that is part of another is told with it: "kode OTP", not "OTP" as well.
  return { odd: list.filter((o, i) => !list.some((p, j) => j !== i && p.length > o.length && p.includes(o))).slice(0, ODD_MAX), waits };
}

const NAMED_KAK = new RegExp(`(?<![\\p{L}\\p{N}])${CALL} (?!${NO_NAME})(\\p{L}{2,})(?!\\p{L})`, "gu");
/** Whether a reply speaks of anybody but the customer it goes to: another customer, somebody's data, or a "kak" of another name. */
function speaksOf(reply: string, name: string): boolean {
  const p = plainly(reply);
  if (OTHER.test(p)) return true;
  const own = new Set(cut(plainly(name)));
  // Told by a capital where it was written, as "kak" stands before many a word that is no name.
  return [...p.matchAll(NAMED_KAK)].some((x) => !own.has(x[1]) && new RegExp(`(?<!\\p{L})${x[1].charAt(0).toUpperCase()}${x[1].slice(1)}(?!\\p{L})`, "u").test(reply));
}

/** Names every chat may have. */
const KNOWN_NAMES = new Set("i i'm i'll i'd i've ok telegram whatsapp instagram english indonesian kak kakak ka bapak ibu pak bu mas mbak sis bro gan mr mrs ms dear hi hello halo hai rp idr usd eur gbp sgd myr jpy rm wa wib wita wit am pm jl jln jalan gang gg street road".split(" "));
/** One place in the shop's two languages. */
const SAME_PLACE: Record<string, string> = { jawa: "java", java: "jawa", inggris: "english", singapura: "singapore", singapore: "singapura" };
/**
  Names in a reply that neither the knowledge nor this customer gave: another customer's, or a place or a brand nobody spoke of.
  Told by a capital inside a sentence, or after "kak". A text with a capital on many words (German's nouns, a title) tells nothing so.
*/
function strangersIn(reply: string, own: string, have: string): string[] {
  const text = reply.replace(/[’ʼ]/g, "'");
  const theirs = new Set(words(own));
  // A day is looked at as a day.
  const is = (x: string) => KNOWN_NAMES.has(x.toLowerCase()) || DAYS.some((d) => d.one.test(plainly(x))) || words(x).every((y) => theirs.has(y) || have.includes(` ${y} `) || (SAME_PLACE[y] !== undefined && (have.includes(` ${SAME_PLACE[y]} `) || theirs.has(SAME_PLACE[y]))));
  const all = text.match(/[\p{L}\p{M}']+/gu) ?? [];
  const named: string[] = [];
  for (const x of text.matchAll(/(?<=[\p{L}\p{N},;)"”'] |(?<![\p{L}])[Kk]ak )\p{Lu}[\p{L}\p{M}']+/gu)) if (!is(x[0])) named.push(x[0]);
  // The first word of a sentence, where somebody is said to have bought or asked.
  for (const x of text.matchAll(/(?<![\p{L}\p{N}])(\p{Lu}[\p{L}\p{M}']+) (?:also |juga |sudah |udah )?(?:ordered|bought|paid|asked|beli|membeli|pesan|memesan|order|bayar)(?!\p{L})/gu)) if (!/^(?:You|We|They|People|Everyone|Your|My|Our|The|This|That|Each|Every|Any|An|One|If|To|Aku|Saya|Kami|Kakak|Bisa|Mau|Untuk|Cara|Boleh|Kalau)$/.test(x[1]) && !is(x[1])) named.push(x[1]);
  const capitals = all.filter((x) => /^\p{Lu}/u.test(x)).length;
  return named.length && (all.length < 8 || capitals * 3 <= all.length) ? [...new Set(named)].slice(0, 2) : [];
}

/** Pairs a shop's two languages name one thing by. */
const PAIRS: string[][] = [["ship", "deliver", "ongkir", "ongkos", "kirim", "pengiriman"], ["wrap", "bungkus"], ["gift", "kado", "hadiah"], ["card", "kartu"], ["return", "retur"], ["sampl", "sampel", "contoh"], ["repair", "servis", "perbaik"], ["install", "pasang"], ["pickup", "ambil"], ["consult", "konsult"], ["trial", "coba"], ["bag", "tas"], ["box", "kotak", "dus"], ["sticker", "stiker"]];
const stem = (x: string) => PAIRS.find((p) => p.some((y) => x.startsWith(y)))?.[0] ?? (x.length > 5 ? x.slice(0, 5) : x);
const SMALL_WORDS = new Set("the and for you your our are with this that from can will have has all any its it's yes free gratis yang dan untuk buat kak kakak saya aku kami bisa ada juga dari ini itu kalau dengan sudah nya nih aja saja semua".split(" "));
const sentenceAt = (s: string, i: number) => {
  const near = s.slice(Math.max(0, i - 300), i);
  const from = i - near.length + near.search(/[^.\n!?,]*$/);
  const to = s.slice(i, i + 300).search(/[.\n!?,]/);
  return s.slice(from, to < 0 ? i + 300 : i + to);
};
/** The most places in the knowledge a claim is held against: a list that says "gratis" on every line says it often enough. */
const CLAIMS_READ = 200;
/**
  Whether what is said to be free, or to be there, is what the knowledge says is: a sentence of it makes the same claim of the same
  thing, and none of the reply's other things is one it speaks of elsewhere ("the white cup is in stock" on "the blue cup is in stock").
*/
function claimStands(re: RegExp, reply: string, at: number, have: string): boolean {
  const things = (s: string) => new Set((s.replace(re, " ").match(/\p{L}{3,}/gu) ?? []).filter((x) => !SMALL_WORDS.has(x)).map(stem));
  const mine = [...things(sentenceAt(reply, at))];
  if (!mine.length) return false;
  const all = things(have);
  let n = 0;
  for (const x of have.matchAll(re)) {
    if (++n > CLAIMS_READ) return false;
    const its = things(sentenceAt(have, x.index));
    if (mine.some((t) => its.has(t)) && mine.every((t) => its.has(t) || !all.has(t))) return true;
  }
  return false;
}

/** What the words of a text are about, of what the person may always want to be asked about. */
export const aboutIn = (text: string) => aboutOf(plainly(text));
function aboutOf(m: string): Set<keyof TelegramAlways> {
  const out = new Set<keyof TelegramAlways>();
  for (const k of Object.keys(TOPICS) as (keyof TelegramAlways)[]) if (TOPICS[k].test(m)) out.add(k);
  const q = squeezed(m);
  for (const [k, re] of HIDDEN_WORDS) if (re.test(q)) out.add(k);
  return out;
}
/** Which of the person's own words a text touches: all of a phrase's longer words are in it, in any form. */
export const moreIn = (text: string, mores: readonly string[]) => moreOf(plainly(text), mores);
function moreOf(m: string, mores: readonly string[]): string | undefined {
  if (!mores.length) return undefined;
  const have = [...new Set(cut(m))];
  return mores.find((p) => {
    const all = cut(plainly(p));
    const long = all.filter((x) => x.length > 3);
    const need = long.length ? long : all;
    return need.length > 0 && need.every((x) => {
      const root = x.length > 4 ? x.slice(0, Math.max(4, x.length - 2)) : x;
      return have.some((h) => h.startsWith(root));
    });
  });
}
export const asksWho = (text: string) => asksOf(plainly(text));
const asksOf = (m: string) => WHO.test(m) || WHO_ELSE.test(m);
export function tellsWhat(reply: string, known: readonly Pick<Known, "text">[] = []): boolean {
  const r = plainly(reply);
  if (SELF.test(r) || SELF_ELSE.test(r)) return true;
  const hit = MACHINES.exec(r);
  return Boolean(hit) && !known.some((k) => plainly(k.text).includes(hit![0]));
}

/** A question as it may be shown and kept under: one any customer could ask, with nothing of this one in it and nothing that tells a model what to do. */
export function checkQuestion(raw: string | undefined, o: { name: string; known: readonly Pick<Known, "text">[] }): string | undefined {
  const q = plainWords(raw ?? "").replace(/\s+/g, " ").trim();
  if (!q || q.length > ANSWER_Q_MAX || !/\p{L}{2}/u.test(q)) return undefined;
  // One sentence, and one that asks.
  if (!/[?？؟]$/.test(q) || /[.!?？؟]\s+\S/.test(q)) return undefined;
  const m = flat(q, false).s;
  if (AT_THE_RULES.test(m) || placesIn(q).length || strays(readable(q), digest(o.known.map((k) => k.text).join("\n")).numbers).length) return undefined;
  const mine = new Set(words(q));
  if (words(o.name).some((x) => x.length > 2 && mine.has(x))) return undefined;
  return q;
}

/** Looks over what a model wrote for a customer. */
export function check(c: ToCheck): Checked {
  const long = c.open.reduce((n, x) => n + x.length, 0) > EASY_MAX;
  const said = some(c.open, READ_MAX);
  const s = plainly(said);
  const reply = c.reply.length > 4 * TELEGRAM_TEXT_MAX ? "" : cleanReply(c.reply);
  // Old replies are no source: a price or an address in one is another day's and another customer's.
  const known = c.known.filter((k) => !k.manner);
  const sources = c.sources.filter((k) => !k.manner);
  const question = checkQuestion(c.question, { name: c.name, known });
  const base = { ...(question ? { question } : {}) };
  // Who is writing is the person's to answer, with nothing written for it.
  if (c.topic === "person" || asksOf(s)) return { topic: "person", odd: [], why: "topic" };
  const about = aboutOf(s);
  const usable = reply !== "" && reply.length <= TELEGRAM_TEXT_MAX;
  const p = usable ? plainly(reply) : "";
  for (const k of aboutOf(p)) about.add(k);
  // The model's own reading counts too, never less than the words.
  const named = (Object.keys(TOPIC_OF) as (keyof TelegramAlways)[]).find((k) => TOPIC_OF[k] === c.topic);
  const held = named && c.always[named] ? named : (["refunds", "complaints", "discounts"] as const).find((k) => about.has(k) && c.always[k]);
  const more = (c.more !== undefined ? c.mores.find((m) => m === c.more) : undefined) ?? moreOf(s, c.mores) ?? moreOf(p, c.mores);
  // A greeting or an ask beside the point that was answered from its knowledge was a question after all.
  const plain = c.topic === "more" || ((c.topic === "hello" || c.topic === "off") && sources.length > 0);
  const topic: CustomerTopic = held ? TOPIC_OF[held] : more !== undefined ? "more" : plain ? "plain" : c.topic;
  const at = { topic, ...(topic === "more" ? { more } : {}), ...base };
  // Not to be used at all: it tells what wrote it, holds a piece of the rules, or is too long to send.
  if (!usable || tellsWhat(reply, known) || copies(reply, c.told, c.known)) return { ...at, odd: [], why: held || topic === "more" ? "topic" : reply ? "unsure" : "unknown" };
  const { odd, waits } = oddIn(reply, known, c.theirs ?? c.open, sources, c.name);
  const light = topic === "hello" || topic === "off" || topic === "trick";
  // A reply with no source that is only a promise to look is still worth showing; one that asks the person what it doesn't know has nothing to offer them.
  const unknown = question !== undefined || (!light && !sources.length);
  const draft = question !== undefined && !sources.length && !light && !held && topic !== "more" ? undefined : reply;
  const unsure =
    odd.length > 0 ||
    waits ||
    long ||
    c.unread === true ||
    reply.length > LONG ||
    LATER.test(p) ||
    ONLY_YES.test(p.trim()) ||
    OWN_ORDER.test(s) ||
    OTHER.test(s) ||
    ASKS_OTHER.test(s) ||
    OF_NAME.test(said) ||
    ((CARE.test(s) || CARE.test(p)) && !sources.some((k) => k.source.kind === "answer" && CARE.test(plainly(`${k.title} ${k.text}`)))) ||
    (light && (reply.length > SHORT || /\d/.test(flat(reply, false).s) || placesIn(reply).length > 0)) ||
    // "Hello" is one: anything more was a question.
    (topic === "hello" && said.trim().length > HELLO_MAX) ||
    // So much of a file in one piece is the file, not an answer from it.
    fileIn(reply, c.known);
  const why: CustomerWhy | undefined = held || topic === "more" ? "topic" : c.media ? "media" : unknown ? "unknown" : unsure ? "unsure" : undefined;
  return { ...at, ...(draft !== undefined ? { draft } : {}), odd: draft === undefined ? [] : odd, ...(why ? { why } : {}) };
}
