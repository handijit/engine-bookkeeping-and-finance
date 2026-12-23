import { ProgramRefusalError, todayIso } from "@handijitcom/app-kit";
import { sayError, useProgramClient } from "@handijitcom/app-kit/program-react";
import { useLanding, useNavigation, Wizard } from "@handijitcom/app-kit/react";
import {
  DOCUMENT_TYPES,
  OUTPUT,
} from "@handijitcom/engine-bookkeeping-and-finance";
import {
  Alert,
  Field,
  formatDate,
  FormGrid,
  FormGridItem,
  Heading,
  ReadOnlyValue,
  Select,
  toast,
} from "@handijitcom/ui";
import { Fragment, useEffect, useState } from "react";
import type { FC } from "react";

import { moneyText, useBooks } from "../kit";
import { CodeCells, codeItems, codeKey, groupsOf } from "../parts/accounting";
import type { CodeLine, TypedCodes } from "../parts/accounting";
import type { Route } from "../routes";

/** What `accountingExport.check` says of a month. */
type PeriodCheck = {
  readonly hash: string;
  readonly to: string;
  readonly isLocked: boolean;
  readonly vouchers: number;
  readonly total: number;
  readonly missing: readonly CodeLine[];
  readonly drafts: readonly {
    readonly id: string;
    readonly type: string;
    readonly date: string;
    readonly name: string | null;
  }[];
};

/** How many months back one may be closed from the list. */
const MONTHS = 24;
/** The drafts named one by one; the rest are counted. */
const NAMED = 5;
/** A wait shorter than this is over before it could be read. */
const WAIT_MS = 400;

const monthLabel = (period: string): string =>
  new Date(`${period}-01T00:00:00Z`).toLocaleDateString("tr-TR", {
    month: "long",
    timeZone: "UTC",
    year: "numeric",
  });

/** The months that are over, the last one first. */
const endedMonths = (today: string): readonly string[] => {
  const [year = 0, month = 0] = today.split("-").map(Number);
  return Array.from({ length: MONTHS }, (_, back) =>
    new Date(Date.UTC(year, month - 2 - back, 1)).toISOString().slice(0, 7)
  );
};

/** What is being done, said once it takes long enough to be asked about. */
const Waiting: FC<{ readonly children: string }> = ({ children }) => {
  const [isShown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status">
      {isShown ? <Alert tone="info">{children}</Alert> : null}
    </div>
  );
};

