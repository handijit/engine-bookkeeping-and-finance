import { formatMoney } from "@handijitcom/app-kit";
import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { Engine, Load } from "@handijitcom/app-kit/program-react";
import type { AttachmentApi } from "@handijitcom/domain-attachment";
import type { BookkeepingProgramDefinition } from "@handijitcom/engine-bookkeeping-and-finance";
import { Button, toast, UIVariant } from "@handijitcom/ui";
import type { StatusTone } from "@handijitcom/ui";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReactElement } from "react";

/** A page of a list as the data process answers it. */
type Page<T> = { readonly rows: readonly T[]; readonly total: number };

/** The engine as this program's pages use it. */
const useBooks = (): Engine<BookkeepingProgramDefinition> =>
  useEngine<BookkeepingProgramDefinition>();

/** The files kept beside a cari, over main's own channel; null in a program without them. */
const AttachmentsContext = createContext<AttachmentApi | null>(null);
const useAttachmentApi = (): AttachmentApi | null =>
  useContext(AttachmentsContext);

const NO_BALANCE = "—";

/** A balance in words with its currency: "1.200,00 TL borçlu"; never a signed amount. */
const balanceText = (balance: number, currency = "TRY"): string =>
  balance === 0
    ? NO_BALANCE
    : `${formatMoney(Math.abs(balance) as never, currency)} ${balance > 0 ? "borçlu" : "alacaklı"}`;

/** The same as a record's status: red once a debt is late, amber while it waits. */
const balanceStatus = ({
  balance,
  currency,
  dueDate,
  today,
}: {
  readonly balance: number;
  readonly currency: string;
  readonly dueDate: string | null;
  readonly today: string;
}): { label: string; tone: StatusTone } =>
  balance === 0
    ? { label: "Hesabı kapalı", tone: "success" }
    : {
        label: balanceText(balance, currency),
        tone:
          balance < 0
            ? "info"
            : dueDate !== null && dueDate < today
              ? "danger"
              : "warning",
      };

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

const PAGE_SIZE = 100;

type List<Row> = Load<Page<Row>> & {
  /** Reads the next rows under those on screen; undefined when there are none. */
  readonly more: (() => void) | undefined;
};

/** A list read a page at a time; `null` reads nothing (its tab is not open). */
const useList = <Row,>(
  channel: string | null,
  input: Readonly<Record<string, unknown>>,
  revision: number
): List<Row> => {
  const { call } = useBooks();
  const asked = JSON.stringify([channel, input]);
  const [pages, setPages] = useState({ asked, count: 1 });
  const count = pages.asked === asked ? pages.count : 1;
  const load = useLoad(async (): Promise<Page<Row>> => {
    if (channel === null) return { rows: [], total: 0 };
    // A record's list goes on from its cursor, an operation's from a row number.
    const isRecord = channel.endsWith(":list");
    const rows: Row[] = [];
    let total = 0;
    let cursor: string | null = null;
    for (let page = 0; page < count; page += 1) {
      const read: Partial<Page<Row>> & {
        readonly items?: readonly Row[];
        readonly total: number;
        readonly nextCursor?: string | null;
      } = await call(channel, {
        ...input,
        ...(isRecord ? { cursor } : { offset: rows.length }),
        limit: PAGE_SIZE,
      });
      rows.push(...(read.rows ?? read.items ?? []));
      total = read.total;
      cursor = read.nextCursor ?? null;
      if (rows.length >= total) break;
    }
    return { rows, total };
  }, [asked, count, revision]);
  const { data } = load;
  return {
    ...load,
    more:
      data === null || data.rows.length >= data.total
        ? undefined
        : () => setPages({ asked, count: count + 1 }),
  };
};

/** "Daha fazla göster" under a long list; nothing when every row is shown. */
const MoreRows = ({
  list,
}: {
  readonly list: List<unknown>;
}): ReactElement | null =>
  list.more === undefined ? null : (
    <Button
      variant={UIVariant.SECONDARY}
      onClick={list.more}
      disabled={list.isLoading}
    >
      Daha fazla göster
    </Button>
  );

/** The rows on screen of all, for a list's footer. */
const countText = (shown: number, total: number, many: string): string =>
  shown === total
    ? `${total.toLocaleString("tr-TR")} ${many}`
    : `${total.toLocaleString("tr-TR")} ${many} içinden ilk ${shown.toLocaleString("tr-TR")}`;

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
  balanceStatus,
  balanceText,
  countText,
  MoreRows,
  moneyText,
  PAGE_SIZE,
  useAct,
  useAttachmentApi,
  useBooks,
  useList,
  useRevision,
  useSettled,
};
