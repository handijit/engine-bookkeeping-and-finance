import { useLoad } from "@handijitcom/app-kit/program-react";
import { Combobox, Field } from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { moneyText, useBooks } from "../kit";

/** A card of Ürünler as a document's line takes it. */
type GoodsRow = {
  readonly variant: string;
  readonly itemType: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly unitCode: string;
  readonly vatRate: number;
  readonly purchaseVatRate: number;
  readonly exemptionCode: string | null;
  readonly withholding: string | null;
  /** In ten-thousandths of a lira; null while the card has no price. */
  readonly salePrice: number | null;
  readonly purchasePrice: number | null;
  /** In ten-thousandths of the unit; null for a card without stock. */
  readonly onHand: number | null;
};

const TYPED = "typed";

type GoodsPickerProps = {
  readonly isPurchase: boolean;
  /** Adds a card's line. */
  readonly onPick: (goods: GoodsRow) => void;
  /** Adds a line with what was typed, no card behind it. */
  readonly onType: (text: string) => void;
};

/** Satır ekle: a card by its name, code or barcode, or what was typed as it stands. */
const GoodsPicker: FC<GoodsPickerProps> = ({ isPurchase, onPick, onType }) => {
  const { call } = useBooks();
  const [search, setSearch] = useState("");
  // The box itself waits for the typing to pause; a second wait would pass an old answer as new.
  const asked = search.trim();
  const found = useLoad(
    () =>
      call<readonly GoodsRow[]>("billing.goods.find", {
        search: asked,
      }),
    [asked]
  );
  const rows = found.data ?? [];
  return (
    <Field label="Satır ekle">
      {(field) => (
        <Combobox
          {...field}
          label="Satır ekle"
          value={null}
          onSearch={setSearch}
          isLoading={found.isLoading}
          onChange={(value) => {
            if (value === TYPED) onType(asked);
            const goods = rows.find(({ variant }) => variant === value);
            if (goods !== undefined) onPick(goods);
            setSearch("");
          }}
          options={[
            ...rows.map((goods) => {
              const price = isPurchase ? goods.purchasePrice : goods.salePrice;
              return {
                value: goods.variant,
                label: goods.name,
                description: [
                  goods.code,
                  price === null
                    ? null
                    : `${moneyText(Math.round(price / 100))} / ${goods.unit}`,
                  goods.onHand === null
                    ? null
                    : `stok ${(goods.onHand / 10_000).toLocaleString("tr-TR")} ${goods.unit}`,
                ]
                  .filter(Boolean)
                  .join(" · "),
              };
            }),
            {
              value: TYPED,
              label: asked === "" ? "Boş satır ekle" : `“${asked}” yaz`,
              description: "Ürün kartı olmadan",
            },
          ]}
          labels={{
            placeholder: "Ürün ya da hizmet seçin",
            searchPlaceholder: "Ad, kod ya da barkod",
            emptyMessage: "Bu aramayla ürün yok.",
          }}
        />
      )}
    </Field>
  );
};

export type { GoodsRow };
export { GoodsPicker };
