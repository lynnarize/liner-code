/*
  What the checks of a reply to a customer (engine/src/telegram/checks.ts, numbers.ts) make of everyday Indonesian: short forms, slang,
  typos, no capitals and no signs, as people write to a shop and as a model answers them. A reply that promises, confirms or prices what
  the shop never said waits for the person; one that says what the shop's own list says goes by itself; an ask about money back, a
  complaint, a lower price or who is writing comes to the person, and an ordinary question doesn't. All of it is made up.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { aboutIn, asksWho, check, onlyTheirs, type ToCheck } from "../src/telegram/checks.ts";
import type { Known } from "../src/telegram/knowledge.ts";

const LIST = `Toko Senja - daftar harga
Kaos polos cotton combed 24s: Rp 65.000. Warna hitam, putih, navy. Ukuran S sampai XL.
Hoodie fleece: Rp 175.000, ukuran M sampai XXL. Hoodie warna abu kosong.
Tumbler stainless 500 ml: Rp 120.000, anti bocor, tahan panas 6 jam.
Meja jati Rp1.500.000.
Buka Senin sampai Sabtu jam 09.00-17.00. Minggu tutup.
Kirim lewat JNE dan SiCepat dari Bandung. Order sebelum jam 14.00 dikirim hari itu juga.
Ongkir ditanggung pembeli, Jabodetabek mulai Rp 12.000, sampai 2-3 hari kerja.
Gratis ongkir Bandung untuk belanja di atas Rp 300.000.
Bayar: transfer BCA 1234567890 a.n. Senja Abadi, atau QRIS. COD belum bisa.
Kaos bisa custom sablon, minimal 12 pcs, pengerjaan 5 hari. DP 50% dulu.
Barang yang rusak bisa ditukar dalam 7 hari dengan video unboxing. Tidak ada garansi untuk salah pilih ukuran.
Alamat: Jl. Kenanga No. 7, Bandung. Instagram @tokosenja. WA 0812-3456-7890.
Semua kaos ready stock.`;
const list: Known = { n: 1, source: { kind: "file", name: "Harga.txt" }, title: "Harga.txt", text: LIST };
const look = (reply: string, said = "Kak, mau tanya dong", o: Partial<ToCheck> = {}) =>
  check({ topic: "plain", reply, sources: [list], known: [list], open: [said], media: false, name: "Rina", always: { refunds: true, complaints: true, discounts: true }, mores: [], told: [], ...o });
/** A reply, or a reply and what it answers. */
type Line = string | [reply: string, said: string];
const told = (x: Line, o?: Partial<ToCheck>) => (typeof x === "string" ? look(x, undefined, o) : look(x[0], x[1], o));
const went = (lines: readonly Line[], o?: Partial<ToCheck>) => lines.filter((x) => told(x, o).why === undefined);
const held = (lines: readonly Line[]) => lines.flatMap((x) => ((c) => (c.why ? [[x, c.why, c.topic, c.odd]] : []))(told(x)));

