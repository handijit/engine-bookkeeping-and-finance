import { describe, expect, it } from "vitest";

import { openBooks } from "../support/books";

const ONE = 10_000;

const openShop = () => {
  const books = openBooks();
  const onHand = (id: string) => books.get("catalog.product", id).on_hand;
  const move = (channel: string, input: object) =>
    books.call<{ ids: string[] }>(`catalog.stock.${channel}`, input).ids;
  return { ...books, onHand, move };
};

describe("a product", () => {
  it("opens with its stock, its critical level and its withholding", () => {
    const books = openShop();
    const tea = books.product("Çay", {
      opening_stock: 5 * ONE,
      critical: 6 * ONE,
      purchase_price: 100_000,
    });
    expect(tea).toMatchObject({
      code: "U000001",
      on_hand: 5 * ONE,
      critical: 6 * ONE,
      is_critical: true,
      track_stock: true,
    });
    expect(
      books.product("Taşıma", { kind: "service", withholding: "624" })
    ).toMatchObject({
      code: "H000001",
      withholding: "624",
      track_stock: false,
      critical: null,
    });
    const critical = { filters: { critical: true } };
    expect(books.list("catalog.product", critical)).toHaveLength(1);
    const lowered = books.save("catalog.product", { critical: null }, tea);
    expect(lowered).toMatchObject({ critical: null, is_critical: false });
    expect(books.list("catalog.product", critical)).toEqual([]);
    expect(books.call("shell.search", { text: "çay" })).toMatchObject([
      { kind: "product", title: "Çay" },
    ]);
  });

  it("says why a card has no VAT, only while it has none", () => {
    const books = openShop();
    const reason = () =>
      books.call<{ exemptionCode: string | null }[]>("billing.goods.find", {
        search: "Kitap",
      })[0]?.exemptionCode;
    const book = books.product("Kitap", { vat_rate: 0, exemption: "351" });
    expect(book).toMatchObject({ vat_rate: 0, exemption: "351" });
    expect(reason()).toBe("351");
    const taxed = books.save("catalog.product", { vat_rate: 1_000 }, book);
    expect(taxed).toMatchObject({ exemption: null });
    expect(reason()).toBeNull();
  });

  it("keeps no stock when it does not follow it", () => {
    const books = openShop();
    const refused = (input: object) =>
      books.refused("catalog.product:save", {
        name: "Bardak",
        track_stock: false,
        ...input,
      })?.fields?.[0]?.field;
    expect(refused({ opening_stock: ONE })).toBe("opening_stock");
    // A critical level is not asked of it: one it had goes with the stock it kept.
    const loose = books.product("Bardak", { critical: ONE });
    expect(
      books.save("catalog.product", { track_stock: false }, loose)
    ).toMatchObject({ track_stock: false, critical: null });
    expect(
      books.refused("catalog.stock.enter", { product: loose.id, quantity: ONE })
    ).toMatchObject({ code: "WRONG_STATUS" });
  });

  it("takes its opening stock only when new", () => {
    const books = openShop();
    const tea = books.product("Çay");
    expect(
      books.refused("catalog.product:save", {
        id: tea.id,
        version: tea.version,
        opening_stock: ONE,
      })
    ).toMatchObject({ code: "WRONG_STATUS" });
  });

  it("comes in from a spreadsheet with its stock and goes back whole", () => {
    const books = openShop();
    const { batchId } = books.call<{ batchId: number }>(
      "catalog.product:import-commit",
      {
        fileName: "stok.xlsx",
        rows: [
          ["Çay", 12, 45.5],
          ["Şeker", null, 30],
        ],
        mapping: { name: 0, opening_stock: 1, sale_price: 2 },
      }
    );
    expect(books.list("catalog.product").map((row) => row.on_hand)).toEqual([
      12 * ONE,
      0,
    ]);
    books.answer("catalog.product:import-undo", batchId);
    expect(books.list("catalog.product")).toEqual([]);
    expect(
      books.read("SELECT SUM(direction * quantity) AS left FROM stock_movement")
    ).toEqual([{ left: 0 }]);
  });

  it("says of a file's critical level that goods without stock leave it out", () => {
    const books = openShop();
    books.product("Poşet", { barcode: "8690000000036", track_stock: false });
    const input = {
      fileName: "stok.xlsx",
      rows: [
        ["Çay", "Ürün", "Evet", 5, null],
        ["Bardak", "Ürün", "Hayır", 5, null],
        ["Demleme", "Hizmet", null, 5, null],
        ["Tabak", "Ürün", "Hayır", null, null],
        ["Şeker", "Yok böyle", "Hayır", 5, null],
        ["Poşet", null, null, 5, "8690000000036"],
        // Nothing said of its stock: it is followed, as of goods entered by hand.
        ["Kaşık", "Ürün", null, 5, null],
      ],
      mapping: {
        name: 0,
        kind: 1,
        track_stock: 2,
        critical: 3,
        barcode: 4,
      },
    };
    type Report = {
      warningCount: number;
      rows: {
        action: string;
        warnings: object[];
        candidates: { id: string }[];
      }[];
    };
    const left = [
      {
        field: "critical",
        message: "Stok takibi kapalı, kritik seviye alınmadı.",
      },
    ];
    const first = books.call<Report>("catalog.product:import-preview", input);
    const bag = first.rows[5]?.candidates[0]?.id as string;
    const choices = [
      { row: 6, action: "skip" },
      { row: 7, action: "update", id: bag },
    ];
    const preview = books.call<Report>("catalog.product:import-preview", {
      ...input,
      choices,
    });
    expect(
      preview.rows.map(({ action, warnings }) => [action, warnings])
    ).toEqual([
      ["create", []],
      ["create", left],
      ["create", left],
      ["create", []],
      ["skip", []],
      ["update", left],
      ["create", []],
    ]);
    expect(preview.warningCount).toBe(3);
    // The goods come in all the same; a request that is wrong is refused as before.
    books.call("catalog.product:import-commit", { ...input, choices });
    expect(
      books
        .list("catalog.product")
        .map((row) => [row.name, row.critical])
        .sort()
    ).toEqual([
      ["Bardak", null],
      ["Demleme", null],
      ["Kaşık", 5 * ONE],
      ["Poşet", null],
      ["Tabak", null],
      ["Çay", 5 * ONE],
    ]);
    expect(() => books.call("catalog.product:import-preview", {})).toThrow(
      "Girilen bilgiler geçerli değil"
    );
  });

  it("knows the goods a file brings again by their barcode", () => {
    const books = openShop();
    books.product("Çay", { barcode: "8690000000012" });
    const { rows } = books.call<{
      rows: { candidates: { title: string }[] }[];
    }>("catalog.product:import-preview", {
      fileName: "stok.xlsx",
      rows: [
        ["Demlik çay", "8690000000012"],
        ["Şeker", "8690000000029"],
      ],
      mapping: { name: 0, barcode: 1 },
    });
    expect(
      rows.map(({ candidates }) => candidates.map(({ title }) => title))
    ).toEqual([["Çay"], []]);
  });

  it("has a group, which goes only when it is empty", () => {
    const books = openShop();
    const drinks = books.save("catalog.group", { name: "İçecek" });
    const hot = books.save("catalog.group", {
      name: "Sıcak",
      parent: drinks.id,
    });
    const tea = books.product("Çay", { group: hot.id });
    expect(books.list("catalog.group", { search: "sic" })).toMatchObject([
      { name: "Sıcak", product_count: 1 },
    ]);
    const remove = () =>
      books.refused("catalog.group:remove", {
        id: hot.id,
        version: books.get("catalog.group", hot.id).version,
      });
    expect(remove()).toMatchObject({ code: "WRONG_STATUS" });
    books.save("catalog.product", { group: null }, tea);
    expect(books.save("catalog.group", { name: "Sıcaklar" }, hot).name).toBe(
      "Sıcaklar"
    );
    expect(remove()).toBeNull();
  });
});

