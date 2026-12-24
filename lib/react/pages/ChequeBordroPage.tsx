import { useLanding, useNavigation, Wizard } from "@handijitcom/app-kit/react";
import type {
  ChequeDirection,
  ChequeStatus,
} from "@handijitcom/domain-treasury";
import {
  DataTable,
  EmptyState,
  Field,
  FormGrid,
  FormGridItem,
  Select,
  TableCheckbox,
} from "@handijitcom/ui";
import { useState } from "react";
import type { FC } from "react";

import { countText, MoreRows, moneyText, useBooks, useList } from "../kit";
import { useMoveForm } from "../parts/ChequeDialogs";
import { chequeColumns, MOVES } from "../parts/cheques";
import type { ChequeRow } from "../parts/cheques";
import type { Route } from "../routes";

/** The steps several cheques take together, each from the one state it starts at. */
const WAYS: readonly {
  readonly id: string;
  readonly label: string;
  readonly direction: ChequeDirection;
  readonly from: ChequeStatus;
  readonly to: ChequeStatus;
}[] = [
  {
    id: "collection",
    label: "Portföydekileri bankaya tahsile ver",
    direction: "received",
    from: "in_portfolio",
    to: "sent_for_collection",
  },
  {
    id: "endorse",
    label: "Portföydekileri bir cariye ciro et",
    direction: "received",
    from: "in_portfolio",
    to: "endorsed",
  },
  {
    id: "pledge",
    label: "Portföydekileri bankaya teminata ver",
    direction: "received",
    from: "in_portfolio",
    to: "pledged",
  },
  {
    id: "collected",
    label: "Bankada tahsil edilenleri işle",
    direction: "received",
    from: "sent_for_collection",
    to: "collected",
  },
  {
    id: "paid",
    label: "Verdiklerimizin ödenenlerini işle",
    direction: "issued",
    from: "issued",
    to: "paid",
  },
];

/** Bordro: what is done, to which cheques, and where they go; one step for all of them. */
const ChequeBordroPage: FC = () => {
  const { say, term } = useBooks();
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const [wayId, setWayId] = useState("collection");
  const [picked, setPicked] = useState<readonly ChequeRow[]>([]);
  const way = WAYS.find(({ id }) => id === wayId) as (typeof WAYS)[number];
  const list = useList<ChequeRow>(
    "cheques.cheque:list",
    { filters: { direction: [way.direction], status: [way.from] } },
    0
  );
  const rows = list.data?.rows ?? [];
  const form = useMoveForm(picked, way.to);
  const leave = (): void => navigation.navigate({ view: "cheques" });
  const total = moneyText(
    picked.reduce((sum, { amount }) => sum + amount, 0),
    picked[0]?.currency
  );
  return (
    <Wizard
      title="Bordro hazırla"
      finishLabel={say(MOVES[way.to])}
      isDirty={picked.length > 0 || form.isDirty}
      onCancel={leave}
      onFinish={async () => {
        await form.run();
        land({ view: "cheques" });
      }}
      testId="cheque-bordro"
      steps={[
        {
          id: "way",
          label: "İşlem",
          render: () => (
            <FormGrid>
              <FormGridItem span={12}>
                <Field label="Ne yapılıyor" isRequired>
                  {(field) => (
                    <Select
                      {...field}
                      label="Ne yapılıyor"
                      value={wayId}
                      onChange={(next) => {
                        setWayId(next);
                        setPicked([]);
                      }}
                      options={WAYS.map(({ id, label }) => ({
                        value: id,
                        label: say(label),
                      }))}
                    />
                  )}
                </Field>
              </FormGridItem>
            </FormGrid>
          ),
        },
        {
          id: "cheques",
          label: "Evraklar",
          description:
            picked.length === 0
              ? "Bordroya girecekleri işaretleyin."
              : `${String(picked.length)} evrak · ${total}`,
          validate: () =>
            picked.length === 0
              ? "En az bir çek ya da senet işaretleyin."
              : new Set(picked.map(({ currency }) => currency)).size > 1
                ? "Bir bordroda tek para birimi olur."
                : null,
          render: () =>
            rows.length === 0 && !list.isLoading && list.error === null ? (
              <EmptyState
                title="Bu işlem için evrak yok."
                description="Geri dönüp başka bir işlem seçin."
              />
            ) : (
              <>
                <DataTable<ChequeRow>
                  label="Evraklar"
                  rows={rows}
                  isLoading={list.isLoading && list.data === null}
                  error={list.error}
                  getRowKey={(row) => row.id}
                  columns={[
                    {
                      key: "tick",
                      srLabel: "Seç",
                      isAlwaysVisible: true,
                      render: (row) => (
                        <TableCheckbox
                          label={`${row.number} seç`}
                          checked={picked.some(({ id }) => id === row.id)}
                          onChange={() =>
                            setPicked((all) =>
                              all.some(({ id }) => id === row.id)
                                ? all.filter(({ id }) => id !== row.id)
                                : [...all, row]
                            )
                          }
                        />
                      ),
                    },
                    ...chequeColumns(term("account")).filter(
                      ({ key }) => key !== "status" && key !== "place"
                    ),
                  ]}
                />
                <p>{countText(rows.length, list.data?.total ?? 0, "evrak")}</p>
                <MoreRows list={list} />
              </>
            ),
        },
        {
          id: "details",
          label: "Ayrıntılar",
          validate: form.check,
          render: () => form.content,
        },
      ]}
    />
  );
};

export { ChequeBordroPage };
