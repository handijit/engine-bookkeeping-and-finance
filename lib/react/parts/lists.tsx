import { RecordListSettings } from "@handijitcom/app-kit/program-react";
import {
  CATEGORY_KINDS,
  DOCUMENT_TYPES,
  MOVEMENT_SIDES,
  QUICK_TEXT_SCOPES,
  TAG_TONES,
  WAREHOUSE_KINDS,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type { FC } from "react";

import { moneyText, useBooks } from "../kit";

// The small lists the choice boxes are filled from, each a tab of the page it belongs to.

type Row = Readonly<Record<string, unknown>> & { readonly id: string };

const nameColumn = (label: string) => ({
  key: "name",
  label,
  isAlwaysVisible: true,
  render: (row: Row) => row["name"] as string,
});

const AccountGroupList: FC = () => {
  const { say } = useBooks();
  return (
    <RecordListSettings<Row>
      record="party.group"
      label={say("Cari grupları")}
      addLabel={say("Yeni cari grubu")}
      emptyMessage={say("Henüz cari grubu yok.")}
      columns={[nameColumn("Grup adı")]}
    />
  );
};

const TagList: FC = () => {
  const { choice } = useBooks();
  return (
    <RecordListSettings<Row>
      record="party.tag"
      label="Etiketler"
      addLabel="Yeni etiket"
      emptyMessage="Henüz etiket yok."
      columns={[
        nameColumn("Etiket"),
        {
          key: "tone",
          label: "Renk",
          render: (row) => choice(TAG_TONES, row["tone"]),
        },
      ]}
    />
  );
};

const CashCategoryList: FC = () => {
  const { choice } = useBooks();
  return (
    <RecordListSettings<Row>
      record="cash_category"
      label="Gelir ve gider türleri"
      addLabel="Yeni gelir gider türü"
      emptyMessage="Henüz gelir gider türü yok."
      fields={["name", "kind", "parent", "accounting_code"]}
      columns={[
        {
          // Named by its whole path; pressed, it opens the category.
          key: "name",
          label: "Ad",
          isAlwaysVisible: true,
          render: (row) => row["path"] as string,
        },
        {
          key: "kind",
          label: "Tür",
          readOnly: "final",
          render: (row) => choice(CATEGORY_KINDS, row["kind"]),
        },
        {
          key: "accounting_code",
          label: "Muhasebe hesap kodu",
          render: (row) => (row["accounting_code"] as string | null) ?? "–",
        },
      ]}
    />
  );
};

/** The sentences the quick movement fills itself with. */
const QuickTextList: FC = () => {
  const { choice } = useBooks();
  return (
    <RecordListSettings<Row>
      record="quick_text"
      label="Hazır açıklamalar"
      addLabel="Yeni hazır açıklama"
      emptyMessage="Henüz hazır açıklama yok."
      fields={[
        "text",
        "shortcut",
        "scope",
        "side",
        "default_amount",
        "sort_order",
      ]}
      columns={[
        {
          key: "text",
          label: "Açıklama",
          isAlwaysVisible: true,
          render: (row) => row["text"] as string,
        },
        {
          key: "shortcut",
          label: "Kısayol",
          render: (row) => (row["shortcut"] as string | null) || "–",
        },
        {
          key: "scope",
          label: "Kullanıldığı yer",
          render: (row) => choice(QUICK_TEXT_SCOPES, row["scope"]),
        },
        {
          key: "side",
          label: "Yön",
          render: (row) => choice(MOVEMENT_SIDES, row["side"]) || "–",
        },
        {
          key: "default_amount",
          label: "Tutar",
          isMoney: true,
          render: (row) => moneyText(row["default_amount"] as number | null),
        },
      ]}
    />
  );
};

/** What a line of the bank's statement is by the words it says. */
const MatchRuleList: FC = () => (
  <RecordListSettings<Row>
    record="match_rule"
    label="Eşleştirme kuralları"
    addLabel="Yeni eşleştirme kuralı"
    emptyMessage="Henüz eşleştirme kuralı yok. Ekstre satırını bir gelir gider türüyle eşleştirirken de kural yazabilirsiniz."
    fields={["pattern", "account", "party", "category", "note"]}
    columns={[
      {
        key: "pattern",
        label: "Açıklamada geçen",
        isAlwaysVisible: true,
        render: (row) => row["pattern"] as string,
      },
      {
        key: "target",
        label: "Ne sayılır",
        readOnly: "page",
        isAlwaysVisible: true,
        render: (row) => (row["target_name"] as string) || "–",
      },
      {
        key: "account",
        label: "Banka",
        render: (row) => (row["account_name"] as string) || "Hepsi",
      },
      {
        key: "note",
        label: "Not",
        render: (row) => (row["note"] as string | null) || "–",
      },
    ]}
  />
);

const ProductGroupList: FC = () => (
  <RecordListSettings<Row>
    record="catalog.group"
    label="Ürün grupları"
    addLabel="Yeni ürün grubu"
    emptyMessage="Henüz ürün grubu yok."
    fields={["name", "parent"]}
    columns={[
      nameColumn("Grup adı"),
      {
        key: "product_count",
        label: "Ürün",
        isNumeric: true,
        render: (row) => String(row["product_count"]),
      },
    ]}
  />
);

const WarehouseList: FC = () => {
  const { choice } = useBooks();
  return (
    <RecordListSettings<Row>
      record="catalog.warehouse"
      label="Depolar"
      addLabel="Yeni depo"
      emptyMessage="Henüz depo yok."
      fields={["code", "name", "kind"]}
      columns={[
        nameColumn("Depo"),
        { key: "code", label: "Kod", render: (row) => row["code"] as string },
        {
          key: "kind",
          label: "Tür",
          render: (row) => choice(WAREHOUSE_KINDS, row["kind"]),
        },
        {
          key: "value",
          label: "Stok değeri",
          isMoney: true,
          render: (row) => moneyText(row["value"] as number),
        },
      ]}
    />
  );
};

/** Ayarlar > Belge serileri: the letters a document's number starts with. */
const SeriesList: FC = () => {
  const { choice } = useBooks();
  return (
    <RecordListSettings<Row>
      record="series"
      label="Belge serileri"
      addLabel="Yeni belge serisi"
      emptyMessage="Henüz belge serisi yok."
      columns={[
        {
          key: "prefix",
          label: "Seri",
          isAlwaysVisible: true,
          render: (row) => row["prefix"] as string,
        },
        nameColumn("Ad"),
        {
          key: "document_type",
          label: "Belge türü",
          readOnly: "final",
          render: (row) => choice(DOCUMENT_TYPES, row["document_type"]),
        },
        {
          key: "is_default",
          label: "Kendiliğinden seçilir",
          render: (row) => (row["is_default"] === true ? "Evet" : "–"),
        },
        {
          key: "is_active",
          label: "Kullanımda",
          render: (row) => (row["is_active"] === true ? "Evet" : "Hayır"),
        },
      ]}
    />
  );
};

export {
  AccountGroupList,
  TagList,
  CashCategoryList,
  QuickTextList,
  MatchRuleList,
  ProductGroupList,
  WarehouseList,
  SeriesList,
};
