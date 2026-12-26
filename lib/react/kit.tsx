import { formatMoney } from "@handijitcom/app-kit";
import {
  sayError,
  useEngine,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import type {
  Engine,
  ListedRows,
  MoreList,
} from "@handijitcom/app-kit/program-react";
import { formatBalance } from "@handijitcom/app-kit/react";
import type { AttachmentApi } from "@handijitcom/domain-attachment";
import type { BookkeepingProgramDefinition } from "@handijitcom/engine-bookkeeping-and-finance";
import { Button, toast, UIVariant } from "@handijitcom/ui";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReactElement } from "react";

type Choice = { readonly value: string; readonly label: string };

type Books = Engine<BookkeepingProgramDefinition> &
  Pick<BookkeepingProgramDefinition, "say"> & {
    /** The word of a choice's value, as the program says it; "" of a value it has not. */
    readonly choice: (options: readonly Choice[], value: unknown) => string;
  };

/** A page of a list as the data process answers it. */
type Page<T> = { readonly rows: readonly T[]; readonly total: number };

/** The engine as this program's pages use it; `say` puts the program's words in a sentence. */
const useBooks = (): Books => {
  const books = useEngine<BookkeepingProgramDefinition>();
  const { say } = books.profile;
  return {
    ...books,
    say,
    choice: (options, value) =>
      say(options.find((option) => option.value === value)?.label ?? ""),
  };
};

/** The files kept beside a cari, over main's own channel; null in a program without them. */
const AttachmentsContext = createContext<AttachmentApi | null>(null);
const useAttachmentApi = (): AttachmentApi | null =>
  useContext(AttachmentsContext);

/** A balance in words with its currency: "1.200,00 TL borçlu"; never a signed amount. */
const balanceText = (balance: number, currency?: string): string =>
  formatBalance(balance, undefined, currency);

/** An amount as a cell; a dash when there is none. */
const moneyText = (amount: number | null, currency = "TRY"): string =>
  amount === null ? "–" : formatMoney(amount as never, currency);

/** What was typed once the typing paused: a list is not asked for at every letter. */
const useSettled = (value: string, delay = 150): string => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
};

type List<Row> = MoreList<Row>;

/**
 * A list read a page at a time; `null` reads nothing (its tab is not open). A row written in its cell
 * stays in its place until the tab, the filter or the search changes.
 */
const useList = <Row,>(
  channel: string | null,
  input: Readonly<Record<string, unknown>>,
  revision: number
): List<Row> => useMoreList<Row>(channel, input, [revision]);

/** "Daha fazla göster" under a long list; nothing when every row is shown. */
const MoreRows = ({
  list,
}: {
  readonly list: List<unknown>;
}): ReactElement | null =>
  list.more === undefined ? null : (
    <Button
      type="button"
      variant={UIVariant.SECONDARY}
      onClick={list.more}
      disabled={list.isLoading}
    >
      Daha fazla göster
    </Button>
  );

/** The rows on screen of all, for a list's footer; one that only stays in its place is not counted. */
const countText = (list: ListedRows<unknown> | null, many: string): string => {
  const total = list?.total ?? 0;
  const shown = list === null ? 0 : list.rows.length - (list.kept ?? 0);
  return shown === total
    ? `${total.toLocaleString("tr-TR")} ${many}`
    : `${total.toLocaleString("tr-TR")} ${many} içinden ilk ${shown.toLocaleString("tr-TR")}`;
};

/** A counter that makes the lists read again. */
const useRevision = (): readonly [number, () => void] => {
  const [revision, setRevision] = useState(0);
  return [revision, () => setRevision((value) => value + 1)];
};

/** Runs a write from a button: says how it went, and returns whether it did. */
const useAct = () => {
  const { call } = useBooks();
  return async (
    channel: string,
    input: unknown,
    done: string | null
  ): Promise<boolean> => {
    try {
      await call(channel, input);
      if (done !== null) toast.success(done);
      return true;
    } catch (error) {
      toast.error(sayError(error));
      return false;
    }
  };
};

export type { List, Page };
export {
  AttachmentsContext,
  balanceText,
  countText,
  MoreRows,
  moneyText,
  useAct,
  useAttachmentApi,
  useBooks,
  useList,
  useRevision,
  useSettled,
};
