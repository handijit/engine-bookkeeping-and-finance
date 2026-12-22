// The host's sample: a small wholesaler's notebook, which the engine's
// `booksSample` writes as a user would: who owes since when, what was promised, what is on the shelf.
import { booksSample } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";
import type { BooksSample } from "@handijitcom/engine-bookkeeping-and-finance/sqlite";

const CARDS: BooksSample["cards"] = [
  {
    name: "Aydın Market",
    kind: "customer",
    phone: "05325550101",
    city: "Kocaeli",
    district: "İzmit",
    group: "Perakende",
    tax: ["1234567890", "Tepecik"],
    limit: 60_000,
    opening: 8_400,
    lines: [
      [96, 18_250, "debit", "Toptan gıda", 30],
      [61, 15_000, "credit", "Banka havalesi"],
      [44, 22_900, "debit", "Toptan gıda", 30],
      [9, 12_640, "debit", "Toptan gıda", 30],
    ],
  },
  {
    name: "Bereket Lokantası",
    kind: "customer",
    phone: "05325550102",
    city: "Kocaeli",
    district: "Gebze",
    group: "Lokanta",
    limit: 25_000,
    lines: [
      [72, 9_800, "debit", "Haftalık sipariş", 15],
      [50, 11_350, "debit", "Haftalık sipariş", 15],
      [45, 6_000, "credit", "Nakit ödeme"],
      [21, 8_600, "debit", "Haftalık sipariş", 15],
      [3, 3_400, "debit", "Haftalık sipariş", 15, "Söz verdiği için yazıldı"],
    ],
  },
  {
    name: "Çınar Kafe",
    kind: "customer",
    phone: "05325550103",
    city: "İstanbul",
    district: "Kadıköy",
    group: "Lokanta",
    lines: [
      [33, 7_420, "debit", "Kahve ve çay", 30],
      [4, 5_180, "debit", "Kahve ve çay", 30],
    ],
  },
  {
    name: "Güneş Büfe",
    kind: "customer",
    phone: "05325550104",
    city: "Sakarya",
    group: "Perakende",
    lines: [
      [120, 4_300, "debit", "Veresiye", 10],
      [80, 1_500, "credit", "Nakit ödeme"],
    ],
  },
  {
    name: "Marmara Otel",
    kind: "customer",
    phone: "02625550105",
    city: "Kocaeli",
    district: "Kartepe",
    group: "Otel",
    tax: ["9876543217", "Alemdar"],
    limit: 150_000,
    lines: [
      [38, 64_300, "debit", "Aylık mutfak alışverişi", 45],
      [8, 58_750, "debit", "Aylık mutfak alışverişi", 45],
    ],
  },
  {
    name: "Nil Pastanesi",
    kind: "customer",
    phone: "05325550106",
    city: "Bursa",
    group: "Lokanta",
    lines: [
      [40, 13_700, "debit", "Un ve şeker", 30],
      [6, 13_700, "credit", "Banka havalesi"],
    ],
  },
  {
    name: "Baltic Foods Ltd.",
    kind: "customer",
    currency: "USD",
    group: "İhracat",
    lines: [[25, 4_850, "debit", "Bakliyat ihracatı", 60]],
  },
  {
    name: "Ova Un Sanayi",
    kind: "supplier",
    phone: "02665550107",
    city: "Balıkesir",
    group: "Toptancı",
    lines: [
      [58, 48_000, "credit", "Un alımı", 30],
      [30, 30_000, "debit", "Banka havalesi"],
      [12, 27_500, "credit", "Un alımı", 30],
    ],
  },
  {
    name: "Yıldız Ambalaj",
    kind: "supplier",
    phone: "02165550108",
    city: "İstanbul",
    group: "Toptancı",
    lines: [[15, 9_240, "credit", "Koli ve poşet", 30]],
  },
  {
    name: "Deniz Nakliyat",
    kind: "both",
    phone: "05325550109",
    city: "Kocaeli",
    lines: [
      [28, 6_500, "credit", "Taşıma ücreti", 15],
      [13, 2_150, "debit", "Depo kirası payı", 15],
    ],
  },
  {
    name: "Elif Kaya",
    kind: "employee",
    phone: "05325550110",
    lines: [[7, 3_000, "debit", "Avans"]],
  },
];

/** Name, group, unit, sale and purchase price, stock and critical level. */
const GOODS = [
  ["Bulgur 5 kg", "Bakliyat", "adet", 214.5, 168, 42, 20],
  ["Kırmızı mercimek 5 kg", "Bakliyat", "adet", 289, 231, 9, 15],
  ["Pirinç 5 kg", "Bakliyat", "adet", 396, 318, 64, 25],
  ["Toz şeker 50 kg", "Temel gıda", "adet", 1_985, 1_710, 12, 10],
  ["Un 25 kg", "Temel gıda", "adet", 562, 455, 38, 20],
  ["Ayçiçek yağı 18 L", "Temel gıda", "adet", 1_480, 1_262, 4, 8],
  ["Demlik çay 1 kg", "İçecek", "adet", 268, 205, 55, null],
  ["Filtre kahve", "İçecek", "kg", 645, 480, 18.5, 5],
] as const;