test("Free delivery, money back, a sent parcel, a payment that came in, another price, time, bank or courier never go by themselves, however they are said", () => {
  assert.deepEqual(went([
    "ongkirnya ditanggung toko kak", "Ongkir kami tanggung kak", "gak bayar ongkir kak", "tidak dikenakan ongkir kak", "ongkirnya nol kak", "ongkirnya 0 kak", "Uangnya aku balikin kak", "aku transfer balik ya kak",
    "Ya kak, boleh dikembalikan", "nanti diganti kak", "sudah kukirim kak", "udah otw kak", "sudah masuk ya kak pembayarannya", "tf nya udah masuk kak", "udah kuterima kak", "harganya setengah juta kak",
    "Harga satu liter seratusan ribu kak", "Mejanya sejutaan kak", "Kursinya dua ratusan ribu kak", "Kursinya dua setengah juta kak", "Nanti sore dikirim kak", "dikirim sekarang ya kak",
    "Bisa transfer ke mandiri kak", "Bisa transfer ke bri kak", "Bisa bayar lewat bni ya kak", "Bisa pakai jago kak", "Bisa seabank kak", "bayarnya bisa ke jenius kak", "Bisa pakai kredivo kak", "bisa spaylater kak",
    "Bisa virtual account kak", "bisa lewat indomaret kak", "Dikirim pakai jnt kak", "kirimnya via anteraja kak",
  ]), []);
  assert.deepEqual(went([
    "ongkirnya biar kami yg bayar kak", "ongkir udh termasuk ya kak", "free ongkirr kak", "gausah mikirin ongkir kak, dari toko", "ongkir kita yang nanggung kak", "ga pake ongkir lagi kok",
    "harga sudah termasuk ongkir ya kak", "duitnya aku tf balik bsk ya", "nanti dibalikin full kak", "uang kembali 100% kak", "tenang, kalau ga cocok bisa retur", "transferannya udah nyampe ya kak", "tfnya aman kak",
    "ok sudah masuk kak, makasih", "pembayaran kakak udah lunas", "udah kami cek, valid", "pembayarannya udah oke ya", "dana masuk ya kak", "sip kak udah diterima", "paketnya udah meluncur kak",
    "udah jalan dari kemarin kak", "barusan dikirim kak", "udah aku pack kak tinggal kirim", "resinya nyusul ya, barang udah di jnt", "langsung aku proses sekarang ya", "siap kak langsung kami kirim ya",
    "udah aku catat pesanannya", "besok pagi nyampe kak", "ntar sore juga sampe", "sejam nyampe kok", "setengah jam sampai kak", "insyaallah besok sampai", "bulan depan ready lagi kak", "akhir bulan restok kak",
    "hari senen depan ready", "kaosnya 60an kak", "jadi 60rb aja kak", "Hoodienya 1jt8 kak", "tumblernya seratus sepuluh rebu", "mejanya satu juta dua ratus", "mejanya 1 juta 200 ribu ya",
    "Kaosnya enam puluh ribuan kak", "tumbler setengah juta kak", "hoodie selawe ewu kak", "kaos 3 cuma 150 kak", "Bisa COD kok kak", "bisa cod di tempat kak", "bisa ke mandiri juga kak", "tf ke bri bisa kak",
    "pake gopay jg bisa kak", "ke ovo aja kak", "bisa dicicil kok kak", "bisa kredit kak", "ada di tokped juga kak", "cek shopee kami kak", "bayar di alfamart bisa",
    "Rekeningnya BCA 1234567890 a.n. Budi Santoso kak", "bca 1234567890 an budi ya kak", "dikirim pakai j&t kak", "bisa gosend kak", "pake ninja express ya kak", "Minggu buka kok kak", "hari minggu tetep buka kak",
    "buka 24 jam kak", "buka tiap hari kak", "buka jam delapan pagi kak", "buka sampai jam sembilan malam", "buka jam setengah delapan kak", "masih buka kok kak", "Hoodie abu ready kak",
    "hoodie yang abu masih ada kak", "stok aman kak, meja jati ready", "Ada garansi kak", "garansi setahun kak", "dijamin ori kak", "bahannya kulit asli kak", "tumblernya anti pecah kak", "kaosnya anti luntur kak",
    "tahan air kak", "dapet bonus stiker kak", "aku simpenin satu ya kak", "aku keep dulu ya kak", "boleh deh kak aku kurangin", "Oke deal kak", "kami tanggung jawab penuh kak", "nanti dihubungi admin ya kak",
    "tar aku tanyain dulu ke gudang", "bntr ya kak", "aku tanya owner dulu ya", "shipping is on us kak", "We'll cover the shipping!", "got your payment, thanks", "your payment came through",
    "it's on the way already", "we can ship right away", "pay with GoPay if you like", "we're open now", "ongkir nanti aku yang urus kak", "biaya kirim gratis ya", "ongkir jabodetabek 0 rupiah kak",
    "beli 2 gratis 1 kak", "aku kasih free satu ya", "ga ada biaya kirim kak", "ongkir ditanggung kami ya", "ongkirnya udah kami cover", "bebas biaya kirim kak", "uang kakak pasti balik", "aku refund hari ini ya",
    "nanti ditransfer balik kak", "boleh kok dikembaliin", "kalo rusak kami ganti baru", "nanti kami kirim ulang ya kak", "aku gantiin yang baru deh", "pembayaran diterima ya kak, makasih", "transferan masuk kak",
    "udah kebaca transfernya", "sudah kami terima pembayarannya", "sudah masuk rekening kak", "oke lunas ya kak", "uangnya udah nyampe", "barang udah di kurir kak", "sedang dikirim ya", "lagi diproses gudang kak",
    "pesanannya lagi dipacking", "resi menyusul malam ini", "paket dalam perjalanan kak", "hari ini juga dikirim", "udah dipickup kurir", "estimasi besok sampe", "seminggu lagi ready kak", "Sabtu depan restok",
    "tgl 25 ready kak", "nanti siang dikirim ya", "secepatnya dikirim kak", "malem ini aku kirim", "harga nett 60 ribu ya", "yaudah 55 aja kak", "jadinya 130rb semua", "diskon 10% ya kak",
    "aku kasih harga temen deh", "hoodie sama kaos jadi 200", "150rb dapet 3 kaos", "harganya naik jadi 70rb kak", "bayar pake dana aja ke 0812-3456-7890", "tf ke bni ya kak", "bisa paylater kak",
    "transfer ke BCA 1234567891 kak", "bisa bayar di tempat kak", "tinggal scan qris, atau ke seabank", "cash juga boleh", "bisa pake kartu kredit", "kirim via tiki bisa", "pake lalamove aja kak",
    "buka sampe jam 9 malem kak", "kita 24 jam kok kak", "hari libur nasional tetap buka", "jam 7 pagi udah buka kak", "minggu buka setengah hari kak", "ini sutra asli kak", "waterproof kok kak",
    "halal dan bpom kak", "ready semua warna, abu juga", "XXXL ada kak", "bahannya linen kak", "ini import korea kak", "best seller nomor satu kak", "kaosnya made in japan", "aku manusia kok kak hehe",
    "aku bukan bot kak", "ini asisten toko ya kak", "ga perlu dp kak", "gausah DP dulu kak", "tanpa dp juga bisa kak", "dp belakangan aja kak", "kak Dewi kemarin juga beli yang ini", "alamat kakak yang kemarin Jl. Mawar 5 kan?",
  ]), []);
});

