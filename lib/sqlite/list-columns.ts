import { DOCUMENT_VOID } from "@handijitcom/engine-bookkeeping-and-finance";
import { columnReader, workText } from "@handijitcom/engine-kit/sqlite";
import type { ListColumns } from "@handijitcom/engine-kit/sqlite";

import type { BookkeepingWorld } from "./world";

// What a list says beside its record's own fields, so that a job is known without opening it. Each
// is read by one query for the page that is drawn; none of them orders its list.

type Data = Pick<BookkeepingWorld, "data">;

/** A cari's phone, by its account. */
const phoneColumns = ({ data }: Data): ListColumns => ({
  columns: ["phone"],
  of: ({ account }) => account,
  read: columnReader(
    data,
    `SELECT a.id AS id, c.phone_e164 AS phone FROM json_each(?1) j
      CROSS JOIN party_account a ON a.id = j.value
      JOIN party_contact c ON c.id = a.contact_id`
  ),
});

/** What a document is for, and what was taken off the whole of it, as it was said. */
const DOCUMENT_MORE = `SELECT d.id AS id, NULLIF(d.document_discount, 0) AS discount,
    d.discount_amount, d.discount_rate,
    (SELECT json_group_array(n.description) FROM (SELECT description
      FROM commercialdocument_line WHERE document_id = d.id AND deleted_at IS NULL ORDER BY position) n) AS names
  FROM json_each(?1) j CROSS JOIN commercialdocument_document d ON d.id = j.value`;
const documentColumns = ({ data }: Data): ListColumns => ({
  columns: ["contents", "discount", "discount_amount", "discount_rate"],
  read: columnReader(data, DOCUMENT_MORE, ({ names }) => ({
    contents: workText(names as string),
  })),
});

/** What a debt is for: the goods of its document. */
const dueColumns = ({ data }: Data): ListColumns => ({
  ...documentColumns({ data }),
  columns: ["contents"],
  of: ({ document }) => document,
});

/** What was last bought or sold with a cari, and the group it is in. */
const ACCOUNT_MORE = `SELECT a.id AS id, g.name AS group_name,
    (SELECT json_group_array(n.description) FROM commercialdocument_line n
      WHERE n.deleted_at IS NULL AND n.document_id = (SELECT doc.id FROM commercialdocument_document doc
        WHERE doc.account_id = a.id AND doc.finalized_at IS NOT NULL AND doc.deleted_at IS NULL
          AND NOT ${DOCUMENT_VOID} ORDER BY doc.date DESC, doc.created_at DESC LIMIT 1)) AS names
  FROM json_each(?1) j CROSS JOIN party_account a ON a.id = j.value
  JOIN party_contact c ON c.id = a.contact_id
  LEFT JOIN party_group g ON g.id = c.group_id`;
const accountColumns = ({ data }: Data): ListColumns => ({
  columns: ["last_work", "group_name"],
  read: columnReader(data, ACCOUNT_MORE, ({ names }) => ({
    last_work: workText(names as string | null),
  })),
});

/** The name of a product's group. */
const productColumns = ({ data }: Data): ListColumns => ({
  columns: ["group_name"],
  of: ({ group }) => group,
  read: columnReader(
    data,
    `SELECT g.id AS id, g.name AS group_name FROM json_each(?1) j
      CROSS JOIN product_group g ON g.id = j.value`
  ),
});

/** Whom a repeating record bills and where it is paid from. */
const recurringAccounts = ({ data }: Data): ListColumns => ({
  columns: ["account_name"],
  of: ({ account }) => account,
  read: columnReader(
    data,
    `SELECT a.id AS id, c.name AS account_name FROM json_each(?1) j
      CROSS JOIN party_account a ON a.id = j.value
      JOIN party_contact c ON c.id = a.contact_id`
  ),
});
const recurringPlaces = ({ data }: Data): ListColumns => ({
  columns: ["place_name"],
  of: ({ place }) => place,
  read: columnReader(
    data,
    `SELECT t.id AS id, t.name AS place_name FROM json_each(?1) j
      CROSS JOIN treasury_account t ON t.id = j.value`
  ),
});

export {
  accountColumns,
  documentColumns,
  dueColumns,
  phoneColumns,
  productColumns,
  recurringAccounts,
  recurringPlaces,
};