describe("the light stock", () => {
  it("numbers a depot whose code nobody wrote", () => {
    const books = openShop();
    const [one, two] = ["Arka depo", "Yan depo"].map((name) =>
      books.save("catalog.warehouse", { name, kind: "warehouse" })
    );
    expect(one?.["code"]).not.toBe("");
    expect(two?.["code"]).not.toBe(one?.["code"]);
  });

  it("enters, leaves, moves between warehouses and is taken back", () => {
    const books = openShop();
    const tea = books.product("Çay", { opening_stock: 10 * ONE });
    const [main] = books.list("catalog.warehouse");
    const branch = books.save("catalog.warehouse", {
      code: "SUBE",
      name: "Şube",
      kind: "store",
    });
    books.move("enter", {
      product: tea.id,
      quantity: 5 * ONE,
      unit_cost: 20_000,
    });
    const [broken] = books.move("out", {
      product: tea.id,
      quantity: 2 * ONE,
      note: "Kırıldı",
    });
    books.move("transfer", {
      product: tea.id,
      quantity: 4 * ONE,
      from: main?.id,
      to: branch.id,
    });
    const view = books.call<{ locations: unknown }>("catalog.stock.view", {
      product: tea.id,
    });
    expect(view.locations).toMatchObject([
      { warehouse: "Merkez depo", onHand: 9 * ONE },
      { warehouse: "Şube", onHand: 4 * ONE },
    ]);
    books.call("catalog.stock.reverse", { movement: broken });
    expect(books.onHand(tea.id)).toBe(15 * ONE);
    const { rows, total } = books.call<{
      rows: {
        id: string;
        kind: string;
        document: { label: string; movement: string; canReverse: boolean };
      }[];
      total: number;
    }>("catalog.stock.movements", { product: tea.id });
    expect(total).toBeGreaterThanOrEqual(5);
    const lineOf = (id: unknown) => rows.find((row) => row.id === id)?.document;
    // A line taken back is not offered again; the opening is never the page's to take back.
    expect(lineOf(broken)).toEqual({
      label: "Elle girilen",
      movement: broken,
      canReverse: false,
    });
    expect(
      rows.filter(({ document }) => document.canReverse).length
    ).toBeGreaterThan(0);
    const opening = rows.find(({ kind }) => kind === "opening");
    expect(opening?.document).toMatchObject({
      label: "Açılış",
      canReverse: false,
    });
    for (const movement of [opening?.id, "yok"])
      expect(
        books.refused("catalog.stock.reverse", { movement })
      ).toMatchObject({ code: "WRONG_STATUS" });
    expect(
      books.refused("catalog.stock.transfer", {
        product: tea.id,
        quantity: ONE,
        from: branch.id,
        to: branch.id,
      })
    ).toMatchObject({ code: "INVALID" });
    expect(
      books.refused("catalog.stock.enter", { product: "yok", quantity: ONE })
    ).toMatchObject({ code: "NOT_FOUND" });
  });

  it("keeps the main warehouse and lets an empty one go", () => {
    const books = openShop();
    const [main] = books.list("catalog.warehouse");
    const extra = books.save("catalog.warehouse", {
      code: "EK",
      name: "Ek depo",
      kind: "warehouse",
    });
    expect(
      books.save("catalog.warehouse", { name: "Yan depo" }, extra)
    ).toMatchObject({ name: "Yan depo" });
    const remove = (id = "") =>
      books.refused("catalog.warehouse:remove", {
        id,
        version: books.get("catalog.warehouse", id).version,
      });
    expect(remove(main?.id)).toMatchObject({ code: "WRONG_STATUS" });
    expect(remove(extra.id)).toBeNull();
  });

  it("sets the critical level and prints a label in the size chosen", () => {
    const books = openShop();
    const tea = books.product("Çay", { barcode: "8690000000012" });
    books.call("catalog.stock.settings", { product: tea.id, critical: ONE });
    expect(books.get("catalog.product", tea.id).critical).toBe(ONE);
    const label = (input: object = {}) =>
      books.call("catalog.stock.label", { product: tea.id, ...input });
    expect(label()).toMatchObject({ widthMm: 40, heightMm: 30 });
    expect(label({ size: "60x40", count: 2 })).toMatchObject({ widthMm: 60 });
    books.call("core.settings.save", {
      key: "catalog.labelSize",
      value: "60x40",
    });
    expect(label()).toMatchObject({ widthMm: 60 });
  });
});

