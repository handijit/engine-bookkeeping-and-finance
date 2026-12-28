import type { Price4, Qty4 } from "@handijitcom/decimal";
import type {
  GroupId,
  ProductDetail,
  ProductId,
  ProductInput,
} from "@handijitcom/domain-product";
import { productRecord } from "@handijitcom/domain-product/sqlite";
import type { ProductRecordChange } from "@handijitcom/domain-product/sqlite";
import { ITEM_LABEL_SIZES } from "@handijitcom/domain-stock";
import type {
  ItemLabelSize,
  MovementId,
  WarehouseId,
} from "@handijitcom/domain-stock";
import {
  PRODUCT,
  PRODUCT_GROUP,
  SETTING,
  WAREHOUSE,
} from "@handijitcom/engine-bookkeeping-and-finance";
import { uniqueKey } from "@handijitcom/data";
import { readCell } from "@handijitcom/engine-kit";
import type {
  FieldDef,
  RecordImportReport,
  RecordImportRequest,
  RecordService,
} from "@handijitcom/engine-kit";
import {
  fieldOf,
  operation,
  operationTable,
  withColumns,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { hit, IN, refuse } from "../kit";
import { COUNT_STOCK, HAND_STOCK, OPENING_STOCK } from "../world";
import type { BookkeepingWorld } from "../world";
import { productColumns } from "../list-columns";

/** Goods entering or leaving a warehouse inside the caller's transaction. */
type StockMoveInput = {
  readonly product: string;
  readonly quantity: number;
  readonly direction: 1 | -1;
  readonly kind: string;
  readonly source: { readonly type: string; readonly id: string };
  readonly warehouse?: string | undefined;
  readonly unitCost?: number | null;
  readonly note?: string;
};

/** What the other modules and a sector call inside their own transaction. */
type CatalogFaces = {
  readonly stockMoveWithin: (
    moves: readonly StockMoveInput[]
  ) => readonly MovementId[];
};

type Head = {
  readonly variant: string;
  readonly name: string;
  readonly tracked: number;
};

const HEAD_SQL = `SELECT v.id AS variant, p.name AS name, p.track_stock AS tracked
  FROM product_product p JOIN product_variant v ON v.product_id = p.id AND v.deleted_at IS NULL
  WHERE p.id = ? AND p.deleted_at IS NULL ORDER BY v.created_at, v.id LIMIT 1`;

const headOf = ({ read }: BookkeepingWorld, product: string): Head =>
  read.one<Head>(HEAD_SQL, product) ??
  refuse("NOT_FOUND", "Ürün bulunamadı.", { field: "product" });

/** The hand-made faces of the stock the engine's modules share. */
const createCatalogFaces = (world: BookkeepingWorld): CatalogFaces => ({
  stockMoveWithin: (moves) =>
    moves.flatMap(
      ({
        direction,
        kind,
        note = "",
        product,
        quantity,
        source,
        unitCost = null,
        warehouse = world.warehouse(),
      }) => {
        const head = headOf(world, product);
        if (head.tracked === 0)
          refuse("WRONG_STATUS", `${head.name} için stok takibi kapalı.`, {
            field: "product",
          });
        return world.stock.post(source, [
          {
            variantId: head.variant as never,
            warehouseId: warehouse as WarehouseId,
            direction,
            quantity: quantity as Qty4,
            kind,
            isManual: true,
            occurredAt: world.clock.now(),
            note,
            ...(unitCost === null ? {} : { unitCost: unitCost as Price4 }),
          },
        ]);
      }
    ),
});

/** `catalog`: the goods and services, their groups, the warehouses and the light stock. */
const catalogModule = (
  world: BookkeepingWorld,
  { stockMoveWithin }: CatalogFaces
): OperationTable => {
  const {
    data,
    item,
    operations,
    product,
    program,
    read,
    record,
    registry,
    sequences,
    settings,
    stock,
    warehouse: mainWarehouse,
  } = world;

  const handSource = (type: string) => ({
    type,
    id: sequences.next(HAND_STOCK, { prefix: "SH", width: 6 }).text,
  });

  // --- Ürün -------------------------------------------------------------------------------
  const withFields = (
    draft: ProductInput,
    { value }: ProductRecordChange
  ): ProductInput => ({
    ...draft,
    exemptionCode: (value("exemption") ?? null) as string | null,
    withholdingCode: (value("withholding") ?? null) as string | null,
    ...(value("kind") === "service"
      ? {}
      : { trackStock: value("track_stock") !== false }),
  });
  const openingSource = (id: string) => ({ type: OPENING_STOCK, id });
  const saveStock = (id: string, { card, values }: ProductRecordChange) => {
    const opening = values["opening_stock"] ?? null;
    const isTracked = headOf(world, id).tracked === 1;
    if (isTracked && Object.hasOwn(values, "critical"))
      item.settings({
        product: id as ProductId,
        critical: values["critical"] as Qty4 | null,
      });
    if (opening === null) return;
    if (card !== null)
      refuse(
        "WRONG_STATUS",
        "Açılış stoğu yalnız yeni üründe yazılır; var olan ürünü sayımla düzeltin.",
        { field: "opening_stock" }
      );
    if (!isTracked)
      refuse("INVALID", "Stok takibi kapalı kartta açılış stoğu olmaz.", {
        field: "opening_stock",
      });
    stockMoveWithin([
      {
        product: id,
        quantity: opening as number,
        direction: 1,
        kind: "opening",
        source: openingSource(id),
        unitCost: (values["purchase_price"] ?? null) as number | null,
      },
    ]);
  };
  const criticalOf = (variant: string): number | null =>
    read.one<{ critical: number | null }>(
      `SELECT min_qty AS critical FROM stock_item_policy
        WHERE variant_id = ? AND warehouse_id = ? AND deleted_at IS NULL`,
      variant,
      mainWarehouse()
    )?.critical ?? null;

  const products = productRecord(data, product, {
    kinds: ["stock", "service"],
    codePrefix: ({ value }) => (value("kind") === "service" ? "H" : "U"),
    priceIncludesVat: program.pricesIncludeVat,
    onHand: item.onHand,
    extra: {
      read: (card: ProductDetail) => {
        const { id } = card.variants[0] as ProductDetail["variants"][number];
        const critical = card.trackStock ? criticalOf(id) : null;
        return {
          exemption: card.exemptionCode,
          withholding: card.withholdingCode,
          track_stock: card.trackStock,
          critical,
          opening_stock: null,
          is_critical: critical !== null && stock.onHand(id) < critical,
        };
      },
      input: withFields,
      save: saveStock,
      undoInsert: (id) => {
        stock.reverse(openingSource(id));
      },
      filter: (filters) =>
        filters["critical"] === true ? item.belowCritical() : null,
    },
  }) as unknown as RecordService;

  const productOps = record(
    PRODUCT as never,
    withColumns(products, productColumns(world))
  );
  /** What a mapped cell of a row that comes in says of a field; null when it says nothing. */
  const importCell = (
    { mapping, rows }: RecordImportRequest,
    index: number,
    name: "critical" | "kind" | "track_stock"
  ): unknown => {
    const column = mapping[name] ?? null;
    const cell = column === null ? null : (rows[index]?.[column] ?? null);
    // An empty yes or no is no "no": the field's own value, or the card's, stands.
    if (cell === null || String(cell).trim() === "") return null;
    // A row with a cell that cannot be read does not come in, so this one can.
    const { value } = readCell(PRODUCT.fields[name] as FieldDef, cell) as {
      readonly value: unknown;
    };
    return value;
  };
  /** The dry run says of each row whose critical level is left out because no stock is kept. */
  const previewImport = (input?: unknown): RecordImportReport => {
    const report = productOps["catalog.product:import-preview"]?.(
      input
    ) as RecordImportReport;
    const request = input as RecordImportRequest;
    let left = 0;
    const rows = report.rows.map((row, index) => {
      if (
        (row.action !== "create" && row.action !== "update") ||
        importCell(request, index, "critical") === null
      )
        return row;
      const card =
        row.action === "update" ? products.get(row.id as string) : null;
      const kind = importCell(request, index, "kind") ?? card?.["kind"];
      const isTracked =
        kind !== "service" &&
        (importCell(request, index, "track_stock") ?? card?.["track_stock"]) !==
          false;
      if (isTracked) return row;
      left += 1;
      return {
        ...row,
        warnings: [
          ...row.warnings,
          {
            field: "critical",
            message: "Stok takibi kapalı, kritik seviye alınmadı.",
          },
        ],
      };
    });
    return { ...report, warningCount: report.warningCount + left, rows };
  };

  // --- Grup -------------------------------------------------------------------------------
  const listed = <T extends { readonly name: string }>(
    rows: readonly T[],
    {
      limit,
      offset,
      search,
    }: {
      readonly search: string;
      readonly offset: number;
      readonly limit: number;
    }
  ) => {
    const wanted = uniqueKey(search);
    const found = rows.filter(({ name }) => uniqueKey(name).includes(wanted));
    return { rows: found.slice(offset, offset + limit), total: found.length };
  };
  const groupRows = () =>
    product.groups.list().map((group) => ({
      id: group.id as string,
      version: group.version,
      created_at: "",
      updated_at: "",
      deleted_at: null,
      name: group.name,
      parent: group.parentId,
      product_count: group.productCount,
    }));
  const groups: RecordService = {
    list: (query) => listed(groupRows(), query),
    get: (id) => groupRows().find((row) => row.id === id) ?? null,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      return product.groups.save({
        id: id as GroupId | null,
        ...(version === null ? {} : { version }),
        name: value("name") as string,
        parentId: (value("parent") ?? null) as GroupId | null,
      });
    },
    remove: ({ id }, previous) => {
      if ((previous["product_count"] as number) > 0)
        refuse(
          "WRONG_STATUS",
          "Bu grupta ürün var. Önce ürünleri başka bir gruba taşıyın."
        );
      product.groups.remove(id as GroupId);
    },
  };

  // --- Depo -------------------------------------------------------------------------------
  const warehouseRows = () =>
    stock.warehouses.list().map((row) => ({
      id: row.id as string,
      version: row.version,
      created_at: "",
      updated_at: "",
      deleted_at: null,
      code: row.code,
      name: row.name,
      kind: row.kind,
      value: row.value,
    }));
  /** Nobody needs a depot's code, so an unwritten one is the first free number. */
  const freeWarehouseCode = (): string => {
    const taken = new Set(stock.warehouses.list().map(({ code }) => code));
    let next = 1;
    while (taken.has(String(next))) next += 1;
    return String(next);
  };
  const warehouses: RecordService = {
    list: (query) => listed(warehouseRows(), query),
    get: (id) => warehouseRows().find((row) => row.id === id) ?? null,
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      return stock.warehouses.save({
        id: id as WarehouseId | null,
        ...(version === null ? {} : { version }),
        code: (value("code") as string | null) || freeWarehouseCode(),
        name: value("name") as string,
        kind: value("kind") as "store" | "warehouse",
      });
    },
    remove: ({ id }) => {
      if (id === mainWarehouse()) refuse("WRONG_STATUS", "Ana depo silinemez.");
      stock.warehouses.remove(id as WarehouseId);
    },
  };

  registry.sources.push({
    module: "catalog",
    find: (text, limit) =>
      product.variants
        .pick(text, limit)
        .map((row) => hit("product", row.productId, row.name, row.code)),
  });

  // --- Sayım ------------------------------------------------------------------------------
  const onHandIn = (variant: string, warehouse: string): number =>
    read.one<{ quantity: number }>(
      "SELECT quantity FROM stock_summary WHERE variant_id = ? AND warehouse_id = ?",
      variant,
      warehouse
    )?.quantity ?? 0;

  const moveInput = z.object({
    product: IN.id,
    quantity: IN.quantity,
    warehouse: IN.id.optional(),
    note: IN.note,
  });
  const productInput = z.object({ product: IN.id });

  return {
    ...record(PRODUCT_GROUP as never, groups),
    ...record(WAREHOUSE as never, warehouses),
    ...productOps,
    "catalog.product:import-preview": previewImport,
    ...operationTable(operations, "catalog", {
      "catalog.stock.view": operation({
        input: productInput,
        run: ({ product: id }) => item.view({ product: id as ProductId }),
      }),
      "catalog.stock.movements": operation({
        input: productInput.extend({
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(200).default(50),
        }),
        run: ({ product: id, ...page }) =>
          item.movements({ product: id as ProductId, ...page }),
      }),
      "catalog.stock.enter": operation({
        input: moveInput.extend({
          unit_cost: z.number().int().min(0).max(1e13).nullable().default(null),
        }),
        write: true,
        run: ({ unit_cost: unitCost, ...move }) => ({
          ids: stockMoveWithin([
            {
              ...move,
              unitCost,
              direction: 1,
              kind: "adjustment_in",
              source: handSource(HAND_STOCK),
            },
          ]),
        }),
      }),
      "catalog.stock.out": operation({
        input: moveInput,
        write: true,
        run: (move) => ({
          ids: stockMoveWithin([
            {
              ...move,
              direction: -1,
              kind: "adjustment_out",
              source: handSource(HAND_STOCK),
            },
          ]),
        }),
      }),
      "catalog.stock.transfer": operation({
        input: moveInput
          .omit({ warehouse: true })
          .extend({ from: IN.id, to: IN.id })
          .refine(({ from, to }) => from !== to, {
            path: ["to"],
            message: "Başka bir depo seçin.",
          }),
        write: true,
        run: ({ from, to, ...move }) => {
          const source = handSource(HAND_STOCK);
          return {
            ids: stockMoveWithin([
              {
                ...move,
                source,
                warehouse: from,
                direction: -1,
                kind: "transfer_out",
              },
              {
                ...move,
                source,
                warehouse: to,
                direction: 1,
                kind: "transfer_in",
              },
            ]),
          };
        },
      }),
      "catalog.stock.settings": operation({
        input: productInput.extend({
          critical: z.number().int().min(0).nullable(),
        }),
        undo: "Kritik seviye",
        run: ({ critical, product: id }) => {
          item.settings({
            product: id as ProductId,
            critical: critical as Qty4 | null,
          });
          return {};
        },
      }),
      "catalog.stock.reverse": operation({
        input: z.object({ movement: IN.id }),
        write: true,
        run: ({ movement }) => {
          const { id = "", type = "" } =
            read.one<{ type: string; id: string }>(
              "SELECT source_type AS type, source_id AS id FROM stock_movement WHERE id = ?",
              movement
            ) ?? {};
          if (type !== HAND_STOCK)
            refuse(
              "WRONG_STATUS",
              "Yalnız elle yazılan stok hareketi buradan geri alınır."
            );
          return { ids: stock.reverse({ type, id }) };
        },
      }),
      // Drawn whole: the size is the asked one, else the setting's.
      "catalog.stock.label": operation({
        input: productInput.extend({
          count: z.number().int().min(1).max(500).default(1),
          size: z.enum(ITEM_LABEL_SIZES).optional(),
        }),
        run: ({ count, product: id, size }) =>
          item.itemLabel({
            product: id as ProductId,
            count,
            size: size ?? (settings.read(SETTING.labelSize) as ItemLabelSize),
          }),
      }),
      "catalog.count.sheet": operation({
        input: z.object({
          warehouse: IN.id.optional(),
          group: IN.id.nullable().default(null),
        }),
        run: ({ group, warehouse = mainWarehouse() }) => ({
          warehouse,
          rows: read.all(
            `SELECT p.id AS product, p.code, p.name, u.symbol AS unit,
                (SELECT b.code FROM product_barcode b WHERE b.variant_id = v.id
                  AND b.deleted_at IS NULL ORDER BY b.created_at, b.id LIMIT 1) AS barcode,
                COALESCE(s.quantity, 0) AS on_hand
              FROM product_product p
              JOIN product_variant v ON v.product_id = p.id AND v.deleted_at IS NULL
              JOIN product_unit u ON u.id = p.base_unit_id
              LEFT JOIN stock_summary s ON s.variant_id = v.id AND s.warehouse_id = ?
              WHERE p.deleted_at IS NULL AND p.status = 'active' AND p.track_stock = 1
                AND (? IS NULL OR p.group_id = ?)
              ORDER BY p.name_sort, p.id`,
            warehouse,
            group,
            group
          ),
        }),
      }),
      "catalog.count.apply": operation({
        input: z.object({
          warehouse: IN.id,
          note: IN.note,
          rows: z
            .array(
              z.object({
                product: IN.id,
                on_hand: z.number().int(),
                counted: z.number().int().min(0).max(1e13),
              })
            )
            .min(1, "Sayılan ürün yok."),
        }),
        write: true,
        run: ({ note, rows, warehouse }) => {
          const source = handSource(COUNT_STOCK);
          const differences = rows.flatMap(
            ({ counted, on_hand: system, product: id }) => {
              const { name, variant } = headOf(world, id);
              // What was counted and what moved meanwhile cannot be told apart afterwards.
              if (onHandIn(variant, warehouse) !== system)
                refuse(
                  "CONFLICT",
                  `${name} sayılırken stok hareketi gördü; listeyi yenileyip bu ürünü yeniden sayın.`
                );
              const difference = counted - system;
              return difference === 0 ? [] : [{ product: id, difference }];
            }
          );
          stockMoveWithin(
            differences.map(({ difference, product: id }) => ({
              product: id,
              quantity: Math.abs(difference),
              direction: difference > 0 ? 1 : -1,
              kind: difference > 0 ? "count_surplus" : "count_shortage",
              source,
              warehouse,
              note,
            }))
          );
          return {
            surplus: differences.filter((row) => row.difference > 0).length,
            shortage: differences.filter((row) => row.difference < 0).length,
            same: rows.length - differences.length,
          };
        },
      }),
    }),
  };
};

export type { CatalogFaces, StockMoveInput };
export { catalogModule, createCatalogFaces };
