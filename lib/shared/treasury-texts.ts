import { mergeTexts } from "@handijitcom/app-kit";
import { TREASURY_TEXTS } from "@handijitcom/domain-treasury";
import type {
  TreasuryTextOverrides,
  TreasuryTexts,
} from "@handijitcom/domain-treasury";

/** The money screens' words, as program-docs ux/ section 4 says them. */
const TREASURY_WORDS: TreasuryTextOverrides = {
  movementKinds: { payment: "Ödeme" },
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
