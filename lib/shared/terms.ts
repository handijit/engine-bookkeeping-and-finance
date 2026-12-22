import { createTerms } from "@handijitcom/engine-kit";

/**
 * The engine's words by key: a record names itself with them (`terms`) and a sector may say one
 * its own way with all its forms (`plural`, `acc`).
 */
const ENGINE_TERMS = createTerms({
  account: "Cari",
  "account.plural": "Cariler",
  "account.acc": "cariyi",
  movement: "Cari hareketi",
  "movement.plural": "Cari hareketleri",
  "movement.acc": "cari hareketini",
  promise: "Ödeme sözü",
  "promise.plural": "Ödeme sözleri",
  "promise.acc": "ödeme sözünü",
  letter: "Mutabakat mektubu",
  "letter.plural": "Mutabakat mektupları",
  "letter.acc": "mutabakat mektubunu",
  quickText: "Hazır açıklama",
  "quickText.plural": "Hazır açıklamalar",
  "quickText.acc": "hazır açıklamayı",
  contactGroup: "Cari grubu",
  "contactGroup.plural": "Cari grupları",
  "contactGroup.acc": "cari grubunu",
  tag: "Etiket",
  "tag.plural": "Etiketler",
  "tag.acc": "etiketi",
  person: "Yetkili",
  "person.plural": "Yetkililer",
  "person.acc": "yetkiliyi",
  product: "Ürün",
  "product.plural": "Ürünler",
  "product.acc": "ürünü",
  productGroup: "Ürün grubu",
  "productGroup.plural": "Ürün grupları",
  "productGroup.acc": "ürün grubunu",
  warehouse: "Depo",
  "warehouse.plural": "Depolar",
  "warehouse.acc": "depoyu",
  // The two prices say whether VAT is in them (`pricesIncludeVat` of the program).
  salePrice: "Satış fiyatı (KDV hariç)",
  purchasePrice: "Alış fiyatı (KDV hariç)",
});

export { ENGINE_TERMS };
