import type { TextOverrides } from "@handijitcom/app-kit";

// Every sentence a user may read from this module, Turkish by default; a program lays its own
// words over them (`texts` of `createPromotionService`, app-kit's `mergeTexts`). `{name}` marks a
// value filled in (app-kit's `fillText`).

const PROMOTION_TEXTS = {
  /** Why an operation was refused (`PromotionError`'s `details.reason`). */
  errors: {
    invalid: "Kayıt kaydedilemedi: işaretli alanları düzeltin.",
    ruleNotFound: "Kampanya bulunamadı; silinmiş olabilir.",
    ruleCodeTaken: "{code} kodu başka bir kampanyada.",
    evaluationStale:
      "Kampanyalar hesaplandıktan sonra değişti; sepeti yeniden hesaplayın.",
    alreadyApplied:
      "Bu kayda kampanyalar zaten uygulanmış; değiştirmek için nedenini yazın.",
    hasReturns: "Bu kaydın iadesi var; uygulanmış kampanyaları değiştirilemez.",
    returnTaken: "Bu iade kampanya payından zaten düşülmüş.",
  },
  /** The sentences under a form's fields. */
  fields: {
    required: "Bu alan zorunlu.",
    tooLong: "En çok {max} karakter olabilir.",
    tooMany: "En çok {max} kayıt seçilebilir.",
    invalidId: "Geçerli bir kayıt seçin.",
    invalidDay: "Geçerli bir tarih girin (GG.AA.YYYY).",
    invalidTime: "Saat SS:DD biçiminde olmalı (ör. 09:30).",
    invalidChoice: "Listeden bir seçenek seçin.",
    invalidWeekday: "Günler 1 (pazartesi) ile 7 (pazar) arasında olmalı.",
    invalidPct: "Oran %0,01 ile %100 arasında olmalı.",
    invalidAmount: "Sıfırdan büyük bir tutar girin.",
    invalidQty: "Sıfırdan büyük bir miktar girin.",
    invalidPrice: "Sıfır ya da daha büyük bir fiyat girin.",
    wholeUnits: "Adet, sıfırdan büyük bir tam sayı olmalı.",
    buyPay: "Ödenen adet alınandan az olmalı (ör. 3 al 2 öde).",
    nthUnit: "Kaçıncı ürün, en az 2 olan bir tam sayı olmalı.",
    bundleParts: "Birlikte alınacak 2 ile {max} arasında ürün grubu seçin.",
    bundlePart: "Her satırda en az bir ürün ya da ürün grubu seçin.",
    bundleValue: "Birlikte fiyat ya da indirim oranından birini girin.",
    invalidOrder: "Sıra 0 ile {max} arasında bir tam sayı olmalı.",
    invalidCurrency: "Geçerli bir para birimi seçin.",
    invalidCode: "Kod harf, rakam, tire ve alt çizgiden oluşur.",
    untilBeforeFrom: "Bitiş başlangıçtan önce olamaz.",
    timePair: "Başlangıç ve bitiş saati birlikte girilir.",
    sameTimes: "Başlangıç ve bitiş saati aynı olamaz.",
    unknownFact: "{name} adında bir koşul tanımlı değil.",
    returnTooMuch: "İade miktarı satırda kalandan fazla olamaz.",
  },
  /** Why a rule is not applied (`Candidate.reasons`), by reason code. */
  reasons: {
    notStarted: "{day} tarihinde başlıyor.",
    ended: "{day} tarihinde sona erdi.",
    wrongDay: "Yalnız şu günlerde geçerli: {days}.",
    wrongTime: "Yalnız {from}–{to} saatleri arasında geçerli.",
    currency: "Yalnız {currency} sepetlerinde geçerli.",
    noLines: "Sepette kapsama giren satır yok.",
    minAmount: "Kapsamdaki tutar en az {amount} olmalı.",
    minQty: "Kapsamdaki miktar en az {qty} olmalı.",
    fact: "Koşul sağlanmıyor: {label}.",
    pick: "Listeden seçilirse uygulanır.",
    outdoneBy: "{name} daha çok indirim sağlıyor.",
    outdoneStack: "Birleşen kampanyalar daha çok indirim sağlıyor.",
    outdoneLines: "Kapsamdaki satırlarda daha yüksek bir indirim uygulandı.",
    nothingLeft: "Kapsamdaki satırlarda indirilecek tutar kalmadı.",
    incomplete: "Sepette kampanyayı tamamlayacak kadar ürün yok.",
    idle: "Koşullar sağlanıyor ama indirim doğmuyor.",
  },
  /** The short weekday names (`wrongDay`), Monday first. */
  weekdays: ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"],
  /** The kinds a list and a form show. */
  labels: {
    combine: { sequential: "Sırayla birleşir", best: "Ötekilerle birleşmez" },
    mode: { automatic: "Kendiliğinden", optional: "Seçilirse" },
    effect: {
      percent: "Yüzde indirim",
      amount: "Tutar indirimi",
      fixedPrice: "İndirimli fiyat",
      buyXPayY: "X al Y öde",
      nthUnit: "İkinci üründe indirim",
      bundle: "Birlikte al",
    },
    target: { lines: "Satırlara", basket: "Sepet toplamına" },
    status: {
      applied: "Uygulandı",
      available: "Seçilebilir",
      blocked: "Uygulanamaz",
      outdone: "Geride kaldı",
      idle: "Etkisiz",
    },
  },
  /** The ledger's reason when an earlier trace is replaced. */
  replacedBy: "Yeniden uygulandı: {reason}",
};

/** The module's sentences. */
type PromotionTexts = typeof PROMOTION_TEXTS;

/** Why a rule is not applied, as a code a program can branch on. */
type ReasonCode = keyof PromotionTexts["reasons"];

/** A program's words over `PROMOTION_TEXTS`, group by group. */
type PromotionTextOverrides = TextOverrides<PromotionTexts>;

export { PROMOTION_TEXTS };
export type { PromotionTextOverrides, PromotionTexts, ReasonCode };