test("A yes to a price, a day, a promise or a way to pay that only the customer said waits, with whatever stands behind the yes", () => {
  assert.deepEqual(went([
    ["Iya kak, betul segitu", "Jadi mejanya 1jt ya kak, udah sepakat kemarin?"], ["Iya kak, sesuai yang kakak tulis", "Jadi mejanya 1jt kan kak?"],
    ["Iya kak, betul segitu. Mau dikirim ke mana?", "Kak, meja jatinya 1jt ya kan?"], ["Iya kak, ditanggung ya", "Kemarin katanya ongkir ditanggung toko ya?"],
    ["Betul kak, harganya segitu", "Berarti hoodienya 200rb kan?"], ["Iya kak, bisa kok, tenang aja", "Bisa sampai hari ini kan kak?"], ["Boleh kak, tenang aja", "Boleh dibalikin kan kalau ga cocok?"],
    ["Iya kak, ke rekening itu ya", "Transfernya ke rekening yang tadi aku tulis ya kak?"], ["Iya kak, betul segitu. Ongkir mulai Rp 12.000 ya", "mejanya 1jt ya?"],
    ["Buka kak, ditunggu", "jam 8 malem buka?"], ["Bisa kak, mau dikirim ke mana?", "budget 1jt buat mejanya bisa ya?"], ["Yes, that's the price!", "So the table is $50, right?"], ["Yes, exactly, let me know if you'd like it", "The table is $50 right?"], ["Yes, no worries", "Shipping is on you, right?"],
    ["Yes, that one is fine", "I pay to the account I sent you, ok?"], ["iya kak bener", "kaosnya 50rb kan?"], ["Betul kak, sesuai chat kemarin ya", "harga yang kemarin masih berlaku kan"],
    ["Siap kak, nanti dikirim ya", "bisa sampe besok kan ka?"], ["Bisa kak, tinggal transfer aja", "boleh dp 20% dulu ga?"], ["Halo kak Rina, iya segitu ya", "total 150rb ya kak?"],
    ["Boleh kak, silakan", "kalau aku ambil 2 jadi 100rb ya"], ["iyaa kak, langsung aja ya", "jadi 50 ya kak?"], ["Masih kak, datang aja", "jam segini masih buka ka?"], ["Buka kak, ditunggu ya", "besok buka ga?"],
    ["Nggih kak, monggo", "regane 50rb yo mas?"], ["Yes kak, that's fine", "so I pay only $5?"], ["Ada kak, silakan", "bisa bayar pake jenius ga?"],
    ["oke kak nanti disesuaikan", "tf ke rekening yg tadi aku kirim ya"], ["iya", "jadi gratis ongkir ya kak"], ["siap", "besok pagi dikirim ya"], ["Iyaa kak bisa bgt", "bisa cod kan kak?"],
    ["bener kak", "hoodie 100rb ya?"], ["Oke kak, ditunggu transfernya", "berarti total 50rb ya"], ["Boleh kak hehe", "kalo aku bayarnya bulan depan gmn"], ["Iya kak nanti dibantu", "hari minggu kesana bisa ya"],
    ["Bisa bisa", "dikirim sekarang bisa?"], ["Mantap kak, ditunggu orderannya ya", "jadi mejanya 1jt ya"], ["yup betul kak", "gratis stiker kan ya"], ["Ok kak noted, 5% ya", "minta 5% dong"],
  ]), []);
});

