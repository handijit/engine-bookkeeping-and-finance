import { ProgramRefusalError, todayIso } from "@handijitcom/app-kit";
import {
  sayError,
  useLoad,
  useProgramClient,
} from "@handijitcom/app-kit/program-react";
import {
  NewRecordPage,
  useLanding,
  useNavigation,
} from "@handijitcom/app-kit/react";
import {
  DOCUMENT_TYPES,
  OUTPUT,
} from "@handijitcom/engine-bookkeeping-and-finance";
import {
  Alert,
  Disclosure,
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

/** The drafts a month holds, the first few by name. */
const draftsText = (drafts: PeriodCheck["drafts"]): string => {
  const named = drafts
    .slice(0, NAMED)
    .map(({ date, name, type }) =>
      [
        name,
        DOCUMENT_TYPES.find(({ value }) => value === type)?.label,
        formatDate(date),
      ]
        .filter(Boolean)
        .join(", ")
    );
  return `Bu ayda ${String(drafts.length)} taslak belge var: ${named.join("; ")}${drafts.length > NAMED ? " ve diğerleri" : ""}. Taslaklar aktarılmaz; ay kapanınca bu tarihle kesilemez.`;
};

/**
 * Dönemi kapat ve aktar, on one screen: the month, what stands in its way, what it comes to and what
 * the press does. Another month is worked out as it is chosen; the press writes the file, then the lock.
 */
const PeriodClosePage: FC = () => {
  const { call } = useBooks();
  const client = useProgramClient();
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const [months] = useState(() => endedMonths(todayIso()));
  const [period, setPeriod] = useState(months[0] as string);
  const [typed, setTyped] = useState<TypedCodes>({});
  // A full month is worked out in seconds: the page says so.
  const [wait, setWait] = useState<string | null>(null);
  const load = useLoad(
    async () => ({
      period,
      ...(await call<PeriodCheck>("accountingExport.check", { period })),
    }),
    [period]
  );
  // The last month's answer stays with the load meanwhile: it is not the chosen month's.
  const check = load.data?.period === period ? load.data : null;
  const missing = check?.missing ?? [];
  const isEmpty = check?.vouchers === 0;
  const nothing = `${monthLabel(period)} için aktarılacak kayıt yok. Başka bir ay seçin.`;
  const during = async <T,>(words: string, work: Promise<T>): Promise<T> => {
    setWait(words);
    try {
      return await work;
    } finally {
      setWait(null);
    }
  };
  // The uniform chart's code is what most accountants use: written in, open to change.
  const valueOf = (line: CodeLine): string =>
    typed[codeKey(line)] ?? line.suggestion ?? "";
  // A line without a code stops nothing: it is said which they are, and the accountant writes them.
  const empty = missing.filter((line) => valueOf(line).trim() === "");
  const waiting =
    wait ??
    (check === null
      ? "Ayın kayıtları hesaplanıyor. Kayıt çoksa birkaç saniye sürer."
      : null);
  return (
    <NewRecordPage
      title="Dönemi kapat ve aktar"
      saveLabel="Kapat ve aktar"
      isDirty={Object.keys(typed).length > 0}
      error={load.error}
      onRetry={load.reload}
      onCancel={() => navigation.replace({ view: "period" })}
      validate={() => {
        // Nothing is locked before what stands in the month's way was on the screen.
        if (check === null)
          return "Ayın kayıtları hesaplanıyor; sonucu görünce yeniden basın.";
        return isEmpty ? nothing : null;
      }}
      reads={[load]}
      onSave={async () => {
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
          if (isStale) load.reload();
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
      // Beside the button, in sight however many codes the month lacks.
      summary={
        check === null || isEmpty
          ? undefined
          : check.isLocked
            ? "Bu ay zaten kilitli; yalnız dosyası yeniden hazırlanır."
            : `${formatDate(check.to)} gününe kadar kayıtlar kilitlenir ve Excel dosyası kaydedilir.`
      }
      testId="period-close"
    >
      <FormGrid>
        <FormGridItem span={4}>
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
        <FormGridItem span={4}>
          <ReadOnlyValue
            label="Fiş sayısı"
            value={check?.vouchers.toLocaleString("tr-TR") ?? "–"}
          />
        </FormGridItem>
        <FormGridItem span={4}>
          <ReadOnlyValue
            label="Borç ve alacak toplamı"
            value={check === null ? "–" : moneyText(check.total)}
          />
        </FormGridItem>
        {waiting === null ? null : (
          <FormGridItem span={12}>
            <Waiting key={waiting}>{waiting}</Waiting>
          </FormGridItem>
        )}
        {check === null || check.drafts.length === 0 ? null : (
          <FormGridItem span={12}>
            <Alert tone="warning">{draftsText(check.drafts)}</Alert>
          </FormGridItem>
        )}
        {missing.length === 0 ? null : (
          <FormGridItem span={12}>
            <Alert tone="info">
              {empty.length === 0
                ? "Muhasebe kodları tekdüzen hesap planından yazıldı; siz bir şey yazmayın. Muhasebeciniz başka kod isterse aşağıdan değiştirin."
                : `Kodu boş olanlar: ${empty.map(({ label }) => label).join(", ")}. Dönem yine de kapanır; dosyada bu satırların kodu boş çıkar, muhasebeciniz doldurur.`}
            </Alert>
            {/* The codes are the accountant's: they are opened by whoever has one to write. */}
            <Disclosure key={period} variant="plain" summary="Muhasebe kodları">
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
            </Disclosure>
          </FormGridItem>
        )}
        {isEmpty ? (
          <FormGridItem span={12}>
            <Alert tone="info">{nothing}</Alert>
          </FormGridItem>
        ) : null}
      </FormGrid>
    </NewRecordPage>
  );
};

export { monthLabel, PeriodClosePage };
