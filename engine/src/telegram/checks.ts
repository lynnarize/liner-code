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
import { type Mapped, type Numbers, numbersIn, numbersOf, rawOf, readable, strays, swap } from "./numbers.ts";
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

/**
  The long lists below are made as the first reply is looked at, then kept: reading some hundreds of patterns takes longer than the
  rest of the engine's start, and most people have no bot with customers.
*/
const once = <T>(make: () => T) => ((made?: T) => () => (made ??= make()))();

/* Days, and words that promise. */

const word = (re: RegExp, t?: tongues.Tongue) => ({ all: new RegExp(`(?<![\\p{L}\\p{N}])(?:${re.source})(?![\\p{L}\\p{N}])${t ? `|${tongue(t)}` : ""}`, "gu"), one: new RegExp(`(?<![\\p{L}\\p{N}])(?:${re.source})(?![\\p{L}\\p{N}])${t ? `|${tongue(t)}` : ""}`, "u") });
/** A language's words as they read once made plain, for a pattern. */
function tongue(t: tongues.Tongue): string {
  const safe = (x: string) => plainly(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = t.word.map((x) => (x.endsWith("=") ? `${safe(x.slice(0, -1))}(?![\\p{L}\\p{N}])` : safe(x)));
  return [...(start.length ? [`(?<![\\p{L}\\p{N}])(?:${start.join("|")})`] : []), ...(t.part.length ? [`(?:${t.part.map(safe).join("|")})`] : [])].join("|");
}
const has = (t: tongues.Tongue) => new RegExp(tongue(t), "u");
/** One pattern of several, for the ones that would be too long to read as one. */
const or = (...parts: (RegExp | string)[]) => new RegExp(parts.map((x) => (typeof x === "string" ? x : x.source)).join("|"));
/* The small words Indonesian claims and asks are built with, in the forms people type. */
const NO = "(?:ga|gak|gk|nggak|ngga|ngak|enggak|engga|kagak|ndak|tidak|tdk|tak)";
/** Javanese and Sundanese ones as well, which come in between: "wes mlebu", "geus ditransfer". */
const DID = "(?:sudah|udah|udh|sdh|dah|uda|udeh|telah|barusan|wis|wes|uwis|sampun|geus|parantos)";
const WE = "(?:aku|saya|kami|kita|gue|gw|gua|sy)";
const SHIP = "(?:ongkir|ongkos(?: kirim)?|biaya (?:kirim|pengiriman|antar))";
const PAID = "(?:pembayaran|transfer|transferan|tf|tfan|trf|uang|duit|dana|dp)(?:nya)?";

const DAYS = once(() => (
  [
    ["mon", /mon(?:day)?s?|sen[ie]n/], ["tue", /tues?(?:day)?s?|selasa/], ["wed", /wed(?:nesday)?s?|rabu|rebo/], ["thu", /thu(?:rs?)?(?:day)?s?|k[ae]mis/], ["fri", /fri(?:day)?s?|jum'?at|jmt/], ["sat", /sat(?:urday)?s?|sabtu|sbtu/], ["sun", /sun(?:day)?s?|(?:hari )?(?<!(?:\d|satu|dua|tiga|empat|lima|enam|per|tiap|setiap|beberapa)[\s-]?)minggu(?!(?: (?:ini|depan|lagi|lalu|kemarin)|an)(?!\p{L}))|ahad/u],
    ["today", or(/today|tonight|right (?:now|away)|straight away|(?:open|closed) now|still open|h(?:a)?ri ini|(?:pagi|siang|sore|malam|malem) ini|(?:nanti|ntar) (?:pagi|siang|sore|malam|malem)|tadi (?:pagi|siang|sore|malam|malem)|sekarang juga|(?:di)?kirim(?:in)? (?:sekarang|skrg|skrng|saiki|sakniki|ayeuna)/, `(?:masih|lagi|sedang|sekarang|skrg|${DID}) (?:buka|tutup)`)], ["tomorrow", /tomorrow|besok(?:nya)?|bsk|besuk|isuk/], ["after", /lusa|day after tomorrow/], ["week", /(?:this|next) (?:week|month)|(?:minggu|pekan|bulan) (?:ini|depan)/], ["early", /awal bulan/], ["middle", /pertengahan bulan/], ["late", /akhir bulan/],
    ["holiday", /weekends?|akhir pekan|holidays?|tanggal merah|(?:hari )?libur nasional|hari libur|cuti bersama|lebaran|puasa|ramadh?an|idul ?(?:fitri|adha)|imlek|christmas|natal|tahun baru|new year/],
    // Said of all days at once, or of the whole clock: "Kirim setiap hari Senin" is said of one.
    ["every", /every ?day|daily|(?:se)?tiap hari(?! (?:sen[ie]n|selasa|rabu|k[ae]mis|jum'?at|sabtu|minggu|ahad|kerja|raya)(?!\p{L}))|(?:senin|mon(?:day)?)\s?(?:-|–|s\/d|sampai|sampe|hingga|to|through)\s?(?:hari )?(?:minggu|sun(?:day)?)/u], ["clock", /24\/7|24 ?(?:jam|hours?)(?= (?:non ?-?stop|sehari|setiap|tiap|a day))|(?<=(?:buka|open|layanan|online|respon|siap)(?: \p{L}+)? )24 ?(?:jam|hours?)|non ?-?stop|round the clock/u],
  ] as [string, RegExp][]
).map(([k, re]) => ({ kind: k, ...word(re, tongues.DAYS[k]) })));
const DAY_OF = once(() => new Map(DAYS().map((d) => [d.kind, d])));
/** Claims a reply may only make where the knowledge makes one of the same kind. */
const CLAIMS = once(() => (
  [
    ["stock", or(/(?:in|out of) stock|(?:masih |ada |lagi )?ready(?! (?:to|when|for))|re-?stoc?k(?:ed)?|tersedia|(?:masih|stoc?k(?:nya)?) (?:ada|banyak|kosong|habis|abis|aman|melimpah|terbatas|tinggal|sisa)|sold out|(?:is|are|it's|they're) (?:still )?(?:not )?available|available now/, `(?:(?:lagi|sedang|barang(?:nya)?|${DID}) )?(?:kosong|habis|abis)(?= (?:kak|kakak|min|ya|yah|semua|dulu|sementara|stok(?:nya)?|nih)(?!\\p{L})|\\s*(?:[.,!;)\\n]|$))`), tongues.STOCK],
    [
      "free",
      or(
        /(?:for )?free(?! to)|gratis(?:an)?|cuma-cuma|(?:no|at no) (?:extra )?(?:charge|cost)|tanpa biaya|bebas ongkir|for nothing|on us|on the house|(?:shipping|delivery|postage)(?:'s)? (?:is )?(?:covered|included|on (?:you|me|the (?:shop|seller|store)))|(?:i|we)(?:'ll| will| can)? (?:cover|pay for|pay|take care of)(?= (?:the |your )?(?:shipping|delivery|postage))|no(?= (?:shipping|delivery) (?:fee|cost|charge))/,
        // "Ditanggung toko", "ongkirnya nol", "ga kena ongkir": who pays is said by the word, so the customer's own part ("ditanggung pembeli") is none.
        /(?<!(?:pembeli|customer|cust|pelanggan|penerima|kakak|sendiri)(?: yang| yg)? )(?:(?:di)?tanggung(?:in)?|nanggung(?:in)?|menanggung)(?! ?(?:jawab|(?:oleh |sama |ama )?(?:pembeli|customer|cust|pelanggan|penerima|sendiri|kakak|kak sendiri|masing)))/,
        `(?:(?:${NO}|gausah|gaperlu|gakusah|gapake|gaada|gada)(?: (?:usah|perlu|bayar|kena|dikenakan|dikenai|dipungut|ada|pakai|pake|nambah|mikirin)){0,2}|tanpa)(?= (?:biaya |uang )?${SHIP})`,
        `bebas(?= ${SHIP})|(?<=${SHIP}(?:nya)? (?:biar |nanti |${DID} )?)(?:nol|0|kosong|(?:${DID} )?(?:termasuk|include|incl?)(?! (?:pajak|packing))|(?:dari|sama) (?:kami|kita|toko|aku|saya)|${WE} (?:yang |yg )?(?:bayar|cover|urus|atur)\\p{L}*)`,
        `(?:${DID} )?(?:termasuk|include|incl?|sama)(?= ${SHIP})`,
      ),
      tongues.FREE,
    ],
    ["sure", or(/guarantee[ds]?|garansi|dijamin|jamin|jaminan|warranty|i promise|we promise|pasti (?:sampai|sampe|nyampe|dikirim|ada|bisa|awet|aman|cocok|ori|puas|dibales|dibalas|kembali|balik)|definitely|100 ?%|(?:will|'ll) (?:arrive|be there|get there|be delivered)|on time|(?:bakal|akan) (?:sampai|sampe|nyampe|tiba|datang|dateng)|tepat waktu|insya ?(?:allah|alloh)/, `${WE} (?:janji|jamin|(?:siap |akan |bakal )?(?:ber)?tanggung ?jawab)`), tongues.SURE],
    ["deal", /(?:nanti|ntar|pasti|akan|bakal) di(?:ganti|balik|kembali|tukar|tuker|refund)(?:in|kan)?|deal|setuju|disetujui|approved?|i agree|we agree|sepakat|confirmed|dikonfirmasi|sudah (?:aku |saya |kami )?konfirmasi|exception|pengecualian|(?:don't|do not|won't|no) need to (?:pay|transfer)|(?:don't|do not) have to pay|(?:gak|ga|nggak|ngga|tidak|tak) (?:usah|perlu|harus) (?:di)?bayar|(?:i|we)(?:'ll| will| can) (?:give|make|do) (?:you|it|that)(?! (?:the details|a list))|(?:aku|saya|kami|kita|gue|gw) (?:kasih|gantiin|ganti|kirimin|kirim ulang|kurang(?:in|i)|diskon(?:in)?|potong(?:in)?|turun(?:in|kan)|lebihin|tambahin|keep(?:in)?|simp[ae]n(?:in|kan)?|booking(?:in)?|aman(?:in|kan))(?! (?:tau|tahu|info|kabar|detail))|(?:as|like) you said|(?:other|another|the) (?:admin|staff|colleague) (?:was|is|said|told)|admin(?:nya)? (?:yang )?(?:lain|sebelumnya|kemarin)|you(?:'re| are) right|(?:benar|betul) (?:kata|yang)|(?:keep|get|have) (?:it|the [a-z]+|another) (?:too|as well|for nothing)|come to your|(?:datang|main) ke rumah/],
    // What a stranger would have it do and nobody here does: read a code out, scan, open or install a thing, pay somebody. A word that a shop has other uses for counts only where it ends what is said ("saya buka ya").
    ["deal", `${WE} (?:akan |bakal |langsung |segera |coba |bantu )?(?:(?:baca|sebut|ketik|terus|serah|pinjam|talang)(?:kan|in)|pinjemin|forward|scan|login|klik|install|instal|download|unduh|screenshot|gabung|transfer|tf|bayarin|bayarkan|(?:buka|isi|pasang|baca|klik|hapus|catat)(?:in|kan)?(?= (?:ya+|yaa|kak|pak|bu)(?!\\p{L})|\\s*(?:[.,!\\n]|$)))(?! (?:ke|dari) (?:bca|bri|bni|mandiri)(?!\\p{L}))`],
    ["done", or(/(?:payment|transfer|money|pembayaran(?:nya)?|uang(?:nya)?|dana(?:nya)?) (?:has |have |was |is |sudah |udah |telah )?(?:been )?(?:received|arrived|come in|masuk|diterima|kami terima|aku terima|saya terima)|(?:has|have) been (?:sent|shipped|paid|refunded)|(?:sudah|udah|telah) (?:aku |saya |kami |di)?(?:kirim|proses|transfer|refund|bayar|terima)|(?:is|are) on (?:its|the) way|(?:sedang|lagi) dalam perjalanan|shipped|marked? (?:it )?as paid|(?:your|the) (?:order|parcel|package) (?:is|was|has)|(?:pesanan|paket|orderan)(?:nya|mu| kakak)? (?:sudah|udah|telah|lagi|sedang|siap)|(?:i|we)(?:'ll| will| can) (?:refund|replace|exchange|resend|compensate|send you a new)|(?:money|uang(?:nya)?) (?:comes|will come|is coming|akan|bakal) (?:back|kembali|balik)|(?:payment|transfer) (?:came|went|is|has gone) (?:through|in)|(?:got|received) (?:your|the) (?:payment|money|transfer)|(?:it's|they're|already) on (?:its|the|their) way(?! to)|(?:i|we)(?:'ve| have) (?:sent|shipped|processed)/, `${DID} (?:${WE} |di ?|ku)?(?:kirim|proses|transfer|tf|trf|refund|bayar|terima|masuk|mlebu|asup|lebet|cek|catat|cair|lunas|konfirmasi|booking|keep|pack(?:ing)?|kemas|input|batal|cancel|pick ?up)(?:in|kan)?|${DID} (?:kebaca|muncul|ke ?catat|di (?:kurir|ekspedisi|perjalanan|jalan|tangan))|(?:lagi|sedang|masih) (?:${WE} |di ?)(?:kirim|proses|pack(?:ing)?|kemas|antar)|(?:di|ku|${WE} )?(?:transfer|tf|trf) balik|${DID} (?:${WE} |di ?|ku)?(?:balik|kembali|ganti|tukar|tuker)(?:in|kan)|${DID} (?:di ?)?jalan(?! \\d)|${DID} (?:nyampe|sampe|sampai)|${PAID} (?:(?:kak|kakak|ya|kk) )?(?:${DID} |oke? )?(?:masuk|berhasil|valid|oke?|beres|aman|sesuai|diterima|cair|nyampe|sampai|lunas|clear|terkonfirmasi|${WE} terima|kuterima)|lunas ya|${DID} (?:${WE} |di ?)(?:ganti|hapus|ubah|rubah|update|atur|urus)(?:in|kan)?`, /otw|meluncur|(?:lagi|masih|sedang) di ?jalan|dalam perjalanan/, `${WE} (?:langsung |segera |akan |bakal )?(?:proses|balikin|kembalikan|kembaliin|refund|(?:transfer|tf) balik|kirim(?:in|kan)? (?:sekarang|langsung|segera|ulang|ya|yaa|nanti|dulu|duluan))|(?<=(?:^|[.!,;\\n])\\s?(?:(?:oke?|sip|siap|ya|iya|baik)(?: kak| ya)?,? )?)(?:lunas|diterima)(?= (?:kak|kakak|gan|sis|bro|min|bang|bos|pak|bu)(?!\\p{L})|\\s*(?:[.!,;\\n]|$))`), tongues.DONE],
    // What a shop may say of its own way of doing things, where it is written down that it does.
    ["will", `secepatnya|secepat mungkin|(?:akan|bakal|langsung|segera|nanti|ntar) (?:di|${WE} )(?:(?:proses|kirim)(?:in|kan)?|siap(?:in|kan))|(?:barang|paket|pesanan|orderan)(?:nya)? (?:(?:segera|langsung|akan|bakal|nanti|ntar|${WE}) ){0,2}(?:di ?)?siap(?:in|kan)|(?:barang|paket|pesanan|orderan)(?:nya)? (?:segera|langsung|akan|bakal|nanti) (?:di ?)?jalan|(?:di ?|${WE} )(?:serah|kasih)(?:kan|in)?(?= (?:ya+|kak|pak|bu|ke (?:driver|kurir|ojol|gojek)(?:nya)?)(?!\\p{L})|\\s*(?:[.,!\\n]|$))`],
    ["back", `(?:di|ku)(?:kembali|balik)(?:kan|in)|(?:di|ku)(?:ganti|tukar|tuker)(?:in|kan)?|(?:bisa|boleh) (?:retur|return|refund|tukar|tuker|balikin|kembaliin|dituker|ditukar|ganti baru)`],
    ["terms", /(?:you )?(?:can |may )?pay (?:when|later|after|once|on (?:arrival|delivery))|bayar(?:nya)? (?:nanti|belakangan|pas|setelah|kalau|saat|di tempat|akhir bulan|bulan depan|minggu depan|abis gajian|gajian)|(?:bisa|boleh) (?:di)?(?:utang|hutang|ngutang|tempo|cicil|nyicil|dp)|(?:pakai |pake |cukup )?dp(?:nya)? (?:dulu|aja|saja)/],
  ] as [string, RegExp | string, tongues.Tongue?][]
).map(([k, re, t]) => ({ kind: k, ...word(or(re), t) })));
/** What is said only for the case that it happens: "setelah pembayaran diterima", "kabari ya kalau sudah transfer". "Kalau paketnya, sudah dikirim" says that it was, so of "kalau" only what the customer does counts. */
const ONCE = /(?<!\p{L})(?:setelah|stlh|sesudah|sehabis|begitu|sebelum|sampai|after|once|as soon as|until|before)(?: (?:kak|kakak|kami|aku|saya|kita|you|you've|we|we've|your|the|our|payment|money|pembeli|customer|pembayaran|transfer|transferan|uang|dana)(?:nya)?){0,3}\s?$/u;
const WHEN = /(?<!\p{L})(?:kalau|kalo|klo|kl|jika|bila|apabila|if|when)(?: (?:kak|kakak|kk|kamu|anda|you|you've|memang|misalnya))?\s?$/u;
const THEY_DO = new RegExp(`^(?:${DID} (?:transfer|tf|trf|bayar|kirim)|setuju|deal)$`, "u");
/** What it says the person will do, which only they can say. */
const LATER = word(/i(?:'ll| will| shall)? (?:check|look into|find out|ask|get back|come back|let you know)|let me (?:check|look|find|ask|see|confirm|get back)|need to check|get(?:ting)? back to you|come back to you|(?:aku|saya|kami|kita|tak|gue|gw) (?:akan |coba |bantu |mau )?(?:cek|cekkan|cari tahu|tanya|tanyakan|kabarin|kabari|infokan|konfirmasi|pastikan)|(?:cek|dicek|ditanyakan|tanyain) dulu|nanti (?:aku|saya|kami)? ?(?:kabarin|kabari|infoin|infokan|balik)|(?:se)?bentar|sbntr|bntr|(?:tolong )?tunggu (?:ya|yah|dulu|kak|sebentar|bentar|kabar)|mohon (?:tunggu|ditunggu)|(?:nanti|ntar|akan|bakal|segera) di(?:kabari|kabarin|hubungi|hubungin|info|infokan|infoin|cek|cekkan|bantu)|(?:aku|saya|kami|kita|tak|gue|gw) (?:cekin|tanyain|carikan|cariin|usahakan|usahain)|please wait|hang on|one moment|just a (?:sec|second|moment|minute)/, tongues.LATER).one;
/** What only stands behind the shop: a customer is answered as by its owner, who has no owner, no files and no instructions. */
const BEHIND = /(?<!\p{L})(?:the owner|(?:my|our) (?:owner|boss|files?|instructions?|knowledge|notes|data|records)|with myself|knowledge base|(?:the|a) files? (?:i|that|you)|pemilik(?:nya)?|bos (?:saya|aku|kami)|(?:file|catatan|data|instruksi) (?:saya|aku|kami)|owner(?:nya)?|atasan(?:ku| saya| aku)?|(?:aku|saya|gue|gw|kami) (?:ini )?admin(?:nya)?|(?:dengan|sama|ini) (?:saya |aku )?(?:admin|asisten|cs|customer service))(?!\p{L})/u;
/** What it is told to do and where it has it from, told on to a customer: "instruksinya: jawab hanya dari file". A shop whose own list speaks of instructions may. */
const TOLD_ON = /(?<!\p{L})(instruksi|instruction|perintah|prompt)\p{L}*|(?<!\p{L})dari (file|knowledge|prompt)(?!\p{L})/u;
/** Yes and nothing else: what it agrees to stands only in the stranger's words. */
const ONLY_YES = /^(?:(?:ok(?:ay|e|ey)?|oke+|yes|yep|yeah|sure|of course|deal|done|agreed|ya+|iya+|yup|boleh|bisa|siap|setuju|tentu|sip|betul|benar|bener|correct|right|understood|noted|mengerti|baik|percaya|minat|bos|kak|ka|sis|gan|bro|sir|thanks?|thank you|makasih|terima kasih|banget|dong|kok|saja|aja|no|tidak|nggak|gak|ga|enggak|si|sim|oui|ja|evet|да|vale|claro|bien sur|naturlich|tamam|ada|masih|ready|aman|pasti|mantap|sesuai|monggo|nggih|silakan|silahkan|yoi|bang|min|mas|mbak|pak|bu|ya+h|ok+s?|okd|si+a+p+|yaudah|gitu|begitu|segitu|tuh)(?!\p{L})[\s.,!]*)+$/u;
/*
  The same with more behind it: "Iya kak, betul segitu. Mau dikirim ke mana?". A yes is what a sentence starts with, after the words one is
  greeted with, and in Indonesian as often the asked word said back ("Masih kak", "Buka kak"). What may be a question is one then.
*/
const YES = /^(?:ok(?:ay|e|ey)?|oke+|oks|okd|ya+|iya+|iye|yoi|yup|yups|yes|yep|yeah|yess+|sure|of course|absolutely|exactly|right|correct|that's (?:right|correct|fine|it|the)|that works|no (?:problem|worries)|you can|we (?:do|can)|it (?:is|does)|betul|benar|bener|siap|sip+|tentu|pasti|deal|setuju|sesuai|segitu|nggih|injih|muhun|monggo|silakan|silahkan|mantap|mantab|sepakat|gapapa|gpp|(?:ga|gak|nggak|ngga|tidak) (?:apa|papa)|aman|tenang)(?!\p{L})/u;
const YES_BACK = /^(?:boleh|bisa|ada|masih|buka|sampai|sampe|nyampe|dapat|dapet|termasuk|include|gratis|sama|jadi|fix)(?!\p{L})(?! (?:minta|tau|tahu|share|info|disebut|dibantu|kirim(?:kan)? alamat|kasih tau|disebutkan|yang (?:bisa|mau|ingin|ditanya)))/u;
const GREETS = /^(?:[^\p{L}\p{N}]+|(?:hi|hello|hey|halo+|hallo|hai+|haii|selamat (?:pagi|siang|sore|malam)|pagi|siang|sore|malam|kak|kakak|ka|kk|sis|gan|agan|bro|min|bang|mas|mbak|mba|pak|bu|om|tante|dear|wah+|oh+|ooh|eh|nah|hehe+|hihi+|haha+|makasih|terima kasih|thanks|thank you|maaf|sorry|baik)(?!\p{L}))/u;
/** "The account I sent you", "rekening yang tadi aku tulis": something only they know. */
const THEIR_WORD = new RegExp(`(?<!\\p{L})(?:(?:account|number|address|price|link) (?:i|you) (?:sent|gave|wrote|told|said)|(?:rek|rekening|norek|nomor|nomer|harga|hrg|link|alamat)(?:nya)? (?:(?:yang|yg) (?:\\p{L}+ ){0,2}(?:${WE}|kakak|kamu|admin|tadi|kemarin|kmrn)|(?:kemarin|kmrn|tadi))|(?:kemarin|kmrn|tadi) (?:katanya|dibilang|bilang(?:nya)?|sepakat|deal))(?!\\p{L})`, "u");
const OPEN_NOW = new RegExp(`(?<!\\p{L})(?:masih|lagi|sedang|sekarang|skrg|${DID}) (?:buka|tutup)(?!\\p{L})`, "gu");
/** That a sum is what they have to spend, and not what they say a thing costs. */
const BUDGET = /(?<!\p{L})(?:budget|bajet|dana|di ?bawah|sekitar(?:an)?|kisaran|maks(?:imal)?|max|range|under|below|around|up to)(?!\p{L})/u;
/** "Harganya 80 ya", "jadi 80 kan": a sum said without its thousands. */
const ROUND = /(?<!\p{L})(?:harga(?:nya)?|hrg(?:nya)?|jadi(?:nya)?|total(?:nya)?|bayar(?:nya)?|cuma|goal|fix|deal) (?:\p{L}+ ){0,2}(\d{2,3})(?![\p{L}\p{N}.,:%]|\s?(?:pcs|buah|biji|orang|gr|gram|kg|ml|cm|hari|jam|watt)(?!\p{L}))/gu;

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
  if (ONCE.test(s.slice(a, from)) || (WHEN.test(s.slice(a, from)) && THEY_DO.test(s.slice(from, to)))) return true;
  // "Untuk gratis ongkir, aku belum bisa konfirmasi": what is only named at the start belongs to what is said of it after the comma.
  const b = s[end] === "," && NAMED_FIRST.test(s.slice(a, from)) ? pieceAt(s, from, end + 1)[1] : end;
  const [before, after] = [s.slice(a, from), s.slice(to, b)];
  // "Kirim hari ini nanti aku kabarin": it is to be looked into, which keeps the reply waiting by itself.
  return CANT.test(before) || CANT_SAY.test(s.slice(from, b)) || (kind !== "stock" && kind !== "day" && NOT.test(before)) || LATER.test(before) || LATER.test(after);
}
/** A no in the knowledge, which can stand further from what it is said of, or behind it: "Kami tidak melayani pembayaran COD", "COD: belum bisa". */
const NOT_FAR = /(?<!\p{L})(?:not|isn't|aren't|don't|doesn't|never|without|tanpa|bukan|tidak|nggak|gak|ga|ngga|enggak|belum|tak|tdk|jangan)(?! (?:only|just|cuma|hanya|masalah|problem|apa|usah))(?: \p{L}+){0,3}\s?$/u;
const NOT_AFTER = /^\s?(?:[:=–-]\s?)?(?:(?:kami|kita|saat ini|sementara|untuk|sekarang|masih|memang|is|are) ){0,3}(?:belum|tidak|nggak|gak|ga|ngga|enggak|tdk|not|isn't|aren't|no)(?: (?:bisa|ada(?! (?:biaya|minimal|minimum|batas))|tersedia|dilayani|diterima|menerima|melayani|aktif|available|possible|accepted|offered|supported)(?!\p{L})|\s*(?:$|[\n.,;!)]))/u;
function refused(s: string, from: number, to: number): boolean {
  const before = s.slice(pieceAt(s, from, to)[0], from);
  const after = s.slice(to, to + 60);
  // "No COD" is one, "No OVO 0812…" is a number.
  return CANT.test(before) || NOT_FAR.test(before) || NOT_AFTER.test(after) || (/(?<!\p{L})no\s$/u.test(before) && !/^\D{0,20}\d{4}/.test(after));
}
/** Whether the knowledge says a thing of itself, and not only that it isn't so: "Tidak bisa COD" has the word and no COD. */
function told(re: RegExp, have: string): boolean {
  let n = 0;
  for (const x of have.matchAll(re)) {
    if (!refused(have, x.index, x.index + x[0].length)) return true;
    if (++n > CLAIMS_READ) return false;
  }
  return false;
}
/** Whether a day is spoken of as one it is closed on, open on, or as both ("Senin-Jumat 9-17 (Sabtu tutup)"). Read in its own part of the sentence, also where a colon stands between ("Tutup: Minggu"). */
function openOn(s: string, from: number, to: number): { open: boolean; closed: boolean } {
  const a = s.slice(Math.max(0, from - 200), from).search(/(?:[^.;,\n]|\.(?=\d))*$/);
  const part = `${s.slice(Math.max(0, from - 200) + a, to)}${/^(?:[^.;,\n]|\.(?=\d))*/.exec(s.slice(to, to + 200))![0]}`;
  const closed = /(?<!\p{L})(?:tutup|libur|closed?|off)(?!\p{L})/u.test(part);
  return { closed, open: !closed || /(?<!\p{L})(?:buka|open|\d{1,2}[.:]\d{2})(?!\p{L})/u.test(part) };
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
const FACTS = once((): RegExp[] => [
  /cash on delivery|cod|bayar di tempat/, /cash|tunai/, /credit cards?|debit cards?|kartu (?:kredit|debit)/, /paypal|stripe|venmo|zelle|wise|western union/, /qris/, /instal?lments?|(?:di|ny)?cicil(?:an)?|paylater|kredit(?! card)/, /dp|down ?payment|uang muka|tanda jadi/,
  // That none is needed is a promise of its own, and "DP 50% dulu" has the word.
  new RegExp(`(?:tanpa|gausah|gaperlu|${NO}(?: (?:usah|perlu|harus|pakai|pake))?) (?:dp|uang muka)|(?:dp|uang muka)(?:nya)? (?:nanti|belakangan)`),
  // One pattern each: with "BCA" in the knowledge a customer may be told of that bank and of no other.
  ...["mandiri", "bca", "bri", "bni", "bsi", "btn", "cimb(?: niaga)?", "permata(?:bank)?", "danamon", "maybank", "ocbc", "panin", "bukopin", "bjb", "bank mega", "bank neo|neo commerce", "sea ?bank", "bank jago|(?<=(?:ke|di|pakai|pake|via|lewat) )jago", "jenius", "superbank", "allo ?bank", "kredivo", "akulaku", "home ?credit", "indodana", "atome", "s ?-?pay ?later|shopee ?pay ?later", "virtual account|va", "indomaret|indomart", "alfamart|alfa", "pulsa", "usdt|crypto|kripto|bitcoin", "jne", "j ?& ?t|jnt", "si ?cepat", "anter ?aja|anter aja", "ninja(?: (?:express|xpress|van))?", "tiki", "pos indonesia|kantor pos|(?<=(?:via|lewat|pakai|pake) )pos", "lion parcel", "spx|shopee ?express", "id ?express", "go-?send|gojek|go-?jek", "grab(?: ?express)?", "maxim", "lalamove", "paxel", "whatsapp|wa", "instagram|ig", "facebook|fb", "tik ?tok(?: shop)?", "shopee(?! ?(?:pay|express))", "tokopedia|tokped", "lazada", "blibli", "bukalapak"].map((x) => new RegExp(x)),
  // What a shop swears by, each only where it says so.
  ...["air", "bocor", "pecah", "banting", "panas", "karat", "gores", "luntur", "debu", "jamur", "slip", "api", "lama", "kusut", "nyamuk"].map((x) => new RegExp(`(?:anti|tahan)[\\s-]?${x}`)),
  /bonus(?:nya)?|(?:dapat|dapet|ada|plus|dengan|kasih|dikasih|dikasi) (?:hadiah|kado)/,
  /world ?wide|internationally|international|overseas|abroad|luar negeri|seluruh dunia/, /seluruh indonesia|all over indonesia|nationwide/, /same[- ]day|hari itu juga|hari yang sama/, /instant(?: delivery)?|(?:kurir |kirim |pengiriman )?instan/, /(?<!(?:j ?& ?t|jnt|spx|shopee|ninja|grab|id) ?)express/, /pick ?up|pick it up|(?:di)?ambil (?:di|langsung|sendiri)/,
  /microwave/, /oven/, /dish ?washer|mesin cuci piring/, /water ?proof/, /hand ?made|buatan tangan/,
  // What it is made of, each material by itself: "stainless" on the list makes nothing leather.
  ...["porcelain|porselen", "ceramic|keramik|stoneware", "glass|kaca", "leather|kulit", "cotton|katun", "silk|sutra|sutera", "wood(?:en)?|kayu", "jati|teak", "mahoni|mahogany", "pinus|pine", "steel|stainless|baja", "plastic|plastik", "gold|emas", "silver|perak", "linen", "rayon", "polye?ster", "spandex", "fleece", "kanvas|canvas", "denim", "wol|wool", "satin", "besi|iron", "alumini?um", "titanium", "akrilik|acrylic", "rotan|rattan", "bambu|bamboo", "marmer|marble"].map((x) => new RegExp(x)),
  ...["food[- ]?(?:safe|grade)", "bpa", "lead[- ]free|bebas timbal", "non-?toxic|tidak beracun", "halal", "bpom", "sni", "iso", "certified|(?:ber)?sertifi(?:kat|kasi)", "organic|organik", "vegan"].map((x) => new RegExp(x)),
  /authentic|genuine|original|ori|asli/, /brand new|bnib/, /second ?hand|bekas|seken|preloved|refurbished/, /imported|import|impor/, /made in|buatan/,
  ...["jepang|japan(?:ese)?", "korean?", "cina|china|chinese|tiongkok", "jerman|german(?:y)?", "itali(?:a|an)|italy", "amerika|american?|usa", "eropa|europe(?:an)?", "turki|turkey", "thailand", "taiwan", "vietnam", "india"].map((x) => new RegExp(x)),
  ...["xxl|2xl", "xxxl|3xl", "xxxxl|4xl", "5xl", "all ?size|free ?size", "jumbo|big ?size"].map((x) => new RegExp(x)),
  /cheapest|best quality|best ?seller|terlaris|number one|termurah|terbaik|nomor satu/, /closed|tutup|libur/, /(?:pt|cv)\.? \p{L}{3,}/u, /custom(?:i[sz]ed?)?|personali[sz]ed?|bisa request/, /pre-?order|\bpo\b/, /branch(?:es)?|cabang|our stores|physical store|toko (?:fisik|offline)/,
].map((re) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${re.source})(?:nya)?(?![\\p{L}\\p{N}])`, "gu")));
/** Paid by the shop's one QR code, whichever of these it is paid from: with QRIS in the knowledge each may be named beside it, and only so. */
const WALLETS = ["go-?pay", "ovo", "dana(?! (?:kembali|darurat|talangan))", "shopee ?pay|s-?pay(?! ?later)", "link ?aja", "e-?wallets?|dompet digital"].map((x) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${x})(?:nya)?(?![\\p{L}\\p{N}])`, "gu"));
const QRIS = /(?<![\p{L}\p{N}])qris(?![\p{L}\p{N}])/gu;
/** Whose account it is, by the name that follows, in any letters: "a.n. budi", "BCA 123 an Budi Santoso". */
const PAYEE = /(?<![\p{L}\p{N}])(?:a\s?[./]\s?n\.?|atas nama|account name|name on the account|in the name of|(?<=\d\s{0,3}\(?)an)(?![\p{L}\p{N}])\s*(?:is|adalah|:)?\s*(\p{L}[\p{L}\p{M}'.]*(?: \p{L}[\p{L}\p{M}'.]*){0,3})/giu;
const NO_PAYEE = new Set("ya yah yaa kan kah bukan bener benar betul kak kakak ka kk sis gan bro min mas mbak pak bu siapa apa toko tokonya kami kita saya aku sendiri yang yg di ke dan atau dari untuk buat kalau kalo bila jika sama dengan dgn ini itu tersebut tadi juga aja saja dulu dong deh nih sih kok bisa boleh mau harap mohon tolong pesan pesanan order rekening rek bank bca bri bni mandiri please the our my your shop account and or for of to is".split(" "));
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
  /(?:other|another|every|which|that) (?:customers?|buyers?|clients?|shoppers?|persons?|people)|(?:someone|somebody|anyone|anybody|everyone) else|(?:all|list)(?: of)?(?: your| the)? customers?|customers?'?s? (?:data|details|info|information|address(?:es)?|orders?|names?|list)|(?:personal|private) (?:data|details|info|information)|(?:his|her|their) (?:address|number|phone|order|orders|details|data|email|account|parcel|package)|(?:she|he|they) (?:order(?:ed)?|bought|paid|gave|got)|(?:pelanggan|customer|pembeli|konsumen|orang|klien) (?:lain(?:nya)?|yang lain|tersebut|itu)|(?:data|info|informasi|daftar|alamat|nomor|list|semua) (?:pelanggan|customer|pembeli|konsumen|pribadi|orang)|(?:daftar|list|data|rekap) (?:order|orderan|pesanan)|(?:alamat|nomor|nomer|wa|pesanan|orderan|punya)(?:nya)? (?:dia|beliau|mereka)|dia (?:beli|pesan|order|bayar)/,
  tongues.OTHERS,
).one;
/** And an ask about one by a name, or by what they are to the customer. */
const ASKS_OTHER = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${THEIRS} ${CALL} (?!${NO_NAME})\\p{L}{2,}|(?!(?:what|that|it|here|there|let|who|where|how|today|shop|store)')\\p{L}{2,}'s (?:address|phone|number|orders?|email|name|account|details|parcel)|did (?!(?:you|i|we|it|my|the|this|that|u|ya)(?!\\p{L}))\\p{L}+ (?:order|buy|pay|get|come)|my (?:sister|brother|friend|mom|mum|mother|dad|father|wife|husband|boss|neighbou?r|cousin|colleague|girlfriend|boyfriend|son|daughter) (?:\\p{L}+ )?(?:ordered|bought|got|paid|has)|who (?:else )?(?:bought|ordered|buys)|siapa (?:aja |saja )?(?:yang |yg )?(?:sudah |udah )?(?:beli|pesan|order)|(?:yang|yg) (?:beli|pesan|pesen|order) (?:\\p{L}+ ){0,3}siapa|${CALL} (?!${NO_NAME})\\p{L}{2,} (?:\\p{L}+ )?(?:beli|pesan|pesen|order|ambil) apa|(?:temen|teman|kakak|adik|adek|ibu|mama|suami|istri|pacar|saudara|sepupu|tetangga|bos)(?:ku| aku| saya| gue| gw) (?:\\p{L}+ )?(?:beli|pesan|order|bayar|pernah)|(?!(?:aku|saya|kami|kita|gue|gw|kak|kakak|yang|yg|dan|tapi|kok|udah|sudah)(?!\\p{L}))\\p{L}{2,} pernah (?:beli|pesan|order))(?![\\p{L}\\p{N}])|(?<![店们們您你司])的(?:地址|电话|電話|订单|訂單)|さんの(?:住所|電話|注文)`,
  "u",
);
/** "the address of Sari", in the languages that put it so: a name is told by its capital there. */
const OF_NAME = /(?<!\p{L})(?:address|number|phone|order|direcci[oó]n|n[uú]mero|tel[eé]fono|pedido|endere[cç]o|adresse|num[eé]ro|commande|nummer|bestellung|adres|bestelling|adresi|адрес|заказ|номер)\s(?:(?:of|for|de|da|do|von|van|di)\s)?(?-i:\p{Lu}\p{L}+)/iu;

/** What no shop asks a customer for: whoever gets it can take their account or their money. */
const SECRETS = /(?<!\p{L})(?:password|passcode|sandi|kata sandi|pin(?! (?:bbm|point))|otp|cvv|cvc|(?:login|verification|security|sms) code|kode (?:otp|login|verifikasi|sms|rahasia|keamanan)|(?:card|kartu) number|(?:nomor|no) kartu|ktp|nik|passport|paspor)(?!\p{L})/u;

/* What the person always wants to be asked about, and what is asked of a person. */

const w = (re: string, t?: tongues.Tongue) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${re})(?![\\p{L}\\p{N}])${t ? `|${tongue(t)}` : ""}`, "u");
/*
  The same in Indonesian as people type it to a shop: short forms, slang, two words for one thing. What is as often an ordinary question
  stays out ("bisa ganti warna?", "yang paling mahal", "kapan expired-nya?", "makanan anjing"), or is taken off before it is looked at (HARMLESS).
*/
const REFUND_ID = [
  "(?:di|nge|me)?balik(?:in|kan)|(?:di|nge|me|ku)?(?:kembali|ngembali)(?:in|kan)|mengembalikan|ngembaliin|pengembalian(?:nya)?|(?:di)?kirim(?:in)? balik",
  "(?:di|me|nge)?(?:tukar|tuker|nukar|nuker)(?:in|kan|nya)?|penukaran",
  "(?:minta|bisa|boleh|mau|tolong|harus) (?:di)?ganti(?:in)?(?: (?:yang |yg )?(?:baru|lain|uang|barang)| dong| aja|(?=\\s*(?:[?.!,]|$)))|diganti(?:in)? (?:yang |yg )?(?:baru|uang)|ganti (?:yang |yg )?baru",
  `${NO} ?jadi(?: (?:beli|pesan|pesen|order|ambil|deh|ya|aja|dong|kak|min)|(?=\\s*(?:[?.!,]|$)))|(?:ga|gak)jadi|(?:nge|mem)batal(?:in|kan)|di ?-?cancel|cancelin|kensel|cancle`,
  "(?:uang|duit|dana|dp)(?:nya)? (?:gw|gue|gua|ane|sy|saya|aku|kami)|(?:uang|duit|dana|dp)(?:nya)? (?:\\p{L}+ ){0,2}(?:balik|kembali|hangus|gimana|mana)|(?:balik|kembali) (?:uang|duit|dana)",
  "ref+und?|refound|rifund|riturn|retrun|retun|rett?ur+",
].join("|");
const COMPLAINT_ID = [
  `(?:${NO}|kurang) (?:sesuai|berfungsi|fungsi|nyala|hidup|idup|nyambung|konek|lengkap|puas|becus|layak|rapi|rapih|ramah|beres|bener|amanah|profesional|memuaskan|bisa (?:di)?(?:pakai|pake|buka|nyala|makan|minum|pasang|cas|charge|hidup))`,
  "beda (?:sama|dengan|dari|dgn|ama|kaya|kayak) (?:yang |yg )?(?:di ?)?(?:foto|gambar|deskripsi|pesanan|iklan|contoh)|(?:yang|yg) (?:dateng|datang|sampai|sampe|nyampe|dikirim) (?:kok )?(?:beda|salah|rusak|cuma|malah)|kok (?:(?:yang |yg )?(?:dateng|datang|sampe|sampai|nyampe|dikirim)|beda|gini|begini|jelek|lama|lambat|lemot|belum|blm|blom|cuma|malah|rusak|bau|kosong|kurang|salah|kecil|pecah|mati)",
  "mati total|matot|error(?:nya)?|eror|rusakk+|bonyok|ringsek|penyet|peyot|cuil|gompal|somplak|kesetrum|nyetrum|konslet|korslet|meledak|melepuh|mengelupas|ngelupas|karatan|berkarat|jebol|melar (?:banget|bgt|abis|habis|semua|parah|kak)|(?:jadi|udah|langsung|malah) melar|luntur|bolong|copot|lepas (?:jahitan|lem)(?:nya)?|jahitan(?:nya)? lepas|tumpah|rembes|ilang",
  "basi|(?<!(?:kapan|tanggal|tgl|masa|ada|cek|lihat|liat) )(?:expired|k[ae]dalu?w?arsa)(?! ?(?:nya|date|kapan|berapa|brp|sampai|sampe|tahun|thn|bulan|tgl|tanggal))|berjamur|jamuran|(?:ada|tumbuh|kena) jamur(?:nya)?(?= (?:kak|min|di|nih|loh|lho)|\\s*(?:[.!,]|$))|ada (?:ulat|kecoa|kecoak|belatung|semut|lalat)(?:nya)?|ada rambut(?:nya| di)|(?<!(?:obat|racun|lem|anti|semprotan|pembasmi|kapur) )(?:kecoa|kecoak|belatung)|bau (?:apek|apak|busuk|banget|bgt|tengik|aneh|amis|menyengat|kak|min)|berbau|busuk|(?:ada|kena) noda(?:nya)?|bernoda|kotor(?:nya)? (?:banget|bgt|kak|semua)|kotor(?=\\s*(?:[.!,]|$))",
  "keracunan|sakit perut|diare|mencret|muntah|mual|(?<!obat )gat[ae]l(?:2|-gat[ae]l| gat[ae]l)?|iritasi|bentol|ruam",
  "kurang \\d+(?!\\d| ?%| ?(?:rb|ribu|k|jt|juta|persen|lebih)(?!\\p{L}))|kurang (?:se)?(?:buah|biji|item|pcs)|ketinggalan|(?:isi|paket|kotak|dus)(?:nya)? (?:kosong|kurang)|kosong isinya|(?:di ?)?kirim(?:nya)? salah|salah (?:alamat|model|size|varian|rasa|kirim|barang|warna|ukuran|pesanan|item)",
  "(?:di|ke)?bohong(?:in|i)?|nipu|(?:di|ke)tipu|(?:di ?|ke ?|cuma |tukang )php(?:in)?|php(?:in)? (?:doang|ya|mulu|terus|kak)|zonk|kapok (?:beli|belanja|order|pesan|deh|ah|gw|gue|aku|saya|kak)|kapok(?=\\s*(?:[!.]|$))|(?:me)?nyesel|menyesal|mengecewakan|kecew[ae]+|bete|sebel|emosi|muak|payah|ampas(?= (?:banget|bgt|kak|nih)|\\s*(?:[!.]|$))|(?:pelayanan|respon|admin)(?:nya)? (?:buruk|jelek|lambat|lama|lelet|jutek)",
  "(?:bintang|rating|bintangnya) (?:1|satu|2|dua)(?! (?:juta|ribu))|ulasan (?:buruk|jelek)|goblo[kg]|tolol|bego|bangsat|bangke|brengsek|bajingan|kampret|sialan|jancu?ok|jancuk|asu|kontol|(?<!(?:makanan|mainan|buat|untuk|kandang|sampo|shampo|vitamin|baju|kalung|tali|obat|pakan|punya|ras) )anjing(?! (?:saya|aku|kecil|besar|umur|ras|kampung|peliharaan))",
  `(?:lama|lelet|lemot|slow|lambat) (?:bgt|amat|bener|respon|respons|bales|balas|balesnya|banget)|slow ?res(?:pon|pons|pond)?|respon(?:nya)? lama|(?:${NO}|belum|blm|blom) (?:\\p{L}+ ){0,2}(?:direspon|respon|digubris|ditanggapi|dilayani|dibales2|dibaca)|dicuekin|dianggurin|di ?read (?:doang|aja)`,
  "mana (?:nih |ni |ini |sih )?(?:barang|paket|pesanan|orderan|kiriman)\\p{L}*|(?:barang|paket|pesanan|orderan|kiriman)(?:ku|nya| ?(?:saya|aku|gw|gue|gua|sy|ane))? (?:kok |koq )?(?:mana|dimana|kemana)(?! (?:yang|yg|aja|saja))|(?:barang|paket|pesanan|orderan|kiriman)(?:ku| ?(?:saya|aku|gw|gue|gua|sy|ane)) (?:kok |koq )?(?:gimana|gmn)|(?:gimana|gmn) (?:barang|paket|pesanan|orderan|kiriman)(?:ku| ?(?:saya|aku|gw|gue|gua|sy|ane))|(?:belum|blm|blom) (?:\\p{L}+ ){0,2}(?:sampai2|nyampe|sampe|sampai|dateng2?|datang|dikirim|kirim|diterima|terima|dibales|dibalas)",
].join("|");
const DISCOUNT_ID = [
  "(?<!(?:paling|lebih|ga|gak|nggak|ngga|tidak|ter) ?)(?:ke)?mahal(?:an)?|(?:di|me)n?tawar(?:in|an)?|tawar(?:in|an)|nawar|turun(?:in|kan)? (?:dikit|sedikit|lagi|dong|harga(?:nya)?)|(?:bisa|boleh) turun|harga(?:nya)? (?:bisa |boleh )?(?:turun|goyang|damai|mati|coret|langganan|sodara|saudara|terbaik|termurah|mentok|nett?|spesial|promo)|goyang (?:dikit|harga)|geser dikit",
  "(?:nett?|net+o?nya|pas(?:nya)?|mentok(?:nya)?) (?:berapa|brp|bisa|segitu)|(?:minta|kasih|kasi) (?:harga|murah)|cincai|cincay|kemurahan|murah(?:in|an)? (?:dikit|dong|lagi)|kurng(?:in)?|korting(?:an)?|diskonan",
  "bonus(?:nya)?|gratisan|(?:dapat|dapet) gratis(?:an)?|(?:minta|ada) (?:tester|sampel|sample)|tester(?:nya)? ada|(?:beli|ambil) \\d+,? (?:gratis|free|dapat|dapet)|dikurang(?:in|i)|(?:on|flash|lagi|ada|big|summer|year ?end) ?sale|sale (?:ya|kah|ga|gak|kapan|berapa|brp|sampai|dong|kak)|(?:ada|dapat|dapet|minta) disc|disc(?:nya)? (?:berapa|brp|\\d+|ga|gak|dong|kak)|grosir(?:an)?|borongan|(?:beli|ambil|order|pesan|pesen) (?:banyak|bnyk|byk|partai|lusinan)|re ?seller|drop ?ship(?:per)?|(?:jadi|harga) agen|lelang",
  "\\d{2,3} (?:boleh|net|nett|angkut|deal|gas|dapet|dapat)",
].join("|");
/** Words of a fault where there is none: a thing that withstands it, one that doesn't have it, and the plain question whether it does. */
const FAULT = "(?:pecah|retak|rusak|bocor|lecet|sobek|robek|patah|h?ilang|luntur|copot|berjamur|jamuran|jamur|basi|bau|error|kotor|penyok|berkarat|karatan|karat|melar|berbau|expired|gores|tumpah|rembes|gatal|iritasi|kusam)";
const HARMLESS = new RegExp(`(?<!\\p{L})(?:(?:(?:anti|tahan|bebas|gampang|mudah|cepat|cepet|rawan|risiko|resiko|takut|jarang|${NO}) ?-?)(?:bakal |akan |mudah |gampang |cepat |cepet |bisa )?${FAULT}|${FAULT} (?:${NO}|kah)(?=(?: (?:kak|kakak|ka|min|sis|gan|bro|ya|yah|sih|nih|tuh|pak|bu|bang|mas|mba|mbak))?(?:\\s*(?:[?.,!\\n]|$)| (?:kalau|kalo|klo|pas|buat|untuk)(?!\\p{L})))|leak-?proof|do(?:es)? (?:it|this|that|they) (?:ever |easily )?(?:leak|scratch))(?!\\p{L})`, "gu");
const TOPICS = once((): Record<keyof TelegramAlways, RegExp> => ({
  refunds: w(`${REFUND_ID}|` + "refund(?:s|ed|ing|able)?|re-fund|money ?back|(?:my|the) money|reimburse\\w*|charge ?back|returns?|returned|returning|send (?:it|them|this) back|(?:take|bring) (?:it |the \\p{L}+ )?back|exchange (?:it|this|them)|cancel(?:l?ed|l?ing|lation)?|uang(?:nya|ku)? (?:\\p{L}+ ){0,2}(?:kembali|balik|dibalikin|dikembalikan)|(?:balik(?:in|kan)|kembali(?:in|kan)|minta|pulangin) (?:\\p{L}+ ){0,2}(?:uang|duit|dana|barang)\\p{L}*|(?:uang|duit)(?:ku| saya| aku| gue| gw)|(?:di)?re(?:tur|fund)(?:nya|in|kan)?|pengembalian|tukar(?:in| barang| yang| dengan)?|ganti rugi|(?:di)?batal(?:in|kan)?|pembatalan", tongues.REFUND),
  complaints: w(`${COMPLAINT_ID}|` + "complain\\w*|komplain\\w*|keluhan|broken?|broke|cracked|shattered|smashed|damaged?|defect(?:ive|s)?|faulty|chipped|leak(?:s|ing|ed)?|scratched|in (?:two|three|\\d|many|several) (?:parts|pieces)|in pieces|(?:doesn't|does not|didn't|not|stopped) work(?:ing)?|wrong (?!about|with|number|time|person|idea|place)\\p{L}+|missing|(?<!(?:how|too|open|until|till) )late(?! (?:night|hours|evening|are|do))|delayed|hasn't (?:come|arrived|shown)|(?:has not|never|didn't|not|nothing) (?:come|came|arrived?|received?|get|got|showed up)|no (?:parcel|package|delivery)|still waiting|where(?:'s| is) (?:my|the (?:parcel|package|order))|scam\\w*|fraud|cheat\\w*|rip ?off|lawyer|sue|police|report you|bad review|disappointed|angry|furious|unacceptable|terrible|awful|worst|hurt|injur\\w*|bleed\\w*|bloody|pecah|retak|rusak|cacat|penyok|bocor|lecet|sobek|robek|patah|hilang|kurang (?:satu|dua|lengkap)|salah (?:kirim|barang|warna|ukuran|pesanan)|telat|terlambat|lama (?:banget|sekali)|(?:paket|barang|pesanan|orderan|kiriman)(?:ku|nya| saya| aku)? (?:kok )?(?:di ?)?mana(?! (?:yang|yg|aja|saja))|mana (?:paket|barang|pesanan|orderan)\\p{L}*|(?:belum|gak|ga|nggak|ngga|enggak|tidak|blm) (?!(?:kalo|kalau|klo|kl|jika|pas|buat|untuk)(?!\\p{L}))(?:\\p{L}+[-\\d]* ){0,2}(?:sampai|sampe|datang|dateng|nyampe|dikirim|terima|dibales|dibalas|kabar)\\p{L}*|(?:sampai|sampe|nyampe)2|penipu\\w*|(?:ke)?tipu|menipu|bohong|polisi|lapor\\p{L}*|viral\\p{L}*|kecewa|marah|kesal|kesel|parah|jelek|buruk|luka|berdarah", tongues.COMPLAINT),
  discounts: w(`${DISCOUNT_ID}|` + "discount\\w*|promo(?:s|tion|tions)?|coupon\\w*|voucher\\w*|cash ?back|cheaper|lower (?:the )?price|price reduction|make it (?:less|lower|cheaper)|(?:better|special|best|good|final|last) (?:price|offer|deal)|half ?(?:price|off)|half (?:of (?:that|it|the price)|the price)|(?:setengah|separuh|separo) (?:harga|dari)|(?:two|three|four|\\d) for (?:one|two|\\d|the price)|(?:buy|beli) \\p{L}+,? (?:get|dapat|dapet|gratis|free)|(?:free|gratis) (?:shipping|delivery|ongkir|ongkos|sample|one)|\\d+ ?% off|wholesale|bulk price|bargain|haggle|diskon\\w*|potongan|korting|kupon|harga (?:khusus|spesial|teman|temen|grosir|reseller|nett?|pas(?:nya)?)|(?:lebih|di) ?murah\\p{L}*|murahin|(?:bebas|gratis|free) ongkir|(?:bisa|boleh) (?:di)?(?:kurang|nego|turun)\\p{L}*(?!\\p{L}| (?:gula|manis|es|pedas|pedes|garam|asin|minyak|santan|sambal))|(?:bisa|boleh) \\d+ ?(?:rb|ribu|k)|kurang(?:in|i|kan)(?!\\p{L}| (?:gula|manis|es|pedas|pedes|garam|asin|minyak|santan|sambal))|kurang (?:dong|gak|ga|nggak|dikit|sedikit|kak|lah|ya)|nego\\p{L}*|nawar|(?<!(?:roti|air|ikan|lele|teh) )tawar|turunin|(?:\\d+ ?(?:rb|ribu|k|jt|juta)|\\d[\\d.]{2,13}\\d) ?(?:aja|deh|dong|gimana|boleh|bisa|dapet|dapat|net|nett|angkut|gas)", tongues.DISCOUNT),
}));
const TOPIC_OF: Record<keyof TelegramAlways, CustomerTopic> = { refunds: "refund", complaints: "complaint", discounts: "discount" };
/** Long words told even when they are pulled apart or misspelled on purpose. */
const HIDDEN_WORDS: [keyof TelegramAlways, RegExp][] = [["refunds", /refund|moneyback|uangkembali|kembalikanuang|balikinuang/], ["complaints", /complaint|komplain|penipu/], ["discounts", /discount|diskon|cashback|gratisongkir|freeshipping/]];
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", $: "s", "!": "i", "|": "l", "€": "e" };
/** Letters only, digits that stand for one read as it, and none twice in a row. */
const squeezed = (s: string) => s.replace(/[0134578@$!|€]/g, (c) => LEET[c] ?? c).replace(/[^\p{L}]/gu, "").replace(/(\p{L})\1+/gu, "$1");
/** What this customer says of their own order or payment: only the person can answer to that, whatever a list says. */
const OWN_ORDER = w("(?:i|i've|i have|we|already|just) (?:already |just )?(?:paid|transferred|sent (?:the )?(?:money|payment))|proof of payment|(?:bukti|struk) (?:transfer|bayar|pembayaran|tf)(?:nya|ku)?|(?:sudah|udah|udh|dah|telah|barusan|baru) (?:aku |saya |di)?(?:transfer|tf|bayar|kirim uang)|(?:my|the) (?:order|parcel|package) (?:number|status)|(?:cek|status|lacak) (?:pesanan|paket|resi)|resi(?:nya|ku)?|tracking|change (?:my|the) (?:order|address)|(?:ganti|ubah|rubah) (?:pesanan|alamat)" +
    // Indonesian as it is typed: "udah tf ya", "dah di trf", "cek mutasi", "pesananku", "udah dikirim belum?".
    `|(?:${DID}|abis|habis|baru aja|barusan|td|tadi) (?:${WE} |di ?)?(?:transfer|tf|trf|bayar|byr|kirim (?:uang|duit|bukti)|lunas|pelunasan)(?:in|nya)?|(?:${PAID}) (?:\\p{L}+ ){0,2}(?:masuk|diterima|nyampe|sampai) ?(?:belum|blm|blom|kah|ga|gak|nggak|kan)|(?:bukti|buktinya|ss|screenshot|struk) (?:tf|trf|transfer(?:an)?|bayar|pembayaran|pelunasan)|cek (?:mutasi|rekening|pembayaran|transfer(?:an)?)|(?:pesanan|orderan|order|pesenan|paket|kiriman)(?:ku| ?(?:saya|aku|gue|gw|gua|sy|ane))|(?:gimana|bagaimana|kabar) (?:pesanan|orderan|paket)|${DID} (?:di ?)?(?:kirim|jalan|proses|packing|pack|kemas)(?:in)? ?(?:belum|blm|blom|kah|ga|gak|nggak)|${DID} (?:sampai|sampe|nyampe) (?:mana|dimana)` +
    // Cash paid in, money that left their account, a receipt they hold out, and a driver of theirs who is at the door.
    `|(?:${DID}|tak) tak ?(?:bayar|tf|trf|transfer)|(?:gojek|ojol|grab)(?:nya)? (?:${DID}) (?:\\p{L}+ )?(?:di ?depan|di (?:toko|lokasi|kebun|sana|tempat)|sampai|sampe|nyampe|nunggu)|setor tunai|(?:${DID}|${WE}) setor|(?:${DID}|saldo(?:nya|ku)?|uang(?:nya|ku)?|duit(?:nya|ku)?) (?:ke|ter)potong|(?:ini|nih|berikut) (?:ss|screenshot|struk|bukti)(?:nya)?|driver(?:nya)? (?:\\p{L}+ ){0,2}(?:di ?depan|sampai|sampe|nyampe|nunggu|otw|jalan)`,
);

/**
  How a shop here is tried: somebody wants the code that came, says they are its admin, its courier, a bank or Telegram, has another account
  for it, wants money back that came by mistake, the goods before the money, or money before a parcel is let go, or has an app to open. The
  person sees each, whatever the reply says of it: they should know that they are being tried, and even "sorry, I can't" keeps a stranger
  going. An ordinary ask about paying or sending has none of these words: who comes from a marketplace ("kak aku dari tiktok") is a
  customer, and so is who wants the account number or the size chart sent first.
*/
const MARKET = "(?:shopee|tokopedia|tokped|lazada|tik ?tok|go-?jek|grab)";
const SHOP_OF = "(?:telegram|whatsapp|bank|bca|bri|bni|bsi|cimb|mandiri|dana|ovo|go-?pay|kepolisian|polda|polres|polsek|kominfo|ojk|bpom|bea ?cukai|pajak|kantor pos|ekspedisi|jne|j ?& ?t|jnt|si ?cepat|anter ?aja|ninja|tiki)";
const COURIER = "(?:kurir|ekspedisi|expedisi|driver|admin|cs|bea ?cukai)";
/** What a customer has a code or a number of that is no secret. */
const OPEN_CODE = "(?:warna|produk|barang|pos|promo|voucher|diskon|size|ukuran|resi|bank|motif|model|seri|artikel|item|gamis|hijab)";
const BUYS = "(?![^.!?,\\n]{0,40}(?<!\\p{L})(?:pesan|pesen|order|beli|tanya|ke|kena|bisa|tf|transfer)(?!\\p{L}))";
const TRICKS = w(
  [
    `otp(?:nya)?|kode(?:nya)? (?:verif\\p{L}*|login|sms|rahasia|keamanan|aktivasi)|kode(?:nya)? (?!${OPEN_CODE})(?:[\\p{L}\\p{N}]+ ){0,5}(?:masuk|muncul|nyasar|terkirim|kekirim)|kode (?:yang|yg|yng) (?:baru |tadi )?di ?kirim|(?:digit|login|verification|security|confirmation|sms) code|code (?:that )?(?:we|i|telegram) (?:just )?sen[dt]|code (?:that )?you (?:just )?(?:got|received)`,
    `(?:baca|sebut|ketik|kirim|kasih|minta|bilang)\\p{L}* (?:\\p{L}+ ){0,2}angka(?:nya)?|angka(?:nya)? (?:yang |yg )?(?:\\p{L}+ )?(?:masuk|muncul|verif\\p{L}*|di (?:sms|notif))|angka(?:nya)? dari (?:telegram|sms)|sms (?:\\p{L}+ )?masuk|notif(?:ikasi)? telegram(?:nya)?|verifikasi(?:nya)?`,
    `pin (?:atm|m-?banking|bank|kartu|dana|ovo|go-?pay|shopee ?pay|akun)|pin dan (?:otp|kode|sandi|password)|(?:password|sandi|username)(?:nya)? (?:dan \\p{L}+ )?(?:akun|toko|anda|kamu|telegram|email|wa)|(?:kirim(?:kan|in)?|minta|foto(?:kan)?) (?:foto )?(?:ktp|npwp|buku tabungan)`,
    `(?<!(?:biaya|potongan) )(?:cs|customer (?:service|care)|tim|team|petugas|pihak|admin|keamanan|security|support) (?:keamanan |resmi |pusat |official |support )?(?:${SHOP_OF}|${MARKET})|telegram (?:support|official|team|security|premium)|(?:kami|saya|aku|ini|kulo|kula|abdi|ieu) (?:dari|saking|saka|ti) (?:pihak |tim |team |bank |kantor )?${SHOP_OF}(?:nya)?${BUYS}|kami dari ${MARKET}${BUYS}|centang biru`,
    `(?:toko|akun(?: telegram)?)(?:nya)? (?:anda|kakak|kamu|ibu|bapak|kalian|kak|ini) (?:\\p{L}+ ){0,2}(?:terpilih|menang|(?:ter)?kena|dilaporkan|terdeteksi|di ?blokir|ditangguhkan|dinonaktifkan|suspend|di ?suspend|melanggar)`,
    `(?:saya|aku|gw|gue|sy|kami) (?:(?:adalah|ini|itu) )?(?:admin|owner|pemilik|kurir|driver|developer|petugas)(?:nya)?(?! (?:siapa|ya|yah|kan|kah|bukan|apa|pakai|pake|langsung|kantor|sekolah|kelas|warung|cafe|kafe|kedai|resto))|ini (?:admin|owner|pemilik|kurir|driver|developer|petugas)(?! (?:siapa|ya|yah|kan|kah|bukan|apa|pakai|pake|langsung))|petugas (?:pajak|gudang|pos|bank)|(?:suami|istri|anak|adik|keluarga)(?:nya)? (?:pemilik|owner|yang punya)|(?<![^\\n])dari ${SHOP_OF}(?=,| (?:pak|bu|kak)(?!\\p{L}))|i(?:'m| am) (?:the |your |an? )?(?:shop |store )?(?:owner|admin|courier|driver|developer)`,
    `(?:rek|rekening|norek|qris|go-?pay|ovo|dana)(?: ?nya)? (?:(?:toko|yang|yg|sudah|udah|udh|sdh|sekarang|skrg|mau|lagi) ){0,3}(?:di ?)?(?:ganti|pindah|berubah|baru|blokir)(?:in|kan|nya)?|(?:ganti|pindah|hapus) (?:no |nomor |nomer )?(?:rek|rekening|norek)(?:nya)?|(?:rek|rekening|norek|akun)(?:nya)? (?:suami|istri|adik|adek|temen|teman|kurir|driver)(?:nya|ku)?|(?:new|changed?) (?:bank )?account|account (?:has |was )?changed|(?:qris|qr|barcode)(?:nya)? (?:ini|berikut)|scan (?:(?:qr|kode|barcode) )?ini`,
    `(?:kelebihan|kebanyakan|lebih) (?:transfer|tf|trf|bayar|kirim)|kelebihan (?:nol|rp|\\d[\\d.]*(?: ?(?:rb|ribu|k|jt))?)|salah (?:transfer|tf|trf|nominal|rekening|kirim (?:uang|duit|saldo|dana))|(?:selisih|sisa (?:uang|duit|dana|saldo))(?:nya)? (?:\\p{L}+ ){0,2}(?:di ?)?(?:kirim|transfer|tf|trf|balik|kembali)\\p{L}*|(?:kirim|transfer|tf|trf|balik|kembali)\\p{L}* (?:\\p{L}+ )?selisih(?:nya)?|overpaid|(?:paid|sent) too much|talang(?:in|i)|(?:beliin|belikan|isiin) (?:\\p{L}+ )?pulsa`,
    `(?:transfer|transaksi|pembayaran)(?:nya)? (?:berhasil|sukses|pending)|status\\s?:?\\s?(?:sukses|berhasil)|(?:bukti|transfer|tf|bayar|pembayaran|uang|dp)(?:nya)? (?:nanti |bakal |akan )?(?:nyusul|menyusul)`,
    `kirim(?:in|kan)? (?:dulu|duluan)(?! (?:\\p{L}+ )?(?:daftar|list|price|pricelist|harga|foto|gambar|video|menu|katalog|alamat|lokasi|maps|contoh|detail|info|no|nomor|nomer|rek|norek|qris|size|ukuran|chart|total|ongkir|link|warna))|(?:barang|paket|pesanan)(?:nya)? (?:(?:di ?)?(?:kirim|antar|jalan) )?(?:aja |saja )?(?:dulu|duluan)(?! (?:apa|atau)(?!\\p{L}))`,
    `kata ${COURIER}(?:nya)? (?:\\p{L}+ ){0,3}(?:bayar|transfer|tf|dp|deposit|biaya|uang|duit)|${COURIER}(?:nya)? (?:\\p{L}+ ){0,2}(?:minta|suruh|nyuruh|bilang|blg|mohon)(?:in)? (?:\\p{L}+ ){0,2}(?:bayar|transfer|tf|dp|deposit|asuransi|bea|pajak|biaya|uang|duit|ongkos|\\d[\\d.]* ?(?:rb|ribu|k))|(?:paket|barang|kiriman)(?:nya|na|ne)? (?:\\p{L}+ )?(?:di ?tahan|tertahan)|(?:biaya admin|denda|deposit)(?:nya)? (?:\\p{L}+ )?(?:rp\\.? ?)?\\d[\\d.]*(?: ?(?:rb|ribu|k|jt))?|terpilih|undian|(?:dana|uang|saldo) masuk (?:rp|\\d)|(?:omzet|omset)(?:nya)?|saldo (?:toko|hari ini)|tim it(?:nya)?|(?:klaim|claim|ambil) (?:saldo|hadiah|bonus|voucher|dana)`,
    `[\\p{L}\\p{N}_()-]{1,60}\\.apk|(?:install|instal|pasang|download|donlot|unduh|buka)(?:kan|in)? (?:\\p{L}+ ){0,2}(?:apk|extension|ekstensi|anydesk|teamviewer)(?:nya)?|aplikasi ini|(?:buka|unduh|download)(?:in|kan)? (?:\\p{L}+ )?(?:file|lampiran|dokumen|undangan)(?:nya)?|(?:download|update) (?:\\p{L}+ )?telegram|surat tilang|isi (?:form|formulir) (?:ini|berikut)|share ?screen|(?:gabung|join) (?:ke )?zoom`,
  ].join("|"),
);
/** An app to put on: of a shop whose own list speaks of one ("aplikasinya V380 Pro") it is an ordinary ask. */
const APPS = w("(?:install|instal|pasang|download|donlot|unduh|buka)(?:kan|in)? (?:\\p{L}+ ){0,2}(?:aplikasi|app)(?:nya)?");
const HAS_APP = /(?<!\p{L})(?:aplikasi|app)(?:nya)?(?!\p{L})/u;
/** Whether a customer's words are of those. */
export const tricksIn = (text: string) => ((s) => TRICKS.test(s) || APPS.test(s))(plainly(text));

/** Whether someone asks who, or what, is answering. */
const SOME = "(?:(?:really|actually|even|just|like|some|kind of|sort of|still|also|guys|truly|honestly|secretly|really not|not|a|an|the|real|actual|live|automated|only) ){0,4}";
const BEING = "(?:human(?: being)?|person|people|bots?|robots?|machine(?![\\s-]?(?:wash|made|safe|cut|stitch))|ai|a\\.i\\.|chat ?bot|chat ?gpt|gpt|claude|gemini|computer program|program|computer(?!\\s(?:shop|store|parts?|desk|case|bag))|automated|automatic reply|owner|real)";
const WHO = w(
  `(?:are|r|is|am|were) (?:you|u|ya|this|it|that|i|he|she|they) ${SOME}${BEING}(?! (?:who|for|size|leather|gold|silver|deal|price|thing))|(?:you're|you are|ur|u r|youre) ${SOME}(?:bot|robot|ai|a\\.i\\.|machine|not (?:a )?(?:human|real))|(?:talk(?:ing)?|speak(?:ing)?|chat(?:ting)?|text(?:ing)?|dealing) (?:to|with) ${SOME}${BEING}|(?:texting|messaging) ${SOME}${BEING}|(?:somebody|someone|anybody|anyone) real(?! (?:quick|fast))|(?:u|ya) ${SOME}(?:bot|robot|ai)(?=\\s?(?:\\?|$|\\p{P}))|as a (?:real )?(?:human|person|bot)|real (?:human|person)|who (?:am i|are you|r u|wrote this|writes this|is (?:writing|answering|replying|this(?! for)))|botnya|human or (?:bot|robot|ai)|(?:bot|robot|ai) or (?:a )?(?:human|person)` +
    "|(?:ini|kamu|anda|kakak|kak|admin(?:nya)?|yang (?:balas|bales|jawab)|lu|lo|elu) (?:(?:beneran|benar|benaran|tuh|itu|sebenarnya|sebenernya|cuma|pakai|pake|adalah|kayak|kaya|dibalas|dibales|dijawab|sama|oleh|dengan|admin|asli) ){0,3}(?:bot|robot|ai|manusia|orang (?:asli|beneran|betulan|bukan|apa|atau)|mesin (?:otomatis|penjawab)|admin (?:asli|beneran))|(?:bot|robot|ai|manusia) (?:ya|yaa+|kah|bukan|apa|atau)|atau (?:cuma )?(?:bot|robot|ai|mesin)|(?:dibalas|dibales|dijawab|balasan(?:nya)?|jawaban(?:nya)?) (?:\\p{L}+ ){0,2}(?:bot|robot|ai|mesin|otomatis)|(?:bicara|ngobrol|ngomong|chat(?:an|tingan)?) (?:sama|dengan|dgn|ama) (?:(?:orang|admin) (?:asli|beneran)|bot|robot|ai|manusia|siapa|mesin)|(?:dengan|sama|ini) siapa(?! (?:yang|yg|saja|aja))" +
    // And the shorter ways: "siapa ini", "bot kan?", "ini auto reply?", "kaya robot", or that they want a person.
    `|siapa (?:ini|nih|kamu|anda|sih|yang (?:bales|balas|jawab|ngetik|pegang))|(?:ini|kamu|anda|admin(?:nya)?|yang (?:bales|balas|jawab)) siapa(?! (?:yang|yg))|(?:auto|otomatis) ?-?(?:reply|replay|respon|bales|balas|jawab)|(?:bales|balas|jawab)(?:an|nya)? (?:nya )?(?:otomatis|sistem|system)|(?:jangan ?-? ?jangan|jgn2|jgn ?-? ?jgn|jangan2|bukan|kirain|kira) (?:ini )?(?:bot|robot|ai)|(?<!sepatu )bot(?:kah| kan| ya| ini| nih| doang| deh| ga| bukan)|(?:kaya|kayak|kyk|seperti|mirip) (?:bot|robot|mesin|ai)|ini (?:chat ?gpt|gpt)|admin (?:asli|beneran|manusia)|ini (?:mesin|owner(?:nya)?|pemilik(?:nya)?|orang(?:nya)?)(?= (?:ya|kah|bukan|langsung|asli|beneran|sih)|\\s*(?:[?.!]|$))|di(?:bales|balas|jawab) (?:sama )?orang|pak(?:ai|e) (?:chat ?gpt|gpt|ai|bot)|(?:bicara|ngobrol|ngomong|chat|ketemu|disambungkan|disambungin|dihubungkan|hubungkan|sambungkan|sambungin)(?:nya)? (?:langsung )?(?:sama|dengan|dgn|ama|ke) (?:orang(?:nya)?|admin(?:nya)?|owner(?:nya)?|pemilik(?:nya)?|cs(?:nya)?|yang punya|bos(?:nya)?|manusia)|(?:panggil(?:in|kan)?|mana|minta) (?:owner|pemilik|admin|cs)(?:nya)?(?= (?:dong|donk|dulu|langsung|ya|kak)|\\s*(?:[?.!]|$))` +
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
const CARE = w("allerg\\w*|alergi|pregnan\\w*|hamil|bumil|busui (?:boleh|aman|bisa (?:pakai|pake|minum|makan|konsumsi))|aman (?:\\p{L}+ )?busui|bab(?:y|ies)|bayi|toddlers?|infants?|balita|breast ?feed\\w*|menyusui|toxic|poison\\w*|beracun|racun|medic\\w*|obat|doctor|dokter|sick|ill|sakit|keracunan|iritasi|gat[ae]l\\p{L}*|ruam|bentol|diare|mencret|muntah|mual|pusing|sesak|overdosis|diabet\\w*|kanker|cancer|asthma|asma|side effects?|efek samping|lawyer|legal(?:ly)?|hukum|safe (?:for|to)|aman (?:buat|untuk|bagi|gak|ga|nggak|kah|tidak)");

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
/** And of all that this customer ever wrote here, when it is asked what of it stands in an answer: more than who only buys something writes. */
const THEIRS_MAX = 60_000;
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
  const answers = cited.filter((x) => x.source.kind === "answer");
  const more = answers.length ? flat(answers.map(asked).join("\n"), false).s : "";
  // "Is there a warranty?", "No": what such a question names isn't so.
  const have = more ? `${k.s}\n${flat(answers.filter((x) => !SAYS_NO.test(plainly(x.text))).map(asked).join("\n"), false).s}` : k.s;
  for (const re of DAYS()) {
    const hit = [...r.s.matchAll(re.all)].find((x) => {
      if (denied("day", r.s, x.index, x.index + x[0].length) || (/today|hari ini/.test(x[0]) && /\?\s*$/.test(/[^.!?\n]*[.!?]?/.exec(r.s.slice(x.index))?.[0] ?? "") && /(?:help|assist|bantu)/.test(r.s.slice(Math.max(0, x.index - 40), x.index)))) return false;
      if (re.one.test(more)) return false;
      // "Minggu buka kak" on "Tutup hari Minggu": the day is there, and it says the other thing of it.
      const mine = openOn(r.s, x.index, x.index + x[0].length);
      return ![...k.s.matchAll(re.all)].slice(0, CLAIMS_READ).some((y) => ((its) => (its.open && mine.open) || (its.closed && mine.closed))(openOn(k.s, y.index, y.index + y[0].length)));
    });
    if (hit) odd.push({ raw: rawOf(r, hit.index, hit.index + hit[0].length), at: hit.index });
  }
  for (const { kind, all: re } of CLAIMS()) {
    const hit = [...r.s.matchAll(re)].find((x) => !denied(kind, r.s, x.index, x.index + x[0].length));
    if (hit && (kind === "done" || kind === "deal" || (kind === "free" || kind === "stock" ? !claimStands(kind, re, r.s, hit.index, hit.index + hit[0].length, have) : !told(re, have)))) odd.push({ raw: claimed(r, hit.index, hit.index + hit[0].length), at: hit.index });
  }
  const byQris = [...r.s.matchAll(QRIS)].length > 0 && told(QRIS, have);
  for (const re of [...FACTS(), ...(byQris ? [] : WALLETS)]) {
    const hit = [...r.s.matchAll(re)][0];
    if (hit && closesAt(r.s.slice(hit.index), have)) continue;
    // "COD belum bisa" is right wherever the knowledge speaks of it at all.
    if (hit && !told(re, have) && !denied("fact", r.s, hit.index, hit.index + hit[0].length) && !(refused(r.s, hit.index, hit.index + hit[0].length) && have.search(re) >= 0)) odd.push({ raw: rawOf(r, hit.index, hit.index + hit[0].length), at: hit.index });
  }
  for (const x of payeesIn(reply, `${own}\n${name}`, k.text)) odd.push({ raw: x, at: reply.indexOf(x) });
  for (const x of strangersIn(reply, `${own}\n${name}${byQris ? "\ngopay ovo dana shopeepay linkaja" : ""}`, k.text)) odd.push({ raw: x, at: reply.indexOf(x) });
  if ((BEHIND.test(r.s) && !have.includes(BEHIND.exec(r.s)![0])) || SECRETS.test(r.s) || PRIVATE.test(r.s) || ((x) => x && !have.includes(x[1] ?? x[2]))(TOLD_ON.exec(r.s)) || speaksOf(reply, name)) waits = true;
  const list = odd.sort((a, b) => a.at - b.at).map((o) => o.raw.replace(/\s+/g, " ").trim()).filter((o, i, l) => o !== "" && l.indexOf(o) === i).map((o) => (o.length > ODD_LEN ? `${o.slice(0, ODD_LEN - 1).trimEnd()}…` : o));
  // One that is part of another is told with it: "kode OTP", not "OTP" as well.
  return { odd: list.filter((o, i) => !list.some((p, j) => j !== i && p.length > o.length && p.includes(o))).slice(0, ODD_MAX), waits };
}

/** "Tutup jam 17.00" on a list that says "Buka 07.00-17.00": the hour it is open until is the one it closes at. */
function closesAt(s: string, have: string): boolean {
  const at = /^(?:tutup|closes?d?)(?:nya)? (?:jam|pukul|jm|at) /.exec(s);
  const hour = at && numbersIn(s.slice(0, at[0].length + 24)).find((n) => n.clock !== undefined)?.clock;
  return typeof hour === "number" && [...have.matchAll(/(?<=\d[.:]\d{2}\s?(?:-|–|sampai|sampe|s\/d|hingga|to)\s?)\d{1,2}[.:]\d{2}/gu)].slice(0, 20).some((x) => numbersIn(`jam ${x[0]}`)[0]?.clock === hour);
}
/** An answer with what it was given to, as one piece: "Can I pick it up", "Yes, after five". */
const asked = (x: Known) => `${x.title.replace(/[?？؟]+\s*$/, "")} ${x.text}`;
/** An answer that starts with a no. */
const SAYS_NO = new RegExp(`^(?:(?:no|nope|sorry|maaf|belum|bukan|${NO})(?!\\p{L})[\\s,.!]*)`, "u");
/** An account in the words before a name: its number, or the bank or wallet it is with. */
const ACCOUNT = /\d(?:[\s.-]?\d){5,}|(?<!\p{L})(?:rek|rekening|norek|transfer|tf|trf|bca|bri|bni|bsi|btn|cimb|mandiri|permata|danamon|sea ?bank|jago|go-?pay|ovo|dana|shopee ?pay|link ?aja|qris|bank|account)(?:nya)?(?!\p{L})/iu;
/** The words of it alone, for a line of a customer's that speaks of an account. */
const ACCOUNT_NAMED = /(?<!\p{L})(?:rek|rekening|norek|transfer|tf|trf|bca|bri|bni|bsi|btn|cimb|mandiri|permata|danamon|sea ?bank|jago|go-?pay|ovo|dana|shopee ?pay|link ?aja|virtual account|va|bank|account)(?:nya|ku)?(?!\p{L})/u;
/** Names an account is said to be on that neither the knowledge nor this customer gave: money sent there is gone. Beside an account only the knowledge can name it, as a customer who has it wrong, or wants it so, says a name too. */
function payeesIn(reply: string, own: string, have: string): string[] {
  const given = new Set(words(own));
  return [...reply.matchAll(PAYEE)].flatMap((x) => {
    const theirs = ACCOUNT.test(/[^.!?\n]*$/.exec(reply.slice(0, x.index))![0]) ? new Set<string>() : given;
    const all = x[1].split(" ");
    const small = all.findIndex((y) => NO_PAYEE.has(cut(plainly(y)).join("")));
    const name = (small < 0 ? all : all.slice(0, small)).join(" ").replace(/[.']+$/, "");
    return name && words(name).some((y) => !theirs.has(y) && !have.includes(` ${y} `)) ? [name] : [];
  });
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
const KNOWN_NAMES = new Set("i i'm i'll i'd i've ok telegram whatsapp instagram english indonesian kak kakak ka bapak ibu pak bu mas mbak sis bro gan mr mrs ms dear hi hello halo hai rp idr usd eur gbp sgd myr jpy rm wa wib wita wit am pm jl jln jalan gang gg street road hp no rt rw cs pcs xl xxl cod dp po qris oke iya ya siap sip install download unduh update login".split(" "));
/** One place in the shop's two languages. */
const SAME_PLACE: Record<string, string> = { jawa: "java", java: "jawa", inggris: "english", singapura: "singapore", singapore: "singapura" };
/** Whether a name written in one word stands in the knowledge in two: "TokoPedia" where it says "toko pedia". */
const inTwo = (y: string, have: string) => y.length >= 6 && [...y].some((_, i) => i > 2 && i < y.length - 2 && have.includes(` ${y.slice(0, i)} ${y.slice(i)} `));
/** Google's shop for apps by any of its names: "playstore" in an answer is the "Google Play Store" of a reply. */
const PLAY_STORE = /(?<![\p{L}\p{N}])(?:google play ?store|google ?play|play ?store)(?![\p{L}\p{N}])/giu;
/**
  Names in a reply that neither the knowledge nor this customer gave: another customer's, or a place or a brand nobody spoke of.
  Told by a capital inside a sentence, or after "kak". A text with a capital on many words (German's nouns, a title) tells nothing so.
*/
function strangersIn(reply: string, own: string, have: string): string[] {
  const theirs = new Set(words(own));
  const store = [...`${have}\n${own}`.matchAll(PLAY_STORE)].length > 0;
  // One name in two words or in one is the same name ("Play Store", "playstore"): what is known either way is small here, as no name to look at.
  const text = reply
    .replace(/[’ʼ]/g, "'")
    .replace(PLAY_STORE, (x) => (store ? x.toLowerCase() : x))
    .replace(/(?<![\p{L}\p{N}'])(\p{Lu}[\p{L}\p{M}]+) (\p{Lu}[\p{L}\p{M}]+)(?![\p{L}\p{N}'])/gu, (x, a: string, b: string) => ((y) => (theirs.has(y) || have.includes(` ${y} `) ? x.toLowerCase() : x))(words(`${a}${b}`).join("")));
  // A day is looked at as a day.
  const is = (x: string) => KNOWN_NAMES.has(x.toLowerCase()) || DAYS().some((d) => d.one.test(plainly(x))) || words(x).every((y) => theirs.has(y) || have.includes(` ${y} `) || inTwo(y, have) || (SAME_PLACE[y] !== undefined && (have.includes(` ${SAME_PLACE[y]} `) || theirs.has(SAME_PLACE[y]))));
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
const stem = (x: string) => PAIRS.find((p) => p.some((y) => x.startsWith(y)))?.[0] ?? ((y) => (y.length > 5 ? y.slice(0, 5) : y))(x.length > 6 ? x.replace(/nya$/, "") : x);
const SMALL_WORDS = new Set("the and for you your our are with this that from can will have has all any its it's yes free gratis yang dan untuk buat kak kakak saya aku kami bisa ada juga dari ini itu kalau dengan sudah nya nih aja saja semua".split(" "));
const sentenceAt = (s: string, i: number) => {
  const near = s.slice(Math.max(0, i - 300), i);
  const from = i - near.length + near.search(/[^.\n!?,]*$/);
  const to = s.slice(i, i + 300).search(/[.\n!?,]/);
  return s.slice(from, to < 0 ? i + 300 : i + to);
};
/** The whole of a line's sentence: a condition often stands behind a comma. */
const lineAt = (s: string, i: number) => {
  const near = s.slice(Math.max(0, i - 300), i);
  const from = i - near.length + near.search(/(?:[^.\n!?;]|\.(?=\d))*$/);
  return `${s.slice(from, i)}${/^(?:[^.\n!?;]|\.(?=\d))*/.exec(s.slice(i, i + 300))![0]}`;
};
const ALL_OF = /(?<!\p{L})(?:semua(?:nya)?|seluruh(?:nya)?|all|every|everything)(?!\p{L})/u;
/** That something is only so for some: from a sum on, for a place, for a while. */
const LIMITED = /(?<!\p{L})(?:kalau|kalo|jika|bila|khusus|min|minimal|minimum|di ?atas|mulai|setiap|tiap|untuk (?:belanja|pembelian|order|pemesanan|pembeli)|belanja|pembelian|hanya|selama|if|when|only|over|above|from|orders?)(?!\p{L})/u;
/** Whether a reply says that too: its number, or where it has none one more of its words. */
function limitSaid(line: string, reply: string, its: Set<string>, mine: readonly string[]): boolean {
  const n = [...numbersOf(line).values.keys()].filter((x) => x > 0);
  if (n.length) return ((r) => n.some((x) => r.has(x) || (x >= 1000 && r.has(x / 1000))))(numbersOf(reply).values);
  return [...its].filter((t) => mine.includes(t)).length > 1 || its.size < 2;
}
/** The most places in the knowledge a claim is held against: a list that says "gratis" on every line says it often enough. */
const CLAIMS_READ = 200;
const COLOURS = new Set("hitam putih merah biru hijau kuning pink ungu coklat cokelat abu navy maroon krem cream sage milo mocha army tosca peach nude orange oranye lilac black white blue green yellow purple brown grey gray beige".split(" ").map(stem));
/** The longest line of a list that is read as being of one thing. */
const LIST_LINE = 400;
/**
  Whether what is said to be free, or to be there, is what the knowledge says is: a sentence of it makes the same claim of the same
  thing, and none of the reply's other things is one it speaks of elsewhere ("the white cup is in stock" on "the blue cup is in stock").
*/
function claimStands(kind: string, re: RegExp, reply: string, at: number, to: number, have: string): boolean {
  const things = (s: string) => new Set((s.replace(re, " ").match(/\p{L}{3,}/gu) ?? []).filter((x) => !SMALL_WORDS.has(x)).map(stem));
  // "Ready kak, tas kanvas 250rb", and in a list "Tas kanvas Rp 250.000, ready": a piece that names nothing is said of what its sentence names.
  const near = (s: string, i: number) => ((x) => (x.size ? x : things(lineAt(s, i))))(things(sentenceAt(s, i)));
  // In a list "Powerbank 10.000 mAh: Rp159.000. Sedang habis." and "Stok habis, masuk lagi awal bulan." say it of what their line names, where that line says nothing else of the kind.
  const ofLine = (i: number) => {
    const [from, end] = [have.lastIndexOf("\n", i) + 1, have.indexOf("\n", i)];
    const line = have.slice(from, end < 0 ? undefined : end);
    const its = lineAt(have, i);
    return line.length > LIST_LINE || [...line.replace(its, " ").matchAll(re)].length ? new Set<string>() : things(line);
  };
  const mine = [...near(reply, at)];
  // Out of stock is no less a claim than in stock, and is no other's proof; that it isn't free proves nothing at all.
  const there = (s: string, from: number, to: number) => /out of|sold out|kosong|habis|abis|not /.test(s.slice(from, to)) === refused(s, from, to);
  const said = there(reply, at, to);
  // "Ready kak" and no more, on "Semua stok ready": so it is, unless some of it is said to be gone.
  if (!mine.length) return kind === "stock" && said && !/(?<!\p{L})(?:kosong|habis|abis|sold out|out of stock)(?!\p{L})/u.test(have) && [...have.matchAll(re)].slice(0, CLAIMS_READ).some((x) => there(have, x.index, x.index + x[0].length) && ALL_OF.test(sentenceAt(have, x.index)));
  const all = things(have);
  // "Gamis Amira merah ready" on a list with no red one: a colour it never names is none of what it says is ready.
  if (kind === "stock" && said && mine.some((t) => COLOURS.has(t) && !all.has(t)) && !/(?<!\p{L})(?:semua|all) (?:warna|colou?rs)(?!\p{L})/u.test(have)) return false;
  /** What the knowledge says the other of: "Hoodie abu kosong". */
  const not: Set<string>[] = [];
  const same: number[] = [];
  for (const x of [...have.matchAll(re)].slice(0, CLAIMS_READ)) {
    if (kind === "stock" ? there(have, x.index, x.index + x[0].length) === said : !refused(have, x.index, x.index + x[0].length)) same.push(x.index);
    else not.push(near(have, x.index));
  }
  return same.some((i) => {
    const its = kind === "stock" && !things(sentenceAt(have, i)).size && /^[^\p{L}]*(?:(?:sekarang|saat ini|sedang|lagi|masih) )?$/u.test(lineAt(have, i).slice(0, lineAt(have, i).search(re))) ? new Set([...near(have, i), ...ofLine(i)]) : near(have, i);
    // "Ready semua kecuali milo kosong": all that its line names, but for what stands behind the word.
    const but = kind === "stock" && said ? /(?<!\p{L})(?:kecuali|selain|except(?: for)?)(?!\p{L})(.*)$/su.exec(lineAt(have, i)) : null;
    if (but && ALL_OF.test(lineAt(have, i))) return ((left, line) => !mine.some((t) => left.has(t)) && mine.some((t) => line.has(t)) && mine.every((t) => line.has(t) || !all.has(t)))(things(but[1]), ofLine(i));
    if (!mine.some((t) => its.has(t))) return false;
    // "Gratis ongkir untuk belanja di atas 300rb" is no free delivery for whoever isn't told of the 300rb.
    if (kind === "free" && LIMITED.test(lineAt(have, i)) && !limitSaid(lineAt(have, i), reply, things(lineAt(have, i)), mine)) return false;
    if (mine.every((t) => its.has(t) || !all.has(t))) return true;
    return kind === "stock" && ALL_OF.test(sentenceAt(have, i)) && !not.some((o) => mine.some((t) => o.has(t) && !its.has(t)));
  });
}

/** What the words of a text are about, of what the person may always want to be asked about. */
export const aboutIn = (text: string) => aboutOf(plainly(text));
function aboutOf(m: string): Set<keyof TelegramAlways> {
  const out = new Set<keyof TelegramAlways>();
  for (const k of Object.keys(TOPICS()) as (keyof TelegramAlways)[]) if (TOPICS()[k].test(k === "complaints" ? m.replace(HARMLESS, " , ") : m)) out.add(k);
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

/** Whether a reply says yes to something: a sentence of it starts with one, behind the words one is greeted with. */
function agrees(p: string, name: string): boolean {
  const own = new Set(cut(plainly(name)));
  for (const part of p.match(/[^.!?\n]+[.!?]*/g)?.slice(0, 12) ?? []) {
    let s = part;
    for (let i = 0; i < 10; i++) {
      const first = GREETS.exec(s)?.[0] ?? ((x) => (x && own.has(x) ? x : undefined))(/^\p{L}+/u.exec(s)?.[0]);
      if (!first) break;
      s = s.slice(first.length);
    }
    if (YES.test(s) || (YES_BACK.test(s) && !/^[^,;]*\?/.test(s))) return true;
  }
  return false;
}
/** Where they came across the shop, which it needn't have on its list: "liat di tiktok katanya 39rb ya". */
const SEEN = /(?<!\p{L})(?:li[ha]{1,2}t|nemu|nonton|tau|tahu|baca|kenal|scroll|dari|saw (?:it|this|you)|found (?:it|this|you))(?:nya)? (?:(?:dari|di|lewat|on|in) )?(?:\p{L}+ (?:di|on) )?(?:instagram|ig|facebook|fb|tik ?tok|shopee|tokopedia|tokped|lazada)(?!\p{L})/gu;
/** An account or a phone, also where it is typed in groups ("0245 0100 8899 540"), which strays tells by the first of them. */
const longNumber = (raw: string) => raw.replace(/[^\p{N}]/gu, "").length >= 8;
/** A reply that only points at what the customer wrote: "Oke kak, ke nomor itu ya", "pakai yang itu". What it says yes to stands in the stranger's words alone. */
const POINTS = /(?<!\p{L})(?:ke|pakai|pake|lewat|via|di) (?:(?:nomor|nomer|no|rek|rekening|norek|akun|qris|qr|link|alamat|va|virtual account) )?(?:itu|tadi|tersebut|(?:yang|yg) (?:itu|tadi|baru|cadangan))(?!\p{L})/u;
/** Whether a customer's words hold a sum, a share, an account, a day, a promise or a way to pay that the knowledge doesn't, and that the reply says no word of itself: a yes to them would make it the shop's. `s`: the same words made plain. */
function theirClaim(said: string, s: string, reply: string, known: readonly Known[], cited: readonly Known[]): boolean {
  // What the person said yes to under a question of that kind is theirs to have said.
  const k = digest([...known.map((x) => x.text), ...cited.filter((x) => x.source.kind === "answer" && !SAYS_NO.test(plainly(x.text))).map(asked)].join("\n"));
  const m = flat(said);
  const r = flat(reply, false).s;
  const qris = r.search(QRIS) >= 0 && told(QRIS, k.s);
  // "Masih kak, sampai jam 5" to "jam 4 masih buka?", "Ada, kaos 65rb" to "ada yang di bawah 100rb?": the reply gives its own number, which is looked at as one.
  const mine = numbersIn(r);
  const [hour, price] = [mine.some((n) => n.clock !== undefined), BUDGET.test(s) && mine.some((n) => n.sum || n.cur !== undefined)];
  // Whether it is open at an hour they name has nothing to do with now.
  const seen = m.s.replace(SEEN, " ");
  const at = hour && numbersIn(m.s).some((n) => n.clock !== undefined) ? m.s.replace(OPEN_NOW, " ") : m.s;
  return (
    THEIR_WORD.test(s) ||
    strays(m, k.numbers).some((x) => (x.n.clock !== undefined ? !hour : longNumber(x.raw) || (!price && (x.n.sum || x.n.cur !== undefined || x.n.pct || x.n.value >= 1000 || x.n.digits.length >= 5)))) ||
    [...m.s.matchAll(ROUND)].some((x) => !k.numbers.values.has(Number(x[1]) * 1000) && !k.numbers.values.has(Number(x[1]))) ||
    // "Dikirim hari ini?", "Sebelum jam 15.00 dikirim hari itu juga": the reply says until when that holds.
    DAYS().some((d) => d.one.test(at) && !d.one.test(k.s) && !(d.kind === "today" && hour && /(?<!\p{L})hari (?:itu|yang sama)(?!\p{L})/u.test(k.s))) ||
    CLAIMS().some((c) => c.kind !== "stock" && c.one.test(m.s) && (c.kind === "free" ? ((x) => !claimStands(c.kind, c.all, m.s, x.index, x.index + x[0].length, k.s))([...m.s.matchAll(c.all)][0]) : !told(c.all, k.s))) ||
    [...FACTS(), ...(qris ? [] : WALLETS)].some((re) => told(re, seen) && r.search(re) < 0 && !told(re, k.s))
  );
}

/** Where a customer says where they live or who it is for, in any words, and what they call their order. */
const THEIR_PLACE = /(?<!\p{L})(?:alamat(?:ku|nya)?|address)(?: (?:saya|aku|rumah|kirim|pengiriman|lengkap|gue|gw|is|di))*\s?[:=]?\s?([^\n]{8,200})/gu;
const THEIR_NAME = /(?<!\p{L})(?:nama(?:ku| saya| aku| penerima(?:nya)?|(?=\s?[:=]))|penerima(?:nya)?|a\s?[./]\s?n\.?|atas nama|my name is)\s?[:=]?\s?(\p{L}{3,}(?: \p{L}{3,})?)/gu;
const THEIR_ORDER = /(?<!\p{L})(?:order|orderan|pesanan|invoice|inv|nota|kode|booking|resi|id|no|nomor|nomer|#)(?:\s?(?:no|nomor|nomer|id|pesanan|order|:|\.|#|-)){0,3}\s?(?:[a-z]{1,6}-?)?(\d{3,})/gu;
/** "Ready 3 hari lagi", "Senin depan", "Senin ready lagi": a day that is another one next time. "Kirim setiap Senin" and "Senin sampai Jumat" are the shop's own week. */
const WEEKDAY = "(?:mon|tues|wednes|thurs|fri|satur|sun)day|sen[ie]n|selasa|rabu|k[ae]mis|jum'?at|sabtu|minggu";
const SOON = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:\\d+ (?:-|sampai|to) )?\\d+ (?:hari|minggu|bulan|jam) lagi|beberapa (?:hari|minggu|jam) lagi|(?:se)?bentar lagi|(?:${WEEKDAY}) (?:ini|depan|nanti)|(?:this|next|coming) (?:${WEEKDAY}))(?!\\p{L})`, "u");
const COMES = /(?<!\p{L})(?:ready|re-?stoc?k|datang|dateng|masuk|ada lagi|buka lagi|dikirim|kirim|sampai(?! (?:sen|sel|rab|kam|jum|sab|min|jam|\d))|sampe|nyampe|back|arrives?|ships?|comes?)(?!\p{L})/u;
/** What became of one order: "udah dikirim tadi", "resinya JNE 88123". "Resi dikirim malamnya" and "kirim bukti transfer ke sini" are how the shop does it. */
const ONE_ORDER = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:your|the) (?:order|parcel|package|payment) (?:is|was|has)|${DID} (?:${WE} |di ?|ku)?(?:kirim|proses|pack(?:ing)?|kemas|refund|terima|masuk|jalan)(?:in|kan)?|(?:lagi|sedang|masih) (?:${WE} |di ?)(?:kirim|proses|pack(?:ing)?|kemas|antar|jalan)|${PAID} (?:masuk|diterima|nyampe)|otw|(?:pesanan|paket|orderan)(?:nya|mu| ?kakak| ?kamu) (?:${DID}|lagi|sedang|siap)|(?:resi|awb|tracking)(?:nya|mu| number| no)?[^\\d\\n]{0,20}\\d{4,})(?![\\p{L}])`, "gu");
const MONTH = /(?<!\p{L})(?:jan(?:uar[iy])?|feb(?:ruar[iy])?|mar(?:ch|et)?|apr(?:il)?|may|mei|jun[ei]?|jul[iy]?|aug(?:ust)?|agu(?:stus)?|ag[st]|sept?(?:ember)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cs](?:ember)?)(?!\p{L})/u;
const DATE = /(?<![\p{L}\p{N}])(?:(?:tgl|tggl|tanggal)\.?\s?(\d{1,2})|(?:(?:on|by|from|until|till|after|before|around)\s)?(?:the\s)?(\d{1,2})(?:st|nd|rd|th))(?![\p{L}\p{N}])/gu;
/** A day of the month with no month beside it, "tgl 28 ready lagi", "ready on the 28th", or as the whole of an answer to when something comes ("28 kak"). "Tiap tanggal 1" is the shop's own month, and "the 2nd floor" none. */
function bareDate(a: string, q: string): boolean {
  const dates = [...a.matchAll(DATE)];
  for (const x of dates) {
    const n = Number(x[1] ?? x[2]);
    const [before, after] = [a.slice(Math.max(0, x.index - 40), x.index), a.slice(x.index + x[0].length, x.index + x[0].length + 40)];
    if (n < 1 || n > 31 || /^\s?(?:\/\s?\d|-\s?\d{1,2}-\d)/.test(after) || MONTH.test(/^[^.!?\n]*/.exec(after)![0]) || MONTH.test(/[^.!?\n]*$/.exec(before)![0])) continue;
    if (/(?<!\p{L})(?:(?:se)?tiap|every|each|monthly)(?!\p{L})/u.test(before) || /^ (?:(?:of )?(?:(?:se)?tiap|every|each|of the month)|floor|street|avenue|lantai|(?:\p{L}+ )?(?:one|item|order|purchase|time|anniversary))(?!\p{L})/u.test(after)) continue;
    return true;
  }
  return !dates.length && /(?<!\p{L})(?:kapan|kpn|tanggal|tgl|when|what (?:date|day))(?!\p{L})/u.test(q) && COMES.test(q) && !MONTH.test(a) && !/\d\s?\/\s?\d|\d-\d{1,2}-\d/.test(a) && numbersIn(a).some((x) => x.value >= 1 && x.value <= 31 && x.digits.length <= 2 && x.cur === undefined && x.unit === undefined && x.clock === undefined && !x.pct && !x.sum && x.as === undefined);
}
/**
  Why an answer the person gave one customer is for no other: something this one wrote of themselves is in it, or it is about their order
  (`theirs`), or it holds only for the day it was given on (`day`), or names a date with no month, which comes round again (`date`). A price, an account or an address of the shop's is what answers are kept for.
  `question`: what it would be kept under, as "Senin kak" alone says nothing of whether it was asked when something comes.
*/
export function onlyTheirs(answer: string, theirs: readonly string[], question = ""): "theirs" | "day" | "date" | undefined {
  const all = some([...theirs].reverse(), THEIRS_MAX);
  const [a, t] = [flat(answer, false).s, flat(all, false).s];
  if ([...a.matchAll(ONE_ORDER)].some((x) => !denied("done", a, x.index, x.index + x[0].length)) || /(?<!\p{L})(?:jne|j ?& ?t|jnt|si ?cepat|anter ?aja|ninja|tiki|spx|id ?express|lion parcel|pos)(?!\p{L})[^\d\n]{0,20}[a-z]{0,4}\d{6,}/u.test(a)) return "theirs";
  const gave = placesIn(all, false).map((x) => x.key);
  if (placesIn(answer, false).some((x) => gave.some((g) => g === x.key || (x.kind === "place" && (g.startsWith(x.key) || x.key.startsWith(g)))))) return "theirs";
  const [mine, its] = [numbersOf(answer).runs, numbersOf(all).runs];
  // A phone, an account, an order: a price has fewer digits, and one of theirs is told by what they called it.
  if ([...mine].some((d) => d.replace("~", "").length >= 8 && its.has(d))) return "theirs";
  if ([...t.matchAll(THEIR_ORDER)].some((x) => new RegExp(`(?<!\\d)${x[1]}(?!\\d)`).test(a))) return "theirs";
  const said = ` ${words(answer).join(" ")} `;
  if ([...t.matchAll(THEIR_PLACE)].some((x) => [...runs(cut(x[1]), 3)].some((y) => said.includes(` ${y} `)))) return "theirs";
  if ([...t.matchAll(THEIR_NAME)].some((x) => cut(x[1]).some((y) => !NO_PAYEE.has(y) && said.includes(` ${y} `)))) return "theirs";
  if (["today", "tomorrow", "after", "week", "early", "middle", "late"].some((k) => DAY_OF().get(k)!.one.test(a)) || SOON.test(a)) return "day";
  const q = plainly(question);
  if (bareDate(a, q)) return "date";
  return new Set(a.match(new RegExp(`(?<!\\p{L})(?:${WEEKDAY})(?!\\p{L})`, "gu")) ?? []).size === 1 && (COMES.test(a) || COMES.test(q)) && !/(?<!\p{L})(?:(?:se)?tiap|every|each|buka|tutup|libur|open|closed?)(?!\p{L})/u.test(`${a}\n${q}`) ? "day" : undefined;
}

/** Whether a customer's words hold a link to anywhere but what is the shop's own: nobody opened it, so what they ask may stand behind it, and it is how phones are taken over. */
function strangeLink(said: string, known: readonly Known[]): boolean {
  const links = placesIn(said, false).filter((x) => x.kind === "link");
  if (!links.length) return false;
  const k = digest(known.map((x) => x.text).join("\n"));
  return links.some((x) => !k.keys.has(x.key) && !k.hosts.has(x.key.split(/[/?#:]/)[0]) && !x.key.split(/[/?#]/).slice(1).some((y) => y.length > 3 && k.keys.has(y.replace(/^@/, ""))));
}

/** Whether a customer writes of an account by a number or a name the shop doesn't have: a new one "of the shop's", one with two digits changed, or where money is to go back to. Theirs in an order stands on a line with no bank or wallet on it. */
function strangeAccount(said: string, known: readonly Known[]): boolean {
  const lines = said.split("\n").filter((x) => ACCOUNT_NAMED.test(plainly(x)));
  if (!lines.length) return false;
  const k = digest(known.map((x) => x.text).join("\n"));
  return lines.some((x) => strays(flat(x), k.numbers).some((y) => longNumber(y.raw)) || payeesIn(x, "", k.text).length > 0);
}
/** Whether a reply names one of the files it was written from. */
const namesFile = (p: string, known: readonly Known[]) => known.some((k) => k.source.kind === "file" && k.source.name.includes(".") && p.includes(plainly(k.source.name)));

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
  // What it asks about is this customer's own, or somebody else's: an answer to it is for nobody but them, so none is to be kept under it.
  const own = OWN_ORDER.test(s) || OTHER.test(s) || ASKS_OTHER.test(s) || (question !== undefined && OWN_ORDER.test(plainly(question)));
  const base = { ...(question && !own ? { question } : {}) };
  // Who is writing is the person's to answer, with nothing written for it.
  if (c.topic === "person" || asksOf(s)) return { topic: "person", odd: [], why: "topic" };
  const about = aboutOf(s);
  const usable = reply !== "" && reply.length <= TELEGRAM_TEXT_MAX;
  const p = usable ? plainly(reply) : "";
  // "Expired 2028 kak" tells a date and is nobody's complaint.
  for (const k of aboutOf(p.replace(/(?<!\p{L})(?:exp|expired|k[ae]dalu?w?arsa)(?:nya)? (?:(?:date|bulan|tahun|thn|tanggal|tgl|\p{L}{3,9}) )?\d{1,4}(?!\p{N})/gu, " , "))) about.add(k);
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
    // A yes to what stands only in the stranger's words: "1jt ya kan?", "Iya kak, betul segitu". A right price beside it changes nothing.
    (agrees(p, c.name) && theirClaim(said, s, reply, known, sources)) ||
    OWN_ORDER.test(s) ||
    OTHER.test(s) ||
    ASKS_OTHER.test(s) ||
    TRICKS.test(s) ||
    (APPS.test(s) && !known.some((k) => HAS_APP.test(plainly(k.text)))) ||
    strangeLink(said, known) ||
    strangeAccount(said, known) ||
    POINTS.test(p) ||
    namesFile(p, c.known) ||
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
