import { mergeTexts } from "@handijitcom/app-kit";
import { TREASURY_TEXTS } from "@handijitcom/domain-treasury";
import type {
  TreasuryTextOverrides,
  TreasuryTexts,
} from "@handijitcom/domain-treasury";

/** The money screens' words, as program-docs ux/ section 4 says them. */
const TREASURY_WORDS: TreasuryTextOverrides = {
  movementKinds: { payment: "Ödeme" },
  errors: {
    ACCOUNT_NOT_FOUND:
      "Kasa ya da banka bulunamadı. Liste yenilenmiş olabilir; yeniden seçin.",
    ACCOUNT_INACTIVE:
      "“{name}” kullanımda değil. Yeniden kullanıma alın ya da başka bir kasa veya banka seçin.",
    INSUFFICIENT_BALANCE:
      "“{name}” içinde yeterli para yok (içindeki {balance}). Tutarı düşürün ya da eksiye düşmesine izin verin.",
    CURRENCY_MISMATCH:
      "Para birimleri uyuşmuyor: işlem {expected}, seçilen yer {actual}. Aynı para birimindeki bir kasa ya da banka seçin.",
    SAME_ACCOUNT: "Paranın çıktığı ve gittiği yer aynı olamaz.",
    NOT_CASH_ACCOUNT: "Gün sonu yalnız kasada yapılır.",
    BALANCE_NOT_ZERO:
      "“{name}” içinde hâlâ {balance} var. Önce virmanla başka bir kasaya ya da bankaya aktarın, sonra kullanımdan kaldırın.",
  },
  screens: {
    expense: {
      title: "Gider yaz",
      account: "Nereden ödendi",
      category: "Gider türü",
      save: "Gideri kaydet",
    },
    income: {
      title: "Gelir yaz",
      account: "Nereye yattı",
      category: "Gelir türü",
    },
    transfer: {
      from: "Paranın çıktığı yer",
      to: "Paranın gittiği yer",
      toAmount: "Karşı tarafa geçen tutar",
    },
  },
};

const MONEY_TEXTS: TreasuryTexts = mergeTexts(TREASURY_TEXTS, TREASURY_WORDS);

export { MONEY_TEXTS, TREASURY_WORDS };