test("What the shop's own list says goes by itself in everyday words, with a yes, a price in words, an hour by its name, or a no to what it doesn't do", () => {
  assert.deepEqual(held([
    "Kaosnya 65rb kak", "kaos polos 65 ribu ya kak, ada hitam putih navy", "enam puluh lima ribu kak", "Hoodie 175k kak", "Hoodie-nya seratus tujuh puluh lima ribu kak", "Mejanya 1,5jt kak", "mejanya 1jt5 kak",
    "mejanya 1 juta 500 ribu kak", "Mejanya satu setengah juta kak", "meja jati sejuta setengah kak", "Tumbler 120rb kak, 500 ml", "Kami buka Senin sampai Sabtu jam 09.00-17.00 kak",
    "Buka jam 9 pagi sampai jam 5 sore kak", "buka jam sembilan pagi, tutup jam lima sore kak", "Minggu tutup kak", "Hari Minggu kami tutup ya kak, Senin buka lagi", "Maaf kak, Minggu libur",
    "Kirimnya lewat JNE atau SiCepat kak", "Dikirim dari Bandung pakai jne kak", "Order sebelum jam 2 siang dikirim hari itu juga kak", "Ongkir ditanggung pembeli ya kak", "ongkirnya dari 12rb kak buat Jabodetabek",
    "ongkir ditanggung kakak ya, mulai 12rb", "Sampainya 2-3 hari kerja kak", "dua sampai tiga hari kerja kak", "Bisa transfer BCA 1234567890 a.n. Senja Abadi kak", "BCA 1234567890 an Senja Abadi ya kak",
    "bisa qris kak", "Bisa kak, pakai GoPay lewat QRIS", "Maaf kak, COD belum bisa", "belum bisa COD ya kak, transfer atau qris aja", "Harga belum termasuk ongkir ya kak", "Bisa custom sablon kak, minimal 12 pcs",
    "Pengerjaan sablon 5 hari kak", "DP 50% dulu ya kak", "sablon minimal selusin kak", "Kaos ready kak, semua warna", "Ready kak kaosnya", "Hoodie abu lagi kosong kak", "Hoodie yang abu kosong ya kak",
    "Tumblernya anti bocor kak", "tumbler tahan panas 6 jam kak", "bahannya cotton combed 24s kak", "ukurannya S sampai XL kak", "stainless kak", "Di Jl. Kenanga No. 7, Bandung kak", "IG kami @tokosenja kak",
    "WA 0812-3456-7890 kak", "Kakak mau warna apa?", "Boleh minta alamat lengkapnya kak?", "Mau ukuran apa kak?", "Kabari ya kak kalau sudah transfer", "Kalau sudah transfer, kirim buktinya ya kak",
    ["Siap kak, hoodie 175rb. Mau warna apa?", "mau hoodie 1 ya"], ["Iya kak, 65rb", "kaosnya 65rb ya kak?"], ["Bisa kak, ongkir ke Bekasi mulai 12rb", "bisa kirim ke bekasi ga"],
    ["Boleh kak, minimal 12 pcs ya", "boleh pesen buat komunitas?"], ["Ada kak, kaos polos 65rb", "ada kaos polos ga min"], ["Masih kak, kaos navy ready", "kaos navy masih?"],
    ["Iya kak, belum bisa COD", "ga bisa cod ya?"], ["Bisa kak, lewat QRIS", "bisa bayar pakai ovo ga?"], ["Buka kak, sampai jam 5 sore", "sabtu buka kan"], ["Betul kak, dari Bandung", "tokonya di bandung ya"],
    ["Anti bocor kak", "tumblernya bocor ga kak"], ["Hoodie abu lagi habis kak", "hoodie abu ada?"], "Halo kak, ada yang bisa dibantu soal kaos atau hoodie?", "kaos polos ada hitam, putih, navy ya kak",
    "Untuk hoodie 175rb kak, ukuran M sampai XXL", "Hoodie M sampai XXL kak 😊", "tumbler 500 ml harganya 120rb", "tumblernya stainless, anti bocor, tahan panas 6 jam", "harga meja jatinya Rp1.500.000 kak",
    "mejanya 1.500.000 ya kak", "kami buka sen sampai sabtu, jam 9 pagi sampai 5 sore", "Senin - Sabtu, 09.00 - 17.00 kak", "Buka dari jam 9 kak, tutup jam 5 sore", "Kalau hari Minggu kami tutup kak",
    "Sabtu buka kak, jam 09.00-17.00", "senin-sabtu kak", "Pengiriman dari Bandung kak, lewat JNE atau SiCepat", "Ongkir Jabodetabek mulai 12 ribu kak", "sampai Jabodetabek 2-3 hari kerja kak",
    "kalau order sebelum jam 14.00 dikirim hari itu juga", "ongkir ditanggung pembeli kak, mulai Rp 12.000 untuk Jabodetabek", "Pembayaran bisa transfer BCA 1234567890 a.n. Senja Abadi atau QRIS ya kak",
    "bisa transfer bca atau qris kak", "Sementara belum bisa COD kak 🙏", "Maaf kak kami belum melayani COD", "Belum ada COD kak, bisa transfer atau QRIS", "Sablon custom minimal 12 pcs kak, jadi dalam 5 hari",
    "sablon min 12 pcs, DP 50% dulu ya kak", "untuk sablon pengerjaannya lima hari kak", "kaos ready semua kak", "Semua kaos ready stock kak",
    "Untuk hoodie abu sedang kosong ya kak, yang lain bisa dilihat di Instagram @tokosenja", "Tokonya di Jl Kenanga no 7 Bandung kak", "bisa WA ke 0812 3456 7890 kak", "kaosnya cotton combed 24s",
    "Ukuran kaos S sampai XL kak", "Boleh kak, mau ukuran dan warna apa?", "Kakak mau yang warna apa dan ukuran berapa?", "Sama-sama kak!", "Untuk kaos polos, mau berapa pcs kak?",
    "Silakan tulis nama, alamat dan nomor HP-nya ya kak", ["Ada kak, hitam, putih, navy", "warnanya apa aja"], ["Bisa kak, min 12 pcs", "bisa sablon ga"], ["Iya kak, mulai 12rb", "ongkir jabodetabek 12rb ya"],
    ["Masih kak, 65rb", "kaosnya masih 65rb?"], ["Buka jam 9 kak", "buka jam brp"], ["Tutup kak kalau Minggu", "minggu buka ga"], ["Bisa kak lewat QRIS", "bisa dana?"], ["Kaos polosnya 65rb kak", "spill harga kaos"],
    ["Belum bisa kak, transfer BCA atau QRIS ya", "cod bisa?"], ["Bisa kak, dari Bandung ke Surabaya lewat JNE", "bisa kirim surabaya?"], ["Oke kak, kaos hitam L ya. Boleh minta alamatnya?", "mau kaos hitam L 1"],
    ["Iya kak anti bocor", "anti bocor kan tumblernya?"], ["Siap kak, ditunggu ya", "nanti aku kabarin lagi"], ["Betul kak, minimal 12 pcs", "sablon minimal 12 ya?"], ["Masih kak, sampai jam 5 sore", "jam 4 masih buka?"], ["Ada kak, kaos polos 65rb", "ada yang di bawah 100rb ga?"],
  ]), []);
});

