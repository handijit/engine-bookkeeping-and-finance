// Long names and seven-digit amounts in the tables of a till, measured in the smallest window.
import { expect, test } from "@playwright/test";

import { cutMoney, menu, onView, openRow } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const NAME = "Küçükosmanoğulları Yedek Parça Sanayi ve Ticaret Limited Şirketi";
const WORDS = "Dükkânın ocak ayı kirası ile geçen yıldan kalan elektrik borcu";

test("a till's rows with every word filled show their amounts in a 1280x720 window", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 720);
  });
  await page.evaluate(
    async ({ name, words }) => {
      type Answer = { ok: boolean; value: unknown };
      const { invoke } = (
        window as unknown as {
          desktop: {
            invoke: Record<string, (input: object) => Promise<Answer>>;
          };
        }
      ).desktop;
      const call = async <Value>(
        channel: string,
        input: object
      ): Promise<Value> => {
        const answer = await invoke["program:invoke"]?.({ channel, input });
        if (answer?.ok === false) throw new Error(JSON.stringify(answer));
        return (answer?.value ?? answer) as Value;
      };
      type Rows = { rows: { id: string; name: string; kind: string }[] };
      const till = (
        await call<Rows>("treasury.account:list", { limit: 100 })
      ).rows.find((row) => row.name === "Merkez kasa");
      const kinds = (await call<Rows>("treasury.category:list", { limit: 100 }))
        .rows;
      for (const kind of ["income", "income", "expense"])
        await call("treasury.quickExpense", {
          account: till?.id,
          category: kinds.find((row) => row.kind === kind)?.id,
          amount: 123_456_789,
          kind,
          party_name: name,
          document_ref: "TAH-2027-000123",
          description: words,
        });
    },
    { name: NAME, words: WORDS }
  );
  const table = onView(page).getByRole("table");
  const long = table.getByRole("row").filter({ hasText: NAME });
  const cut: string[] = [];
  const look = async (where: string): Promise<void> => {
    await expect(long).toHaveCount(3);
    await page.waitForTimeout(400);
    for (const column of await cutMoney(page)) cut.push(`${where}: ${column}`);
  };
  await menu(page, "Kasa ve banka");
  await page.getByRole("tab", { name: /^Gelir ve gider(?! tür)/ }).click();
  await look("Gelir ve gider");
  await page.getByRole("tab", { name: /^Kasa ve bankalar/ }).click();
  await openRow(table.getByRole("row", { name: /Merkez kasa/ }));
  await look("Merkez kasa");
  await app.close();
  expect(cut).toEqual([]);
});
