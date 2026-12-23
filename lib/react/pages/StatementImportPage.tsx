import { useLoad, useTakenBack } from "@handijitcom/app-kit/program-react";
import {
  Page,
  PatternState,
  useLanding,
  useNavigation,
} from "@handijitcom/app-kit/react";
import {
  ImportWizard,
  recordTerms,
  RecordTextsProvider,
} from "@handijitcom/app-kit/records";
import type { ImportSheet } from "@handijitcom/app-kit/records";
import { detectHeaderRow } from "@handijitcom/data";
import type { WireCell } from "@handijitcom/data";
import {
  STATEMENT_COLUMNS,
  STATEMENT_FILE,
} from "@handijitcom/engine-bookkeeping-and-finance";
import type {
  RecordImportCommit,
  RecordImportReport,
  RecordImportRequest,
  RecordImportUndo,
} from "@handijitcom/engine-kit";
import type { FC } from "react";

import { useBooks } from "../kit";
import type { Route } from "../routes";

const textOf = (cell: WireCell): string =>
  cell === null ? "" : String(cell).trim();

/** How deep a bank's own heading lines may push the column titles down. */
const SCANNED = 30;

type Read = Omit<ImportSheet, "fileName" | "sheets"> & {
  readonly name: string;
};

/** A sheet from its column titles on: banks write the account's own lines above them. */
const sheetOf = (
  name: string,
  rows: readonly (readonly WireCell[])[]
): Read => {
  const at = detectHeaderRow(
    rows.slice(0, SCANNED).map((row) => row.map(textOf)),
    STATEMENT_COLUMNS,
    SCANNED
  );
  return {
    name,
    headers: (rows[at] ?? []).map(textOf),
    rows: rows.slice(at + 1),
    // The row of the file, counted from one, the user finds a problem at.
    firstRow: at + 2,
  };
};

type StatementImportPageProps = {
  readonly account: string;
};

/** Ekstre yükle: the bank's file, its columns, what is new in it, then its lines to match. */
const StatementImportPage: FC<StatementImportPageProps> = ({ account }) => {
  const { call, client, terms } = useBooks();
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const takenBack = useTakenBack();
  const load = useLoad(
    () => call<{ name: string }>("treasury.account:get", account),
    [account]
  );
  const lines: Route = {
    view: "money-account",
    id: account,
    tab: "matching",
  };
  const pick = async (): Promise<ImportSheet | null> => {
    const { error, fileName, sheets } = await client.transfer.readSheet();
    if (error !== null) throw new Error(error);
    if (fileName === null) return null;
    const filled = sheets
      .filter(({ rows }) => rows.length > 0)
      .map(({ name, rows }) => sheetOf(name, rows));
    const [first] = filled;
    if (first === undefined)
      throw new Error(
        "Bu dosyada satır yok. Bankanızın ekstre dosyasını seçin."
      );
    return {
      ...first,
      fileName,
      ...(filled.length < 2 ? {} : { sheets: filled }),
    };
  };
  const title = `Ekstre yükle${load.data === null ? "" : ` · ${load.data.name}`}`;
  if (load.data === null)
    return (
      <Page title={title} layout="scroll" testId="statement-import">
        <PatternState
          isLoading={load.isLoading}
          error={load.error}
          onRetry={load.reload}
          isEmpty={false}
          empty={{ title: "" }}
        >
          {null}
        </PatternState>
      </Page>
    );
  return (
    <RecordTextsProvider
      texts={{
        importing: {
          title: () => title,
          fileDescription:
            "Bankanızın internet şubesinden indirdiğiniz ekstreyi seçin (Excel ya da CSV). Aynı satırlar ikinci kez alınmaz.",
          mappingDescription:
            "Her alanın dosyadaki sütununu seçin. Tutar tek sütundaysa Tutar'ı, ayrıysa Borç ve Alacak'ı eşleyin.",
          summary: (added, known) =>
            `${added} yeni satır alınacak, ${known} satır daha önce alınmış.`,
          commit: "Satırları al",
          done: (added, known) =>
            known === "0"
              ? `${added} ekstre satırı alındı.`
              : `${added} ekstre satırı alındı, ${known} satır zaten vardı.`,
          undone: (count) => `Ekstre geri alındı: ${count} satır`,
        },
      }}
    >
      <ImportWizard
        definition={STATEMENT_FILE}
        terms={recordTerms(STATEMENT_FILE, terms)}
        client={{
          importPreview: (request: RecordImportRequest) =>
            call<RecordImportReport>("reconciliation.file.preview", {
              ...request,
              account,
            }),
          importCommit: (request: RecordImportRequest) =>
            call<RecordImportCommit>("reconciliation.file.import", {
              ...request,
              account,
            }),
          importUndo: (batchId: unknown) =>
            call<RecordImportUndo>("reconciliation.file.undo", { batchId }),
        }}
        pickImport={pick}
        onDone={(outcome) => {
          // Its message outlives this screen: whatever is open by then reads again.
          if (outcome === "undone") takenBack();
          else land(lines, "replace");
        }}
        onCancel={() => navigation.replace(lines)}
      />
    </RecordTextsProvider>
  );
};

export { StatementImportPage };