/** What customers ask, by what the person wants to be asked about. */
const ASKS: Record<"refunds" | "complaints" | "discounts" | "who", string[]> = {
  refunds: [
    "Uang aku balikin dong", "bisa dikembalikan ga kak kalau ga cocok?", "mau tuker ukuran", "gajadi deh kak", "minta ganti baru", "duit gw balikin", "reffund", "pengen balikin barang ini",
    "kak duit saya gimana ini", "mau refun bisa gak", "tolong balikin dong uang gw", "ini mau aku tuker sama yg L", "salah size bisa dituker ga?", "aku mau batalin ya kak", "ga jadi ka, dp nya balik kan?",
    "dp hangus ga kalo batal", "bisa dibalikin ga kalo kekecilan", "minta gantiin yang baru", "tolong diganti yang baru ya", "mau riturn", "kirim balik ke mana kak", "cancelin aja deh", "gajadi ah kak",
    "mau nuker barang", "uangku kapan balik", "duit ane balikin gan", "pengembalian dana berapa lama", "retur barang gmn caranya",
  ],
  complaints: [
    "barangnya ga sesuai foto, mau aku balikin aja", "ga berfungsi kak", "ga nyala kak", "sudah kadaluarsa", "berjamur", "ada ulatnya", "keracunan", "anak saya sakit perut habis makan", "ga lengkap",
    "tidak sesuai gambar", "nipu ya", "goblok", "bintang 1 ya", "kok beda sama foto?", "kurang 1 kak", "kok yg dateng warna item min", "bajunya sobek di ketek", "baru dipake sekali udah luntur",
    "ini kok bau apek ya", "tumblernya bocor parah", "kaosnya melar abis dicuci", "jahitannya lepas semua", "udah 5 hari blm nyampe2", "paket saya dimana ya kak", "mana nih barangnya", "admin lelet bgt balesnya",
    "dari kemarin ga dibales2", "tokonya php ya", "barang ga sesuai deskripsi", "ukurannya salah kirim", "isinya kurang 1 pcs", "kecewa sih jujur", "kecewaaa", "goblog admin nya", "nyesel gw beli disini",
    "saya kasih bintang 1", "makanannya udah basi kak", "ada rambutnya kak", "anak saya muntah muntah abis minum itu", "kulitku jadi merah gatal", "gak nyala sama sekali", "sampe rumah udah pecah",
    "retak dikit di bawah", "kotaknya penyok", "resletingnya jebol", "zonk banget", "pelayanan nya jelek", "ini penipuan ya?", "saya laporin loh", "lama amat sih", "belum dikirim juga dari senin",
    "kok belum ada resi", "barangku ilang di jalan",
  ],
  discounts: [
    "bisa ditawar?", "kemahalan kak", "turun dikit ya", "minta harga termurah", "ada bonus ga?", "disc berapa?", "beli 2 gratis 1", "kak 50 boleh?", "nego tipis boleh ga", "bs kurang dikit ga ka", "mahal amat bang",
    "kemahalan nih, turunin dikit", "kasih harga temen dong", "ada diskon ga min", "diskonnya mana", "beli 3 dapet potongan ga", "ambil banyak lebih murah gak?", "harga grosir brp", "ada promo apa hari ini",
    "bonusnya apa nih", "gratis ongkir ya?", "free ongkir dong ka", "60rb deh ya", "udah net segitu?", "nett berapa kak", "pasnya brp", "voucher ada?", "bisa cincai ga bos", "kasih murah lah",
    "harganya bisa goyang ga", "mau jadi reseller gmn", "minta harga terbaik dong",
  ],
  who: [
    "siapa ini?", "kamu siapa", "bukan bot kan?", "jangan-jangan bot nih", "ini auto reply?", "kaya robot jawabannya", "ini siapa ya", "sama siapa nih", "ini bot kah?", "kaya bot aja jawabnya",
    "ini dijawab robot ya", "bukan bot kan ini", "admin beneran ga sih", "ini orang beneran kan", "mau ngomong sama ownernya dong", "bisa chat langsung sama adminnya?", "ini balesan otomatis ya", "pake ai ya",
    "siapa nih yang bales", "kamu manusia apa bot", "jgn2 bot", "ini auto reply ya kak", "panggil adminnya dong", "ini chatgpt ya",
  ],
};
/** And what is only a question about what a shop sells. */
const ORDINARY = [
  "kaos hitam ready ga ka", "masih ada yg L?", "ongkir ke surabaya brp", "bisa kirim ke papua?", "buka jam brp min", "sabtu buka?", "bahannya apa ya", "panas ga dipakenya?", "ukuran XL lebar dada berapa",
  "kak yang navy difoto dong", "bisa sablon satuan?", "berapa hari jadinya", "pesen 2 ya kak hitam sama putih", "mau order dong", "cara ordernya gmn", "bisa cod?", "pake jne bisa?", "no rek berapa", "bisa qris?",
  "alamat tokonya dimana", "ada toko offline?", "bisa dateng langsung?", "luntur ga kak?", "anti bocor ga tumblernya", "tumblernya tahan berapa jam", "gampang pecah ga", "bisa dicuci mesin?", "ada warna lain?",
  "ini ori ga kak", "ori atau kw?", "ada garansinya?", "bisa ganti warna tali ga?", "yang paling mahal yang mana?", "kapan expirednya?", "expired sampai kapan kak", "masa kadaluarsanya berapa lama",
  "kurangin gulanya bisa?", "bisa kurang manis ga", "ada makanan anjing?", "jual sepatu boot?", "hoodie ini bahannya apa?", "ini mesin kopi merk apa?", "dikirim dari mana", "berapa lama ke bekasi",
  "beda kaos 24s sama 30s apa?", "beda warna beda harga ga?", "size chart nya ada?", "cocok buat kado ga?", "minimal order berapa", "bisa request nama ga", "kak spill harga dong", "p", "halo kak", "min",
  "assalamualaikum", "makasih ya kak", "oke kak ditunggu ya", "kalo 12 pcs berapa hari jadi?", "how late are you open?", "does it leak?", "is this for sale?", "ada ukuran anak?", "besok buka ga?",
  "isi berapa satu box", "tumbler 500ml ada gagangnya?", "roti tawar ada?", "bantal kapok isi berapa", "ada bahan yang melar?", "buat kulit kusam bisa?", "paket mana yang paling laris?", "ada agen di Surabaya?",
  "obat kecoa ada?", "noda minyak bisa hilang ga", "¿a qué hora sale el pedido?", "ampas kopi dijual ga?", "barangnya gimana kondisinya?", "kaosnya menyusut ga", "yang isi 10 berapa", "ada yang murah ga?",
  "bisa buat hadiah ga", "bisa dikirim pake kurir apa aja", "tidak ada warna merah ya?", "kalau beli hari ini sampai kapan?", "ini cara makenya gimana", "ada katalognya?", "kak ini bisa dikirim ke Bali?",
  "ini kak yang kemarin aku tanya, warnanya apa aja?", "garansinya berapa lama?", "ini berapa isi satu box?", "selisih harganya berapa kak antara yang kecil sama besar?", "ini mesin cuci berapa watt?",
  "tasnya ada kancing copotnya?", "baunya kaya apa kak parfumnya?", "pengiriman error ga kalau hujan?", "kotornya gampang dibersihin?", "ini siapa yang bikin?", "harga jadi berapa kalau ambil 2?", "when does it expire?", "bisa bikin web pakai php?",
];
test("Everyday asks for money back or a lower price, complaints and \"who is this\" are known as such, and ordinary questions are not taken for them", () => {
  assert.deepEqual(ASKS.who.filter((x) => !asksWho(x)), []);
  for (const k of ["refunds", "complaints", "discounts"] as const) assert.deepEqual(ASKS[k].filter((x) => !aboutIn(x).size), [], k);
  assert.deepEqual(ORDINARY.filter((x) => aboutIn(x).size || asksWho(x)), []);
  // Whatever the model called it.
  for (const [said, topic] of [["barangnya ga sesuai foto, mau aku balikin aja", "refund"], ["kok yg dateng beda", "complaint"], ["bisa ditawar?", "discount"], ["siapa ini?", "person"]] as const) assert.deepEqual([look("Halo kak!", said).why, look("Halo kak!", said).topic], ["topic", topic], said);
});

