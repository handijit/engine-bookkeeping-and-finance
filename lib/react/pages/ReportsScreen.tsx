import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  PatternState,
  ReportsList,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type {
  CatalogueModule,
  OpenedReport,
  ReportPage as ReportRows,
} from "@handijitcom/report";
import { ReportScreen } from "@handijitcom/report/react";
import type { FC } from "react";
import { CalendarCheck } from "react-bootstrap-icons";

import { useBooks } from "../kit";
import type { Route } from "../routes";

/** Raporlar (TASARIM section 3): the period's closing first, then the reports by subject. */
const ReportsScreen: FC = () => {
  const navigation = useNavigation<Route>();
  const { call } = useBooks();
  const { data, error, reload } = useLoad(
    () => call<readonly CatalogueModule[]>("dashboard.report.list"),
    []
  );
  return (
    <PatternState
      isLoading={data === null && error === null}
      error={error}
      onRetry={reload}
    >
      <ReportsList
        groups={[
          {
            id: "period",
            title: "Dönem",
            reports: [
              {
                id: "period",
                title: "Dönem kapanışı",
                description:
                  "Biten ayı kilitleyin, muhasebecinizin Excel dosyasını hazırlayın.",
                icon: <CalendarCheck />,
                onOpen: () => navigation.navigate({ view: "period" }),
              },
            ],
          },
          ...(data ?? []).map(({ label, module, reports }) => ({
            id: module,
            title: label,
            reports: reports.map(({ description, id, title }) => ({
              id,
              title,
              description,
              onOpen: () => navigation.navigate({ view: "report", id }),
            })),
          })),
        ]}
        testId="reports"
      />
    </PatternState>
  );
};

/** A report on its own page: filters, the table, Yazdır and Excel, all from its definition. */
const ReportDetailScreen: FC<{ readonly id: string }> = ({ id }) => {
  const { call, print, excel } = useBooks();
  return (
    <ReportScreen
      id={id}
      load={(report) =>
        call<OpenedReport>("dashboard.report.get", { id: report })
      }
      fetchPage={(report, request) =>
        call<ReportRows>("dashboard.report.page", { id: report, request })
      }
      onPrint={print}
      onExport={excel}
    />
  );
};

export { ReportDetailScreen, ReportsScreen };