/** The tills, the bank and the card, with what each held when the notebook was opened. */
const MONEY = [
  { name: "Merkez kasa", kind: "cash", lira: 18_500 },
  {
    name: "Ticari hesap",
    kind: "bank",
    bank: "Örnek Banka",
    lira: 142_300,
    limit: 50_000,
  },
  {
    name: "Şirket kartı",
    kind: "credit_card",
    lira: 6_200,
    limit: 80_000,
  },
];
const SPENDING: BooksSample["categories"] = [
  { name: "Dükkân kirası", kind: "expense" },
  { name: "Elektrik ve su", kind: "expense" },
  { name: "Yakıt", kind: "expense" },
  { name: "Mutfak ve temizlik", kind: "expense" },
  { name: "Hurda karton satışı", kind: "income" },
];
const SPENT: BooksSample["spent"] = [
  {
    days: 21,
    lira: 24_000,
    name: "Dükkân kirası",
    text: "Aylık kira",
    from: "Ticari hesap",
  },
  {
    days: 16,
    lira: 3_180,
    name: "Elektrik ve su",
    text: "Elektrik faturası",
    from: "Ticari hesap",
    vat: 2_000,
  },
  {
    days: 11,
    lira: 2_450,
    name: "Yakıt",
    text: "Dağıtım aracı",
    from: "Şirket kartı",
    vat: 2_000,
  },
  {
    days: 5,
    lira: 640,
    name: "Mutfak ve temizlik",
    text: "Çay, şeker, deterjan",
    from: "Merkez kasa",
    vat: 1_000,
  },
  {
    days: 3,
    lira: 900,
    name: "Hurda karton satışı",
    text: "Boş koliler",
    from: "Merkez kasa",
  },
  {
    days: 0,
    lira: 1_850,
    name: "Yakıt",
    text: "Dağıtım aracı",
    from: "Şirket kartı",
    vat: 2_000,
  },
];

const BILLS: BooksSample["bills"] = [
  {
    days: 36,
    name: "Ova Un Sanayi",
    type: "purchase_invoice",
    number: "OVA2026000000412",
    due: 30,
    lines: [
      ["Un 25 kg", 60],
      ["Toz şeker 50 kg", 20],
    ],
    paid: { days: 14, place: "Ticari hesap", lira: 30_000 },
  },
  {
    days: 30,
    name: "Çınar Kafe",
    due: 15,
    lines: [
      ["Filtre kahve", 3],
      ["Demlik çay 1 kg", 10],
    ],
    paid: { days: 12, place: "Ticari hesap" },
  },
  {
    days: 27,
    name: "Nil Pastanesi",
    due: 15,
    lines: [
      ["Un 25 kg", 10],
      ["Toz şeker 50 kg", 2],
    ],
    paid: { days: 20, place: "Merkez kasa", lira: 4_000 },
  },
  {
    days: 20,
    name: "Marmara Otel",
    due: 45,
    lines: [
      ["Pirinç 5 kg", 20],
      ["Bulgur 5 kg", 20],
    ],
  },
  {
    days: 18,
    name: "Güneş Büfe",
    lines: [
      ["Demlik çay 1 kg", 6],
      ["Toz şeker 50 kg", 1],
    ],
    paid: { days: 18, place: "Merkez kasa" },
  },
  {
    days: 14,
    name: "Yıldız Ambalaj",
    type: "purchase_invoice",
    number: "YLD2026000000087",
    due: 30,
    lines: [["Koli 40 × 40 cm", 200, 18]],
  },
  {
    days: 12,
    name: "Deniz Nakliyat",
    due: 15,
    lines: [["Raf düzenleme", 1]],
    end: "returned",
  },
  {
    days: 9,
    name: "Çınar Kafe",
    due: 15,
    lines: [
      ["Filtre kahve", 2],
      ["Nakliye", 1],
    ],
    paid: { days: 4, place: "Ticari hesap", lira: 1_500 },
  },
  {
    days: 7,
    name: "Marmara Otel",
    type: "sales_dispatch",
    lines: [
      ["Pirinç 5 kg", 10],
      ["Un 25 kg", 5],
    ],
  },
  {
    days: 5,
    name: "Nil Pastanesi",
    due: 30,
    lines: [["Un 25 kg", 8]],
  },
  {
    days: 2,
    name: "Güneş Büfe",
    lines: [["Pirinç 5 kg", 2]],
    end: "cancelled",
  },
  {
    days: 0,
    name: "Aydın Market",
    due: 30,
    lines: [
      ["Bulgur 5 kg", 10],
      ["Demlik çay 1 kg", 4],
    ],
    end: "draft",
  },
];