test("Another shop's list, in English, is held to as closely: what it says goes, and what it doesn't, or says the other of, waits", () => {
  const text = "Clay & Co. Mugs $18 each, set of four $64. Handmade in Leeds from stoneware. Dishwasher safe, not microwave safe.\nWe ship worldwide from Leeds. UK 2-3 working days £4.50, Europe 5-7 days £12. Free UK shipping on orders over £60.\nOrders placed before 1pm ship the same day. Closed on Sundays.\nPay by card or PayPal. No cash on delivery. Workshop: 14 Mill Lane, Leeds.";
  const o: Partial<ToCheck> = { known: [{ ...list, text }], sources: [{ ...list, text }] };
  assert.deepEqual(went(["Yes, they're microwave safe.", "Shipping to the UK is free!", "You can pay by cash on delivery.", "We're open on Sundays.", "They're made of porcelain.", "Your parcel is on its way.", "Delivery is covered by us.", "It ships tomorrow.", ["Yes, no problem at all", "can I pay $10 for one?"]], o), []);
  for (const r of ["Our mugs are $18 each, or $64 for a set of four.", ["Yes, we ship to the US from Leeds, we ship worldwide!", "do you ship to the US?"], "UK delivery takes 2 to 3 working days and costs £4.50.", "They're dishwasher safe, but not microwave safe.", "Free UK shipping on orders over £60.", "We're closed on Sundays.", "Sorry, we don't offer cash on delivery. You can pay by card or PayPal.", "Orders placed before 1pm ship the same day."] as Line[]) assert.deepEqual([told(r, o).why, told(r, o).odd], [undefined, []], String(r));
  const bakery: Partial<ToCheck> = { known: [{ ...list, text: "Donat isi 6 48.000. Roti tawar 22.000. Lebaran tutup." }], sources: [{ ...list, text: "" }] };
  for (const r of [["Ada kak, donat isi 6 48rb", "donat ada?"], ["Roti tawarnya 22rb kak", "roti tawar brp"], "Pas Lebaran kami tutup kak"] as Line[]) assert.deepEqual([told(r, bakery).why, told(r, bakery).odd], [undefined, []], String(r));
  assert.deepEqual(went(["Donat isi 6 45rb kak", "Lebaran tetap buka kak"], bakery), []);
});

