import { calendarDays, todayIso } from "@handijitcom/app-kit";
import type { RangeDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { CalendarBoard, Page, useNavigation } from "@handijitcom/app-kit/react";
import { useState } from "react";
import type { FC } from "react";

import { useBooks } from "../kit";
import type { Route } from "../routes";

type Day = {
  readonly day: string;
  readonly receivable: number;
  readonly payable: number;
};
/** A day's sum without its kuruş: the cell of a month has room for no more. */
const wholeLira = (kurus: number): string =>
  `${Math.round(kurus / 100).toLocaleString("tr-TR")} TL`;
/** An event's id: its day, then its side. */
const DAY_LENGTH = "2026-12-22".length;

/** Vadeler as a month: what each day brings and takes, each day opening its list. */
const DueCalendarPage: FC = () => {
  const { call, term } = useBooks();
  const navigation = useNavigation<Route>();
  const today = todayIso();
  const [date, setDate] = useState(today);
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
        title: `Tahsil: ${wholeLira(receivable)}`,
        amount: receivable,
        tone: "info" as const,
      },
      {
        side: "payable",
        title: `Öde: ${wholeLira(payable)}`,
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
  const title = `${term("due")} takvimi`;
  return (
    <Page title={title} testId="due-calendar">
      <CalendarBoard
        label={title}
        views={["month"]}
        view="month"
        onViewChange={() => undefined}
        date={date}
        onDateChange={setDate}
        today={today}
        events={events}
        showConflicts={false}
        onEventOpen={(id) =>
          navigation.navigate({
            view: "dues",
            tab: "all",
            day: id.slice(0, DAY_LENGTH),
          })
        }
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
      />
    </Page>
  );
};

export { DueCalendarPage };