/** Dönemi kapat ve aktar: the month, what stands in its way, then its file and its lock. */
const PeriodClosePage: FC = () => {
  const { call } = useBooks();
  const client = useProgramClient();
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const [months] = useState(() => endedMonths(todayIso()));
  const [period, setPeriod] = useState(months[0] as string);
  const [typed, setTyped] = useState<TypedCodes>({});
  // Read when the month is left behind, so it is always the chosen month's.
  const [check, setCheck] = useState<PeriodCheck | null>(null);
  // A full month is worked out in seconds: the page says so, and the month stays as it was asked.
  const [wait, setWait] = useState<string | null>(null);
  const waiting = wait === null ? null : <Waiting>{wait}</Waiting>;
  const during = async <T,>(words: string, work: Promise<T>): Promise<T> => {
    setWait(words);
    try {
      return await work;
    } finally {
      setWait(null);
    }
  };
  const missing = check?.missing ?? [];
  const drafts = check?.drafts ?? [];
  // The uniform chart's code is what most accountants use: written in, open to change.
  const valueOf = (line: CodeLine): string =>
    typed[codeKey(line)] ?? line.suggestion ?? "";
  const leave = (): void => navigation.replace({ view: "period" });
  return (
    <Wizard
      title="Dönemi kapat ve aktar"
      finishLabel="Kapat ve aktar"
      isDirty={Object.keys(typed).length > 0}
      onCancel={leave}
      onFinish={async () => {
        if (missing.length > 0)
          await call("accountingExport.codes.save", {
            items: codeItems(missing, valueOf),
          });
        const { hash } = await during(
          "Ayın kayıtları denetleniyor. Kayıt çoksa birkaç saniye sürer.",
          call<PeriodCheck>("accountingExport.check", { period })
        );
        // The file first: a month is locked only once the accountant's file is there.
        const { error: unwritten, fileName } = await during(
          "Excel dosyası hazırlanıyor. Kayıt çoksa birkaç saniye sürer.",
          client.outputs.excel({ output: OUTPUT.accounting, record: period })
        );
        if (unwritten !== null) throw new Error(`${unwritten} Ay kapanmadı.`);
        if (fileName === null)
          throw new Error("Excel dosyası kaydedilmedi; ay kapanmadı.");
        try {
          await during(
            "Ay kilitleniyor. Kayıt çoksa birkaç saniye sürer.",
            call("accountingExport.build", { period, hash })
          );
        } catch (error) {
          const isStale =
            error instanceof ProgramRefusalError && error.code === "CONFLICT";
          throw new Error(
            isStale
              ? `${error.message} ${fileName}: bu dosya güncel değil, yeniden aktarın. Ay kapanmadı.`
              : `${fileName} kaydedildi ama ay kapanmadı. ${sayError(error)}`,
            { cause: error }
          );
        }
        toast.success(`${fileName} kaydedildi, ay kilitlendi.`);
        land({ view: "period" }, "replace");
      }}
      testId="period-close"
      steps={[
        {
          id: "month",
          label: "Ay",
          description: "Biten ayı seçin; son biten ay seçili gelir.",
          validate: async () => {
            try {
              const found = await during(
                "Ayın kayıtları hesaplanıyor. Kayıt çoksa birkaç saniye sürer.",
                call<PeriodCheck>("accountingExport.check", { period })
              );
              setCheck(found);
              return found.vouchers === 0
                ? `${monthLabel(period)} için aktarılacak kayıt yok. Başka bir ay seçin.`
                : null;
            } catch (error) {
              return sayError(error);
            }
          },
          render: () => (
            <>
              <FormGrid>
                <FormGridItem span={6}>
                  <Field label="Ay" isRequired>
                    {(field) => (
                      <Select
                        {...field}
                        label="Ay"
                        value={period}
                        onChange={setPeriod}
                        isDisabled={wait !== null}
                        options={months.map((month) => ({
                          value: month,
                          label: monthLabel(month),
                        }))}
                      />
                    )}
                  </Field>
                </FormGridItem>
              </FormGrid>
              {waiting}
            </>
          ),
        },
        {
          id: "check",
          label: "Kontrol",
          description:
            missing.length > 0
              ? "Bu ayda geçen şu kalemlerin muhasebe kodu yok. Önerilen kodları muhasebecinizle kontrol edin."
              : "Bütün hesap kodları hazır.",
          validate: () => {
            const empty = missing.filter((line) => valueOf(line).trim() === "");
            return empty.length === 0
              ? null
              : `Hesap kodunu yazın: ${empty.map(({ label }) => label).join(", ")}.`;
          },
          render: () => (
            <>
              {drafts.length === 0 ? null : (
                <Alert tone="warning">
                  {`Bu ayda ${String(drafts.length)} taslak belge var: ${drafts
                    .slice(0, NAMED)
                    .map(({ date, name, type }) =>
                      [
                        name,
                        DOCUMENT_TYPES.find(({ value }) => value === type)
                          ?.label,
                        formatDate(date),
                      ]
                        .filter(Boolean)
                        .join(", ")
                    )
                    .join(
                      "; "
                    )}${drafts.length > NAMED ? " ve diğerleri" : ""}. Taslaklar aktarılmaz; ay kapanınca bu tarihle kesilemez.`}
                </Alert>
              )}
              <FormGrid>
                {groupsOf(missing).map(([group, lines]) => (
                  <Fragment key={group}>
                    <FormGridItem span={12}>
                      <Heading level={3} size="xs">
                        {group}
                      </Heading>
                    </FormGridItem>
                    <CodeCells
                      lines={lines}
                      valueOf={valueOf}
                      onChange={(key, value) =>
                        setTyped((all) => ({ ...all, [key]: value }))
                      }
                    />
                  </Fragment>
                ))}
              </FormGrid>
            </>
          ),
        },
        {
          id: "summary",
          label: "Özet",
          description:
            check === null
              ? ""
              : check.isLocked
                ? "Bu ay zaten kilitli; yalnız dosyası yeniden hazırlanır."
                : `${formatDate(check.to)} gününe kadar kayıtlar kilitlenir ve Excel dosyası kaydedilir. Kilidi Dönem kapanışı sayfasından açabilirsiniz.`,
          render: () => (
            <>
              <FormGrid>
                <FormGridItem span={4}>
                  <ReadOnlyValue label="Ay" value={monthLabel(period)} />
                </FormGridItem>
                <FormGridItem span={4}>
                  <ReadOnlyValue
                    label="Fiş sayısı"
                    value={(check?.vouchers ?? 0).toLocaleString("tr-TR")}
                  />
                </FormGridItem>
                <FormGridItem span={4}>
                  <ReadOnlyValue
                    label="Borç ve alacak toplamı"
                    value={moneyText(check?.total ?? 0)}
                  />
                </FormGridItem>
              </FormGrid>
              {waiting}
            </>
          ),
        },
      ]}
    />
  );
};

export { monthLabel, PeriodClosePage };