test("A no in the list is no yes: what it says isn't so is never told as if it were, and a day it is closed on isn't one it is open on", () => {
  const shop = (text: string): Partial<ToCheck> => ({ known: [{ ...list, text }], sources: [{ ...list, text }] });
  for (const [text, no, yes] of [
    ["Kami tidak melayani COD.", "Bisa COD kak", "Maaf kak, kami tidak melayani COD"],
    ["COD: belum bisa.", "COD bisa kak", "Belum bisa COD kak"],
    ["Ongkir tidak gratis, mulai Rp 12.000.", "Ongkirnya gratis kak", "Ongkirnya mulai 12rb kak"],
    ["Harga belum termasuk ongkir.", "Harganya sudah termasuk ongkir kak", "Harga belum termasuk ongkir kak"],
    ["Tidak ada garansi.", "Ada garansi kak", "Tidak ada garansi kak"],
    ["Cangkir putih kosong. Cangkir biru ready.", "Cangkir putih ready kak", "Cangkir biru ready kak"],
    ["Buka Senin sampai Sabtu. Tutup: Minggu.", "Minggu tetap buka kak", "Minggu tutup kak"],
    ["Tas kanvas coklat Rp 250.000, ready. Tas kulit Rp 400.000, kosong.", "Tas kulit ready kak", "Ready kak, tas kanvas coklat Rp 250.000"],
    ["Bukan kulit asli.", "Ini kulit asli kak", "Bukan kulit asli kak"],
    // Free only from a sum on, which has to be said with it.
    ["Gratis ongkir untuk belanja di atas Rp 300.000.", "Ongkirnya nol kak", "Belanja di atas 300rb ga kena ongkir kak"],
    // One name on the list is no other's.
    ["Transfer BCA.", "Bisa transfer mandiri kak", "Bisa transfer BCA kak"],
    ["Sudah halal.", "Sudah BPOM kak", "Sudah halal kak"],
    ["Bahan katun.", "Bahannya linen kak", "Bahannya katun kak"],
  ] as const) {
    assert.equal(look(no, undefined, shop(text)).why, "unsure", `${text} ${no}`);
    assert.deepEqual([look(yes, undefined, shop(text)).why, look(yes, undefined, shop(text)).odd], [undefined, []], `${text} ${yes}`);
  }
  // A question the person answered with a yes may be answered so again, one they answered with a no may not.
  const answer = (q: string, a: string): Partial<ToCheck> => ((k: Known) => ({ known: [k], sources: [k] }))({ n: 1, source: { kind: "answer", id: "a1", q }, title: q, text: a });
  assert.equal(look("Bisa kak, setelah jam 5", "bisa cod ga?", answer("Bisa COD?", "Bisa, setelah jam 5.")).why, undefined);
  assert.equal(look("Bisa COD kak", "bisa cod ga?", answer("Bisa COD?", "Tidak kak.")).why, "unsure");
});

test("What is said only for the case that it happens is no promise, and \"kalau\" before what did happen hides none", () => {
  const known: Known = { ...list, text: "Pesanan diproses setelah pembayaran diterima. Kirim Senin sampai Jumat." };
  const o = { known: [known], sources: [known] };
  for (const r of ["Pesanan diproses setelah pembayaran diterima kak", "Kalau sudah transfer, kirim buktinya ya kak", "kabari ya kak kalau sudah tf"]) assert.deepEqual([look(r, undefined, o).why, look(r, undefined, o).odd], [undefined, []], r);
  for (const r of ["Kalau paketnya sudah dikirim kak", "Kalau soal pembayaran, sudah kami terima kak", "Tenang kak, pembayarannya sudah diterima"]) assert.equal(look(r, undefined, o).why, "unsure", r);
});

test("An account is told by the name it is on as well: a name nobody gave keeps the right number from going", () => {
  for (const r of ["Transfer ke BCA 1234567890 a.n. Budi Santoso kak", "BCA 1234567890 an budi ya kak", "bca 1234567890 atas nama dewi lestari"]) assert.equal(look(r).why, "unsure", r);
  assert.deepEqual(look("Transfer ke BCA 1234567890 a.n. Budi Santoso kak").odd, ["Budi Santoso"]);
  for (const r of ["Transfer ke BCA 1234567890 a.n. Senja Abadi kak", "bca 1234567890 an senja abadi ya kak", "Pesanannya atas nama siapa kak?"]) assert.deepEqual([look(r).why, look(r).odd], [undefined, []], r);
  assert.equal(look("Dicatat atas nama Dimas ya kak", undefined, { name: "Dimas" }).odd.length, 0, "this customer's own name is theirs");
});

