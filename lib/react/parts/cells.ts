import { fieldError } from "@handijitcom/app-kit";
import { sayError } from "@handijitcom/app-kit/program-react";
import { valuesToSave } from "@handijitcom/app-kit/records";
import type { AnyRecordDefinition } from "@handijitcom/app-kit/records";
import type { DataTableColumn } from "@handijitcom/ui";

import { useBooks } from "../kit";

// What the engine's tables share about their cells (TASARIM section 6, "Hücre yerinde düzenlenir").

/** The columns of a table nothing is edited in; one that says its own reason keeps it. */
const closedColumns = <Row>(
  reason: NonNullable<DataTableColumn<Row>["readOnly"]>,
  columns: readonly DataTableColumn<Row>[]
): DataTableColumn<Row>[] =>
  columns.map((column) =>
    column.edit !== undefined ||
    column.readOnly !== undefined ||
    column.srLabel !== undefined
      ? column
      : { ...column, readOnly: reason }
  );

/**
 * The columns with something in them: one of `optional` that no row says anything in is not drawn
 * (a phone nobody gave, a discount nobody was given).
 */
const filledColumns = <Row>(
  rows: readonly Row[],
  optional: readonly (keyof Row & string)[],
  columns: readonly DataTableColumn<Row>[]
): DataTableColumn<Row>[] =>
  columns.filter(
    ({ key }) =>
      !(optional as readonly string[]).includes(key as string) ||
      rows.some((row) => {
        const value = row[key as keyof Row];
        return value !== null && value !== undefined && value !== "";
      })
  );

/** Saves a row typed in the table as the record's form does; a sentence says why it was not. */
const useNewRow = (
  record: string
): ((values: Readonly<Record<string, unknown>>) => Promise<string | null>) => {
  const { call, recordOf } = useBooks();
  const definition = recordOf(record) as unknown as AnyRecordDefinition & {
    readonly channel: string;
  };
  return async (values) => {
    try {
      await call(
        `${definition.channel}:save`,
        valuesToSave(definition, { ...values })
      );
      return null;
    } catch (error) {
      const named = Object.keys(definition.fields)
        .map((field) => fieldError(error, field))
        .find((message) => message !== undefined);
      return named ?? sayError(error);
    }
  };
};

export { closedColumns, filledColumns, useNewRow };
