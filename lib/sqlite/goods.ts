import type { DataContext } from "@handijitcom/data/sqlite";
import type { Pct2, Price4 } from "@handijitcom/decimal";
import type {
  CommercialDocumentEvent,
  ItemSource,
  StockLine,
} from "@handijitcom/domain-commercial-document";
import { COMMERCIAL_DOCUMENT_RECORD_TYPES } from "@handijitcom/domain-commercial-document";
import type {
  GroupId,
  ProductId,
  ProductVat,
  VariantId,
} from "@handijitcom/domain-product";
import type { ProductService } from "@handijitcom/domain-product/sqlite";
import type { WarehouseId } from "@handijitcom/domain-stock";
import type { StockService } from "@handijitcom/domain-stock/sqlite";

import type { Reader } from "./kit";

/** What a document's line names a card of Ürünler by. */
const DOCUMENT_ITEM = "product.variant";
const LINE = COMMERCIAL_DOCUMENT_RECORD_TYPES.line;

/** GİB's codes of the units a card is counted in; the list has no code for the others. */
const UNIT_CODES: Readonly<Record<string, string>> = {
  adet: "C62",
  kg: "KGM",
  g: "GRM",
  m: "MTR",
  "m²": "MTK",
  "m³": "MTQ",
  lt: "LTR",
  çift: "PR",
  takım: "SET",
  saat: "HUR",
  gün: "DAY",
  ay: "MON",
};
const PIECE = "C62";

/** A card as a document's line takes it. */
type Goods = {
  readonly variant: string;
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly unitCode: string;
  /** Its own rate, its group's or the company's, as it is sold and as it is bought. */
  readonly vatRate: number;
  readonly purchaseVatRate: number;
  /** Why it is sold without VAT, when its card says so. */
  readonly exemptionCode: string | null;
  readonly withholding: string | null;
  readonly tracked: boolean;
  readonly salePrice: number | null;
  readonly purchasePrice: number | null;
};

type GoodsRow = Omit<
  Goods,
  "exemptionCode" | "purchaseVatRate" | "tracked" | "unitCode" | "vatRate"
> & {
  readonly tracked: number;
  readonly groupId: GroupId | null;
  readonly ownRate: Pct2 | null;
  readonly ownExemption: string | null;
};
/** What a card is read from: its row, and the VAT rate it takes. */
type GoodsSource = {
  readonly read: Reader;
  readonly vatOf: ProductService["vat"]["resolve"];
};

const GOODS_FROM = `SELECT v.id AS variant, p.id AS product, p.code, p.name, u.symbol AS unit,
    p.group_id AS groupId, p.vat_rate AS ownRate, p.exemption_code AS ownExemption,
    p.withholding_code AS withholding, v.sale_price AS salePrice,
    v.purchase_price AS purchasePrice, (p.track_stock = 1 AND p.kind <> 'service') AS tracked
  FROM product_variant v JOIN product_product p ON p.id = v.product_id
  JOIN product_unit u ON u.id = p.base_unit_id WHERE`;

/** A unit GİB has no code for is said in the line's words ("Vida (kutu)"). */
const toGoods = (
  { groupId, ownExemption, ownRate, ...row }: GoodsRow,
  vatOf: GoodsSource["vatOf"]
): Goods => {
  const unitCode = UNIT_CODES[row.unit];
  const card = {
    id: row.product as ProductId,
    groupId,
    vatRate: ownRate,
    exemptionCode: ownExemption,
  };
  const sale: ProductVat = vatOf(card, "sale");
  return {
    ...row,
    vatRate: sale.rate,
    purchaseVatRate: vatOf(card, "purchase").rate,
    exemptionCode: sale.exemptionCode,
    name: unitCode === undefined ? `${row.name} (${row.unit})` : row.name,
    unitCode: unitCode ?? PIECE,
    tracked: row.tracked === 1,
  };
};

const goodsOf = (
  { read, vatOf }: GoodsSource,
  variant: string
): Goods | null => {
  const row = read.one<GoodsRow>(`${GOODS_FROM} v.id = ?`, variant);
  return row === undefined ? null : toGoods(row, vatOf);
};

/** A card by its own id: every card of the program has one variant. */
const goodsOfProduct = ({ read, vatOf }: GoodsSource, product: string): Goods =>
  toGoods(
    read.one<GoodsRow>(
      `${GOODS_FROM} p.id = ? AND v.deleted_at IS NULL ORDER BY v.created_at, v.id LIMIT 1`,
      product
    ) as GoodsRow,
    vatOf
  );

/** The cards as the documents read them. */
const documentItems = (source: GoodsSource): ItemSource => ({
  get: (variant) => {
    const goods = goodsOf(source, variant);
    return goods === null
      ? null
      : {
          code: goods.code,
          name: goods.name,
          unitCode: goods.unitCode,
          unitPrice: goods.salePrice as Price4 | null,
          vatRate: goods.vatRate as never,
          withholding:
            goods.withholding === null ? null : { code: goods.withholding },
          tracksStock: goods.tracked,
        };
  },
});

/** Why goods moved, by the document they moved on; every other one is a purchase or a sale. */
const RETURN_KINDS: Readonly<Record<string, string>> = {
  sales_return: "sales_return",
  purchase_return: "purchase_return",
};

type StockWriter = {
  readonly data: DataContext;
  readonly stock: StockService;
  readonly warehouse: () => WarehouseId;
};

/**
 * The goods of a document, inside its own write: out or in once it is final, back once it is
 * cancelled. What came in is valued at what its line cost, before VAT, in lira.
 */
const moveDocumentStock = (
  { data, stock, warehouse }: StockWriter,
  event: CommercialDocumentEvent
): void => {
  const takeBack = (line: StockLine): void => {
    stock.reverse({ type: LINE, id: line.lineId });
  };
  if (
    event.type === "commercialdocument.cancelled" ||
    event.type === "commercialdocument.rejected"
  ) {
    event.stock.forEach(takeBack);
    return;
  }
  // The other events belong to orders and quotes, which these books do not write.
  const { document, stock: moved } = event as Extract<
    CommercialDocumentEvent,
    { readonly type: "commercialdocument.finalized" }
  >;
  const costs = new Map(
    document.lines.map(({ baseAmount, id, quantity }) => [
      id,
      // Kuruş over ten-thousandths of a unit, in ten-thousandths of a lira.
      Math.round((baseAmount * (document.rate as number)) / quantity),
    ])
  );
  data.transaction(() => {
    for (const { effect, item, lineId, quantity } of moved)
      stock.post({ type: LINE, id: lineId }, [
        {
          variantId: item.id as VariantId,
          warehouseId: warehouse(),
          direction: effect === "in" ? 1 : -1,
          quantity,
          kind:
            RETURN_KINDS[document.type] ??
            (effect === "in" ? "receipt" : "issue"),
          date: document.date,
          ...(effect === "in" ? { unitCost: costs.get(lineId) as Price4 } : {}),
        },
      ]);
  });
};

export type { Goods, GoodsSource };
export {
  DOCUMENT_ITEM,
  documentItems,
  goodsOf,
  goodsOfProduct,
  LINE,
  moveDocumentStock,
};