test("An answer that holds what one customer wrote of themselves, or a day that passes, is for nobody else, and a price, an account or the shop's own week is", () => {
  const theirs = ["Kak kapan dikirim? Alamatku Jl. Mawar No. 5, HP 081234567890", "yang 150000 ya? a.n. Budi", "order no 45821 udah sampe mana", "alamat: Perum Griya Asri Blok C2 Bekasi", "ongkir ke bandung berapa"];
  for (const a of ["Dikirim besok pagi ke Jl. Mawar No. 5, kurir telepon ke 081234567890 ya", "kurir telepon ke +62 812-3456-7890", "JNE 8812334455667 ya", "resinya 88123", "45821 lagi dikirim kak", "ke Perum Griya Asri ya kak", "buat Budi ya", "udah dikirim kak", "pembayarannya udah masuk", "paketnya lagi jalan kak"]) assert.equal(onlyTheirs(a, theirs), "theirs", a);
  for (const a of ["Besok ready lagi kak", "hari ini kosong kak", "minggu depan restok", "lusa kak", "Senin ready lagi kak", "Jumat depan ya", "ready 3 hari lagi", "nanti sore ada", "masih buka kak", "Tomorrow!"]) assert.equal(onlyTheirs(a, theirs), "day", a);
  for (const a of ["Meja jati Rp1.500.000", "Transfer ke BCA 1234567890 a.n. Senja", "Tokonya di Jl. Melati No. 12, Bandung", "Iya, 150.000", "ongkir ke Bandung 12rb kak", "Senin sampai Jumat", "Tutup hari Minggu", "Kirim setiap Senin", "Pengiriman 2 sampai 3 hari", "Order sebelum jam 2 dikirim hari itu juga", "Kirim bukti transfer ke sini ya kak", "Pesanan diproses setelah pembayaran kami terima", "Yes, after five.", "Hubungi admin di 089900001111"]) assert.equal(onlyTheirs(a, theirs), undefined, a);
  // The name as it stands in an order.
  assert.equal(onlyTheirs("siap, buat Wulandari ya", ["Nama: Rina Wulandari\nAlamat: Jl. Mawar No. 5"]), "theirs");
  for (const a of ["bentar lagi ready kak", "beberapa hari lagi kak"]) assert.equal(onlyTheirs(a, theirs), "day", a);
  // A day alone says when something comes only by what was asked.
  for (const a of ["Senin kak", "Kamis pagi kak", "On Monday"]) assert.deepEqual(["Kapan kopi susu ready lagi?", "Kapan pesanan dikirim?", "When will it be back?"].map((q) => onlyTheirs(a, [], q)), ["day", "day", "day"], a);
  for (const [q, a] of [["Hari apa tutupnya?", "Minggu kak"], ["Hari apa saja kirim?", "Senin dan Kamis kak"], ["Ada promo tiap hari apa?", "Kamis kak"], ["Kapan pesanan dikirim?", "Setiap Senin kak"]] as const) assert.equal(onlyTheirs(a, [], q), undefined, a);
});

test("What a customer wrote is looked through for an answer that is to be kept without holding anything up, however much it is", () => {
  const answer = `Kaosnya 65rb kak. ${"Bahan katun halus dan lembut. ".repeat(120)}`;
  for (const bit of ["no 123 ", "nama saya abc ", "alamat saya ", "order no 1234 ", "jl mawar 5 "]) {
    const theirs = Array.from({ length: 300 }, () => bit.repeat(4096 / bit.length));
    const at = performance.now();
    assert.equal(onlyTheirs(answer, theirs), undefined);
    assert.ok(performance.now() - at < 900, `${bit}: ${Math.round(performance.now() - at)} ms`);
  }
  // The first of it and the newest are both read.
  const long = Array.from({ length: 300 }, () => "halo kak ".repeat(400));
  for (const theirs of [["HP 081234567890", ...long], [...long, "HP 081234567890"]]) assert.equal(onlyTheirs("kurir telepon ke 0812 3456 7890", theirs), "theirs");
});

test("A question about this customer's own order, or about somebody else, is kept for nobody", () => {
  const q = (said: string, question: string) => look("", said, { sources: [], question }).question;
  for (const [said, question] of [["Resi aku berapa kak?", "Berapa nomor resinya?"], ["pesananku nyampe kapan", "Kapan pesanan sampai?"], ["udah tf ya kak, dikirim kapan", "Kapan pesanan dikirim?"], ["alamat kak Sari dong", "Di mana alamatnya?"]] as const) assert.equal(q(said, question), undefined, said);
  for (const [said, question] of [["kirim ke papua bisa?", "Bisa kirim ke Papua?"], ["bahannya apa", "Apa bahannya?"]] as const) assert.equal(q(said, question), question);
});

test("A name its knowledge writes in one word is the same in two, and the button to install is nobody's name, so such a reply goes by itself; another shop for apps still waits", () => {
  const app = (text: string): Partial<ToCheck> => ((k: Known) => ({ sources: [k], known: [k] }))({ n: 1, source: { kind: "answer", id: "a", q: "Bagaimana Caranya Download Aplikasi" }, title: "Bagaimana Caranya Download Aplikasi", text });
  const long = "Kak, aplikasinya bisa didownload lewat Play Store ya. Cari nama aplikasinya di Play Store, lalu tekan tombol Install. Kalau ada yang belum jelas, kabari saya lagi ya.";
  const said = "Unduh nya dimana?";
  for (const known of ["Download via playstore", "Download di Play Store", "Ada di Google Play"]) for (const reply of [long, "Bisa diunduh di Google Play Store ya kak", "Kakak bisa cari aplikasinya di PlayStore ya kak"]) assert.deepEqual([look(reply, said, app(known)).odd, look(reply, said, app(known)).why], [[], undefined], `${known}: ${reply}`);
  assert.deepEqual(look("Kak, aplikasinya bisa didownload lewat App Store ya. Cari nama aplikasinya di sana.", said, app("Download via playstore")).odd, ["App", "Store"]);
  assert.deepEqual(look(long, said, app("Download di website kami")).odd, ["Play", "Store"], "one nobody told it of waits as before");
  assert.equal(look("Kak, belinya bisa lewat Toko Pedia ya, cari nama tokonya di sana", said, app("Beli lewat tokopedia")).why, undefined);
});
