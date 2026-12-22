import { calendarDays, todayIso } from "@handijitcom/app-kit";
import type { RangeDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { CalendarBoard, Page, useNavigation } from "@handijitcom/app-kit/react";
import { useState } from "react";
import type { FC } from "react";

import { moneyText, useBooks } from "../kit";
import type { Route } from "../routes";

type Day = {
  readonly day: string;
  readonly receivable: number;
  readonly payable: number;
};
/** A day's sum without its currency, which the page's title says: a cell has room for no more. */
const plainMoney = (amount: number): string =>
  moneyText(amount).replace(/ TL$/u, "");
/**
 * The day a month is held by: its middle, which no other month's page shows. So the arrows, which
 * keep the day, never name a day on view, and one on view was pressed.
 */
const middleOf = (day: string): string =>
  `${day.slice(0, "2026-12".length)}-15`;
/** An event's id: its day, then its side. */
const DAY_LENGTH = "2026-12-22".length;

/** Vadeler as a month: what each day brings and takes, each day opening its list. */
const DueCalendarPage: FC = () => {
  const { call, term } = useBooks();
  const navigation = useNavigation<Route>();
  const today = todayIso();
  const [date, setDate] = useState(middleOf(today));
  const days = calendarDays("month", date, today);
  const from = (days[0] as RangeDay).date;
  const to = (days.at(-1) as RangeDay).date;
  const load = useLoad(
    () => call<readonly Day[]>("schedules.due.days", { from, to }),
    [from, to]
  );
  const events = (load.data ?? []).flatMap(({ day, payable, receivable }) =>
    [
      {
        side: "receivable",
        title: `Tahsil ${plainMoney(receivable)}`,
        amount: receivable,
        tone: "info" as const,
      },
      {
        side: "payable",
        title: `Öde ${plainMoney(payable)}`,
        amount: payable,
        tone: "warning" as const,
      },
    ]
      .filter(({ amount }) => amount > 0)
      .map(({ side, title, tone }) => ({
        id: `${day}:${side}`,
        title,
        tone: day < today ? ("danger" as const) : tone,
        start: `${day}T00:00`,
        end: `${day}T23:59`,
        isAllDay: true,
      }))
  );
  const title = `${term("due")} takvimi (TL)`;
  const openDay = (day: string): void =>
    navigation.navigate({ view: "dues", tab: "all", day });
  return (
    <Page title={title} testId="due-calendar">
      <CalendarBoard
        label={title}
        views={["month"]}
        view="month"
        onViewChange={() => undefined}
        date={date}
        // A day on view opens its list; the arrows and "Bugün" go to another month.
        onDateChange={(next) => {
          const isShown = next >= from && next <= to;
          const isMonth = middleOf(next) === date;
          if (isShown && (isMonth || next !== today)) openDay(next);
          else setDate(middleOf(next));
        }}
        today={today}
        events={events}
        showConflicts={false}
        onEventOpen={(id) => openDay(id.slice(0, DAY_LENGTH))}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
      />
    </Page>
  );
};

export { DueCalendarPage };
