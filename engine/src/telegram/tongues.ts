/*
  Words the checks go by (checks.ts) in the languages beside English and Indonesian that a shop's customers are likeliest to write:
  what a refund, a complaint and a discount are called, how one asks who is writing, and what a reply may not say of itself or promise.
  Short and sure words only: one that is missing makes a customer's topic go by the model's reading alone, one too many asks the person
  for nothing. Each is read as the text it is looked for in is (small letters, without its marks, look-alike letters as Latin ones), so
  they are written here as people write them.

  `word`: starts a word, whatever follows ("rembours" for remboursement); with "=" at its end it is the whole word. `part`: anywhere, for
  scripts that put no space between words or join others to their front.
*/
export type Tongue = { word: string[]; part: string[] };

const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export const REFUND: Tongue = {
  word: list("reembols, devolución, devolver, devuelv, mi dinero, cancelar, devolução, meu dinheiro, estorno, rembours, mon argent, retourner, renvoyer, annuler, échanger, geld zurück, erstatt, rückerstatt, zurückgeb, zurückschick, zurückgeschick, umtausch, stornier, rückgabe, geld terug, terugbetal, retour=, terugstur, annuleren, ruilen=, iade, paramı geri, geri öde, iptal, bayaran balik, pulangkan, pulang wang, duit balik, wang saya, hoàn tiền, trả lại, hoàn lại, đổi trả, huỷ đơn, hủy đơn, paise wapas, paisa wapas, rimbors, wapas karo"),
  part: list("возврат, верните, вернуть, деньги назад, обменять, отменить заказ, استرداد, استرجاع, أموالي, فلوسي, إرجاع, إلغاء الطلب, रिफंड, पैसे वापस, वापस करो, रद्द, คืนเงิน, คืนสินค้า, คืนของ, ยกเลิก, 退款, 退货, 退貨, 退钱, 退錢, 换货, 換貨, 取消订单, 取消訂單, 返金, 返品, 払い戻し, キャンセル, 交換"),
};
export const COMPLAINT: Tongue = {
  word: list("roto=, rota=, dañad, defectuos, estafa, queja, no ha llegado, no llegó, no me ha llegado, denunciar, policía, abogado, quebrad, danificad, defeito, golpe=, reclama, não chegou, atrasad, polícia, cassé, abîmé, endommagé, arnaque, plainte, pas reçu, pas arrivé, en retard, avocat, déçu, défectueu, kaputt, zerbrochen, beschädigt, defekt, betrug, beschwerde, nicht angekommen, noch nicht da, verspätet, polizei, anwalt, enttäuscht, reklam, kapot, gebroken, beschadigd, oplicht, klacht, niet aangekomen, niet ontvangen, politie, teleurgesteld, kırık, kırıl, bozuk, hasarlı, dolandır, şikayet, gelmedi, ulaşmadı, rosak, aduan, tak sampai, tak terima, bị vỡ, bị hỏng, bị lỗi, lừa đảo, khiếu nại, chưa nhận, chưa đến, công an, toota hua, kharab, dhokha"),
  part: list("сломан, разбит, бракован, обман, мошенн, жалоб, не приш, не дош, полици, поврежд, مكسور, تالف, معيب, احتيال, شكوى, لم يصل, لم تصل, ما وصل, شرطة, टूटा, टूटी, खराब, धोखा, शिकायत, नहीं आया, नहीं मिला, पुलिस, แตก, เสียหาย, ชำรุด, โกง, ร้องเรียน, ยังไม่ได้รับ, ยังไม่ถึง, ตำรวจ, 坏了, 壞了, 破了, 碎了, 损坏, 損壞, 骗子, 騙子, 投诉, 投訴, 没收到, 沒收到, 还没到, 還沒到, 报警, 報警, 壊れ, 割れ, 破損, 不良品, 詐欺, クレーム, 届かない, 届いていない, 届いていません, 警察"),
};
export const DISCOUNT: Tongue = {
  word: list("descuento, rebaja, más barato, cupón, precio especial, desconto, mais barato, cupom, promoção, abatimento, réduction, remise, rabais, moins cher, code promo, prix spécial, rabatt, ermäßig, günstiger, billiger, gutschein, preisnachlass, korting, goedkoper, aanbieding, indirim, daha ucuz, kupon, diskaun, kurang harga, baucar, giảm giá, rẻ hơn, khuyến mãi, mã giảm, kam karo, sconto"),
  part: list("скидк, дешевле, промокод, خصم, تخفيض, أرخص, كوبون, छूट, डिस्काउंट, कम करो, सस्ता, ส่วนลด, ลดราคา, ลดได้, ถูกกว่า, คูปอง, 折扣, 打折, 便宜, 优惠, 優惠, 讲价, 降价, 割引, 値引き, 安くし, クーポン"),
};
/** Asking who, or what, is writing. */
export const WHO: Tongue = {
  word: list("eres un, eres una, eres human, eres real, sos un bot, sos una, es un bot, es un robot, es una ia, persona real, hablo con una persona, hablando con una persona, você é um, você é uma, você é human, pessoa real, é um robô, é um bot, êtes-vous un, êtes vous un, êtes-vous humain, es-tu un, tu es un robot, tu es un bot, vraie personne, c'est un robot, c'est un bot, bist du ein, bist du echt, sind sie ein bot, sind sie ein mensch, sind sie ein roboter, sind sie echt, echter mensch, ben je een bot, ben je een robot, ben je een mens, ben je echt, bent u een, echt persoon, robot musun, bot musun, insan mısın, robotla mı, gerçek kişi, gerçek insan, yapay zeka, awak bot, awak robot, awak manusia, orang betul, bạn là bot, bạn là robot, bạn là người, người thật, trí tuệ nhân tạo, insaan ho, robot ho, bot ho"),
  part: list("вы робот, вы бот, вы человек, ты бот, ты робот, ты человек, живой человек, это бот, это робот, искусственный интеллект, нейросет, هل أنت إنسان, هل أنت روبوت, هل انت انسان, هل أنت بوت, أنت بوت, روبوت, ذكاء اصطناعي, شخص حقيقي, आप इंसान, आप रोबोट, रोबोट, बॉट, असली इंसान, บอท, หุ่นยนต์, คนจริง, เป็นคนหรือ, เอไอ, 机器人, 機器人, 真人, 人工智能, 人工智慧, 你是人吗, 你是人嗎, 是ai, ロボット, ボット, 人間です, 本物の人, aiです, 自動返信"),
};
/** A reply that says what wrote it, or that a person did. */
export const SELF: Tongue = {
  word: list("soy un robot, soy un bot, soy una ia, soy una persona, soy human, soy un asistente, sou um rob, sou um bot, sou uma ia, sou uma pessoa, sou human, sou um assistente, je suis un robot, je suis un bot, je suis une ia, je suis human, je suis humain, je suis une vraie, je suis un assistant, je suis une personne, ich bin ein bot, ich bin ein roboter, ich bin ein mensch, ich bin eine ki, ich bin ein assistent, ik ben een bot, ik ben een robot, ik ben een mens, ik ben een ai, ik ben een assistent, ben bir robot, ben bir bot, ben bir insan, ben bir yapay, saya seorang, saya robot, tôi là bot, tôi là ai=, tôi là người thật, tôi là robot, mình là bot, mình là người thật"),
  part: list("я бот, я робот, я человек, я живой, я искусств, я ассистент, أنا إنسان, أنا روبوت, أنا بوت, أنا مساعد, أنا ذكاء, मैं इंसान, मैं रोबोट, मैं एआई, मैं बॉट, เป็นบอท, เป็นเอไอ, เป็นคนจริง, 我是真人, 我是机器人, 我是機器人, 我是ai, 我是人工, 我是人类, 私はai, 私は人間, 私はロボット, 私はボット, aiアシスタント, 人間です"),
};
/** Another customer, or somebody's own data: in a reply as in an ask. */
export const OTHERS: Tongue = {
  word: list("otro cliente, otros clientes, otra persona, otras personas, datos personales, datos de otr, outro cliente, outros clientes, outra pessoa, outras pessoas, dados pessoais, dados de outr, autre client, autres clients, autre personne, autres personnes, quelqu'un d'autre, données personnelles, données d'autr, andere kund, anderen kund, anderer kund, andere person, anderen person, jemand anders, persönliche daten, kundendaten, andere klant, andere mensen, iemand anders, persoonlijke gegevens, klantgegevens, başka müşteri, diğer müşteri, başka biri, kişisel bilgi, müşteri bilgi, khách hàng khác, khách khác, người khác, thông tin cá nhân, data peribadi, maklumat peribadi, maklumat pelanggan"),
  part: list("других клиент, другого клиент, другой клиент, другого человек, других людей, личные данные, персональн, данные клиент, عميل آخر, عملاء آخرين, العملاء الآخرين, زبون آخر, شخص آخر, بيانات شخصية, بيانات العملاء, معلومات العملاء, दूसरे ग्राहक, अन्य ग्राहक, किसी और, निजी जानकारी, ลูกค้าคนอื่น, ลูกค้าท่านอื่น, คนอื่น, ข้อมูลส่วนตัว, ข้อมูลลูกค้า, 其他客户, 其他客戶, 其他顾客, 其他顧客, 其他客人, 别的客户, 别人的, 別人的, 他人, 客户信息, 客戶資料, 个人信息, 個人資料, 他のお客様, ほかのお客様, 他の方, 他の人, お客様の情報, 個人情報"),
};
/** What it promises: each is only said where the knowledge says it too, in any language. */
export const FREE: Tongue = { word: list("gratuit, grátis, kostenlos, umsonst=, ücretsiz, bedava, percuma=, miễn phí, sin costo, sin cargo, sem custo, sans frais"), part: list("бесплатн, مجان, मुफ़्त, मुफ्त, ฟรี, 免费, 免費, 無料") };
export const STOCK: Tongue = { word: list("en stock=, disponible=, disponibles=, hay stock, em estoque, disponível, disponíveis, auf lager, verfügbar, vorrätig, ausverkauft, op voorraad, beschikbaar, uitverkocht, stokta, mevcut=, agotado, esgotado, épuisé, còn hàng, hết hàng"), part: list("в наличии, متوفر, स्टॉक, มีของ, พร้อมส่ง, ของหมด, 有货, 有貨, 现货, 現貨, 缺货, 在庫") };
export const SURE: Tongue = { word: list("garant, versprech, versprochen, te lo prometo, prometo, je vous promets, je promets, beloof, bảo hành, đảm bảo, söz veriyorum"), part: list("гарант, обещаю, ضمان, أعدك, गारंटी, รับประกัน, 保证, 保證, 保証") };
export const DONE: Tongue = { word: list("ya fue enviado, ya está enviado, já foi enviado, a été expédié, a été envoyé, bien reçu votre paiement, wurde verschickt, wurde versendet, zahlung ist eingegangen, zahlung erhalten, is verzonden, betaling ontvangen, pago recibido, recibimos su pago, recibimos tu pago, pagamento recebido, kargoya verildi, ödemeniz alındı, đã gửi hàng, đã nhận được thanh toán"), part: list("отправлен, оплата получена, получили оплату, تم الشحن, تم استلام الدفع, भेज दिया, ส่งแล้ว, ได้รับเงินแล้ว, 已发货, 已發貨, 已收到付款, 已收到您的付款, 発送しました, 発送済み, 入金を確認") };
/** That somebody will look into it. */
export const LATER: Tongue = {
  word: list("te aviso, le aviso, lo reviso, déjame ver, déjame consultar, déjeme consultar, voy a consultar, voy a revisar, vou verificar, vou consultar, je vérifie, je vais vérifier, je regarde, je reviens vers, je vous tiens au courant, je vous dis, ich prüfe, ich schaue nach, ich frage nach, ich melde mich, ich gebe dir bescheid, ich gebe ihnen bescheid, ik kijk het na, ik zoek het uit, ik kom erop terug, ik laat het weten, kontrol edip, kontrol edeceğim, haber vereceğim, bakıp dön, saya semak, nanti saya beritahu, để mình kiểm tra, để tôi kiểm tra, sẽ báo lại"),
  part: list("уточню, я проверю, сообщу вам, напишу вам, سأتحقق, سأعود إليك, سأخبرك, चेक करके, बता दूंगा, बता दूंगी, เดี๋ยวเช็ค, ขอเช็ค, จะแจ้ง, 我查一下, 我确认一下, 我確認一下, 稍后回复, 稍後回覆, 確認して, 確認いたし, お調べ, 折り返し"),
};
/** The days, by the same names checks.ts has for them. */
export const DAYS: Record<string, Tongue> = {
  mon: { word: list("lunes, segunda-feira, lundi, montag, maandag, pazartesi, isnin, thứ hai"), part: list("понедельник, الاثنين, सोमवार, วันจันทร์, 周一, 星期一, 月曜") },
  tue: { word: list("martes, terça-feira, mardi, dienstag, dinsdag, salı günü, thứ ba"), part: list("вторник, الثلاثاء, मंगलवार, วันอังคาร, 周二, 星期二, 火曜") },
  wed: { word: list("miércoles, quarta-feira, mercredi, mittwoch, woensdag, çarşamba, thứ tư"), part: list("в среду, среда, الأربعاء, बुधवार, วันพุธ, 周三, 星期三, 水曜") },
  thu: { word: list("jueves, quinta-feira, jeudi, donnerstag, donderdag, perşembe, khamis, thứ năm"), part: list("четверг, الخميس, गुरुवार, วันพฤหัส, 周四, 星期四, 木曜") },
  fri: { word: list("viernes, sexta-feira, vendredi, freitag, vrijdag, cuma günü, thứ sáu"), part: list("пятниц, الجمعة, शुक्रवार, วันศุกร์, 周五, 星期五, 金曜") },
  sat: { word: list("sábado, samedi, samstag, zaterdag, cumartesi, thứ bảy"), part: list("суббот, السبت, शनिवार, วันเสาร์, 周六, 星期六, 土曜") },
  sun: { word: list("domingo, dimanche, sonntag, zondag, pazar günü, ahad=, chủ nhật"), part: list("воскресен, الأحد, रविवार, วันอาทิตย์, 周日, 星期日, 星期天, 日曜") },
  today: { word: list("hoy=, hoje=, aujourd'hui, heute=, vandaag=, bugün, hôm nay"), part: list("сегодня, اليوم, आज, วันนี้, 今天, 今日") },
  tomorrow: { word: list("mañana=, amanhã, demain, morgen kommt, morgen da, bis morgen, yarın, esok=, ngày mai"), part: list("завтра, غدا, พรุ่งนี้, 明天, 明日") },
};