describe("a count", () => {
  type Sheet = {
    warehouse: string;
    rows: { product: string; name: string; on_hand: number }[];
  };
  it("writes only the differences", () => {
    const books = openShop();
    const group = books.save("catalog.group", { name: "İçecek" });
    const tea = books.product("Çay", {
      opening_stock: 10 * ONE,
      group: group.id,
    });
    const sugar = books.product("Şeker", { opening_stock: 3 * ONE });
    const salt = books.product("Tuz", { opening_stock: 2 * ONE });
    books.product("Nakliye", { kind: "service" });
    const sheet = books.call<Sheet>("catalog.count.sheet", {});
    expect(sheet.rows.map(({ name }) => name)).toEqual(["Çay", "Şeker", "Tuz"]);
    expect(
      books.call<Sheet>("catalog.count.sheet", { group: group.id }).rows
    ).toHaveLength(1);
    const counted: Record<string, number> = {
      [tea.id]: 12 * ONE,
      [sugar.id]: ONE,
      [salt.id]: 2 * ONE,
    };
    const request = {
      warehouse: sheet.warehouse,
      rows: sheet.rows.map(({ on_hand, product }) => ({
        product,
        on_hand,
        counted: counted[product],
      })),
    };
    expect(books.call("catalog.count.apply", request)).toEqual({
      surplus: 1,
      shortage: 1,
      same: 1,
    });
    expect([tea, sugar, salt].map(({ id }) => books.onHand(id))).toEqual([
      12 * ONE,
      ONE,
      2 * ONE,
    ]);
    // The same sheet again: what it was drawn from is no longer there.
    expect(books.refused("catalog.count.apply", request)).toMatchObject({
      code: "CONFLICT",
    });
  });
});

describe("the reports of the stock", () => {
  it("value it and list the prices", () => {
    const books = openShop();
    books.product("Çay", {
      opening_stock: 5 * ONE,
      purchase_price: 100_000,
      sale_price: 150_000,
      critical: 6 * ONE,
    });
    const page = (id: string, filters: object = {}) =>
      books.call<{ rows: { values: object }[] }>("dashboard.report.page", {
        id,
        request: { filters },
      }).rows;
    expect(page("catalog.stock", { critical: true })).toMatchObject([
      { values: { on_hand: 5 * ONE, stock_value: 5_000 } },
    ]);
    expect(page("catalog.prices")).toMatchObject([
      { values: { sale_price: 150_000, vat_rate: 2_000 } },
    ]);
  });
});