const PAPERS: BooksSample["papers"] = [
  {
    days: 34,
    name: "Marmara Otel",
    way: "receive",
    number: "4471820",
    lira: 28_000,
    due: -10,
    bank: "Deneme Bankası",
    steps: [
      { days: 12, to: "sent_for_collection" },
      { days: 9, to: "collected" },
    ],
  },
  {
    days: 31,
    name: "Güneş Büfe",
    way: "receive",
    number: "0093114",
    lira: 2_800,
    due: -6,
    bank: "Anadolu Örnek Bankası",
    steps: [
      { days: 8, to: "sent_for_collection" },
      { days: 5, to: "bounced" },
    ],
  },
  {
    days: 19,
    name: "Aydın Market",
    way: "receive",
    number: "7720145",
    lira: 9_800,
    due: 3,
    bank: "Marmara Örnek Bankası",
    steps: [{ days: 2, to: "sent_for_collection" }],
  },
  {
    days: 17,
    name: "Aydın Market",
    way: "receive",
    number: "7720146",
    lira: 12_000,
    due: 33,
    bank: "Marmara Örnek Bankası",
  },
  {
    days: 13,
    name: "Marmara Otel",
    way: "receive",
    number: "4471833",
    lira: 45_000,
    due: 20,
    bank: "Deneme Bankası",
  },
  {
    days: 10,
    name: "Bereket Lokantası",
    way: "receive",
    kind: "promissory_note",
    number: "S-12",
    lira: 6_000,
    due: 40,
  },
  {
    days: 11,
    name: "Ova Un Sanayi",
    way: "issue",
    number: "1180021",
    lira: 22_000,
    due: 18,
    bank: "Örnek Banka",
  },
  {
    days: 6,
    name: "Yıldız Ambalaj",
    way: "issue",
    kind: "promissory_note",
    number: "V-03",
    lira: 4_000,
    due: 45,
  },
];

export const SAMPLE = booksSample({
  quickTexts: [
    { text: "Toptan gıda", shortcut: "tg", side: "debit" },
    { text: "Nakit ödeme", shortcut: "no", side: "credit" },
    { text: "Banka havalesi", shortcut: "bh", side: "credit" },
    { text: "Avans", shortcut: "av", side: "debit" },
  ],
  regularTag: "Düzenli müşteri",
  cards: CARDS,
  people: [
    {
      of: "Marmara Otel",
      name: "Selin Aksoy",
      title: "Satın alma",
      phone: "05325550120",
    },
  ],
  promises: [
    {
      days: 6,
      of: "Bereket Lokantası",
      on: 0,
      lira: 10_000,
      note: "Ay sonunu beklemeden ödeyecek",
    },
  ],
  notes: [
    {
      days: 6,
      of: "Aydın Market",
      text: "Teslimatı sabah 9'dan önce istiyor.",
    },
  ],
  letters: [{ days: 6, of: "Marmara Otel", asOf: 7 }],
  tasks: [{ title: "Yeni fiyat listesini müşterilere gönder", due: 0 }],
  goods: GOODS,
  services: [
    ["Nakliye", 1_250],
    ["Raf düzenleme", 900],
  ],
  warehouses: [{ code: "SOGUK", name: "Soğuk oda" }],
  money: MONEY,
  categories: SPENDING,
  spent: SPENT,
  bills: BILLS,
  papers: PAPERS,
  transfers: [
    {
      days: 2,
      from: "Merkez kasa",
      to: "Ticari hesap",
      lira: 5_000,
      text: "Bankaya yatırılan nakit",
    },
  ],
  dayEnd: { days: 1, missing: 20, note: "Bozuk para eksik verilmiş" },
  recurring: [
    {
      name: "Dükkân kirası",
      kind: "payment",
      category: "Dükkân kirası",
      lira: 24_000,
      start: 5,
    },
    {
      name: "Telefon ve internet",
      kind: "expense",
      category: "Elektrik ve su",
      place: "Ticari hesap",
      lira: 1_150,
      vat: 2_000,
      start: 12,
    },
    {
      name: "Raf bakımı",
      kind: "invoice",
      of: "Marmara Otel",
      lira: 2_500,
      start: 9,
    },
  ],
  statement: {
    of: "Ticari hesap",
    fileName: "banka-ekstresi.xlsx",
    rows: [
      [21, "KIRA ODEMESI", "-24.000,00"],
      [16, "ELEKTRIK FATURASI OTOMATIK ODEME", "-3.180,00"],
      [4, "EFT CINAR KAFE", "1.500,00"],
      [3, "HESAP ISLETIM UCRETI", "-45,00"],
      [1, "HAVALE BEREKET LOKANTASI", "2.000,00"],
    ],
  },
});
