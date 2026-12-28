import { movementKindLabel, PARTY_TEXTS } from "@handijitcom/domain-party";
import type {
  AccountStatement,
  AccountStatementRow,
  StatementSource,
} from "@handijitcom/domain-party";

/** What a statement's line is of when its record was taken back whole: it opens nothing. */
const NOTHING_TO_OPEN = "movement";

type Named = NonNullable<ReturnType<StatementSource>>;

/** The package's own words of a kind taken back ("Tahsilat iptali"), by the kind's name. */
const PACKAGE_WORDS: ReadonlyMap<string, string> = new Map(
  Object.entries(PARTY_TEXTS.cancelledKinds).map(([kind, words]) => [
    movementKindLabel(kind),
    words,
  ])
);

const cancelled = (words: string): string =>
  PACKAGE_WORDS.get(words) ?? `${words} iptali`;

/**
 * What a line taken back on a later day is called: "Satış faturası SFT-1" is "Satış faturası iptali
 * SFT-1" there, and a line that goes by its own words "Tüp (iptal)". Its type says so as well: the
 * paper and Excel write that one.
 */
const cancelledName = (named: Named): Named => {
  const { description, label, number, type } = named;
  const back = {
    ...named,
    ...(type === undefined ? {} : { type: cancelled(type) }),
  };
  if (number === "")
    return {
      ...back,
      label:
        type !== undefined && label === description
          ? `${label} (iptal)`
          : cancelled(label),
    };
  const at = label.indexOf(` ${number}`);
  return {
    ...back,
    label:
      at < 0
        ? `${label} (iptal)`
        : `${cancelled(label.slice(0, at))}${label.slice(at)}`,
  };
};

/** A row no source names goes by its kind; a devir is opened as one. */
const byKind = ({
  documentId,
  documentType,
  kind,
}: AccountStatementRow): Named => ({
  document: kind === "opening" ? kind : documentType,
  documentId,
  number: "",
  label: movementKindLabel(kind),
});

/**
 * The names of a statement's rows: each source's own, and of a row that takes one back that it
 * does, whatever its source is. Two rows of one name would puzzle who reads them.
 */
const statementNames = (
  { rows }: AccountStatement,
  sources: ReadonlyMap<string, StatementSource>
): ReadonlyMap<string, StatementSource> =>
  new Map(
    rows.map(({ documentType }) => [
      documentType,
      (documentId, row) => {
        const named = sources.get(documentType)?.(documentId, row) ?? null;
        return row.isReversal === true
          ? cancelledName(named ?? byKind(row))
          : named;
      },
    ])
  );

export { NOTHING_TO_OPEN, statementNames };
