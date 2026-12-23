// Closing a month is a record of money: the file, the lock and its record come together or not at
// all, however often it is tried, and what was typed is not lost to a press on the menu.
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";

import { answerDialogs, leaveTo, menu } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first();
const period = async (page: Page): Promise<void> => {
  await leaveTo(page, "Raporlar");
  await page
    .getByRole("main")
    .getByText("Dönem kapanışı", { exact: true })
    .click();
};
/** The closing at its last step; the codes nobody suggests are typed. */
const summary = async (page: Page): Promise<void> => {
  await period(page);
  await button(page, "Dönemi kapat ve aktar").click();
  await button(page, "İleri").click();
  await page.getByRole("heading", { name: "Kontrol" }).waitFor();
  for (const box of await page.getByRole("main").getByRole("textbox").all())
    if ((await box.inputValue()) === "") await box.fill("679");
  await button(page, "İleri").click();
  await button(page, "Kapat ve aktar").waitFor();
};
const given = (page: Page) => page.getByRole("row", { name: /Excel'i kaydet/ });
/** Nothing of the month was kept: no run in the list and no lock over it. */
const stayedOpen = async (page: Page): Promise<void> => {
  await period(page);
  await expect(page.getByText("Kilitli dönem yok")).toBeVisible();
  await expect(given(page)).toHaveCount(0);
};
/** The next save dialog is closed without a file. */
const cancelSave = (app: ElectronApplication) =>
  app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = () =>
      Promise.resolve({ canceled: true, filePath: "" });
  });
/** The next closing cannot be written ("fail"), or finds the month changed since its file ("stale"). */
const spoilBuild = (app: ElectronApplication, how: "fail" | "stale") =>
  app.evaluate(({ ipcMain }, way) => {
    type Handler = (event: unknown, ...args: unknown[]) => unknown;
    const handlers = (
      ipcMain as unknown as { _invokeHandlers: Map<string, Handler> }
    )._invokeHandlers;
    const answer = handlers.get("program:invoke") as Handler;
    handlers.set("program:invoke", (event, ...args) => {
      if (!JSON.stringify(args).includes('"accountingExport.build"'))
        return answer(event, ...args);
      handlers.set("program:invoke", answer);
      if (way === "fail") throw new Error("disk full");
      return answer(
        event,
        ...(JSON.parse(
          JSON.stringify(args).replace(/"hash":"[^"]*"/, '"hash":"eski"')
        ) as unknown[])
      );
    });
  }, how);

test("a month closes whole or not at all", async () => {
  test.setTimeout(5 * 60_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(15_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const folder = mkdtempSync(join(tmpdir(), "closing-"));
  const saved = join(folder, "ay.xlsx");
  const close = () => button(page, "Kapat ve aktar").click();

  await test.step("a file that is given up", async () => {
    await cancelSave(app);
    await summary(page);
    await close();
    await page.getByText(/Excel dosyası kaydedilmedi; ay kapanmadı/).waitFor();
    await stayedOpen(page);
  });

  await test.step("a file that cannot be written", async () => {
    await answerDialogs(app, {
      open: "",
      save: join(folder, "yok", "ay.xlsx"),
    });
    await summary(page);
    await close();
    await page.getByText(/Dosya kaydedilemedi.*Ay kapanmadı/).waitFor();
    await stayedOpen(page);
  });

  await test.step("a file that may not be written over keeps what it had", async () => {
    const kept = join(folder, "eski.xlsx");
    writeFileSync(kept, "eski");
    chmodSync(kept, 0o444);
    await answerDialogs(app, { open: "", save: kept });
    await summary(page);
    await close();
    await page.getByText(/Dosya kaydedilemedi.*Ay kapanmadı/).waitFor();
    expect(readFileSync(kept, "utf8")).toBe("eski");
    expect(readdirSync(folder)).toEqual(["eski.xlsx"]);
    await stayedOpen(page);
  });

  await answerDialogs(app, { open: "", save: saved });
  await test.step("a month that changed while its file was written", async () => {
    await summary(page);
    await spoilBuild(app, "stale");
    await close();
    await page
      .getByText(/ay\.xlsx: bu dosya güncel değil, yeniden aktarın/)
      .waitFor();
    await stayedOpen(page);
  });

  await test.step("a lock that cannot be written, then the same press again", async () => {
    await summary(page);
    await spoilBuild(app, "fail");
    await close();
    await page.getByText(/ay\.xlsx kaydedildi ama ay kapanmadı/).waitFor();
    expect(existsSync(saved)).toBe(true);
    await close();
    await page.getByText(/gününe kadar kilitli/).waitFor();
    await expect(given(page)).toHaveCount(1);
  });

  await test.step("closed once more: still one", async () => {
    await summary(page);
    await close();
    await page.getByText(/gününe kadar kilitli/).waitFor();
    await expect(given(page)).toHaveCount(1);
  });
  await app.close();
});

/** Every answer of these channels comes late, as in a month of many records; says how many came. */
const slowDown = (app: ElectronApplication, channels: readonly string[]) =>
  app.evaluate(({ ipcMain }, slow) => {
    type Handler = (event: unknown, ...args: unknown[]) => unknown;
    const handlers = (
      ipcMain as unknown as { _invokeHandlers: Map<string, Handler> }
    )._invokeHandlers;
    const answer = handlers.get("program:invoke") as Handler;
    const seen: Record<string, number> = {};
    (globalThis as { closingCalls?: typeof seen }).closingCalls = seen;
    handlers.set("program:invoke", async (event, ...args) => {
      const asked = JSON.stringify(args);
      const channel = slow.find((name) => asked.includes(`"${name}"`));
      if (channel !== undefined) {
        seen[channel] = (seen[channel] ?? 0) + 1;
        await new Promise((resolve) => {
          setTimeout(resolve, 2_500);
        });
      }
      return answer(event, ...args);
    });
  }, channels);
const calls = (app: ElectronApplication) =>
  app.evaluate(
    () => (globalThis as { closingCalls?: Record<string, number> }).closingCalls
  );

test("a month of many records says it is being worked out, and is closed by one press", async () => {
  test.setTimeout(5 * 60_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(15_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const folder = mkdtempSync(join(tmpdir(), "closing-"));
  await answerDialogs(app, { open: "", save: join(folder, "ay.xlsx") });
  await period(page);
  await button(page, "Dönemi kapat ve aktar").click();
  await slowDown(app, ["accountingExport.check", "accountingExport.build"]);

  const status = page.getByTestId("period-close").getByRole("status");
  const month = page.getByRole("combobox", { name: "Ay" });
  const chosen = await month.textContent();
  await button(page, "İleri").click();
  await expect(status).toContainText("Ayın kayıtları hesaplanıyor");
  // What is worked out is the month asked for: it cannot change under it.
  await expect(month).toBeDisabled();
  await button(page, "İleri").click({ force: true });
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.getByRole("heading", { name: "Kontrol" }).waitFor();
  expect(await calls(app)).toEqual({ "accountingExport.check": 1 });

  for (const box of await page.getByRole("main").getByRole("textbox").all())
    if ((await box.inputValue()) === "") await box.fill("679");
  await button(page, "İleri").click();
  await expect(page.getByTestId("period-close")).toContainText(chosen ?? "?");
  await button(page, "Kapat ve aktar").click();
  await expect(status).toContainText("Ayın kayıtları denetleniyor");
  await button(page, "Kapat ve aktar").click({ force: true });
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(status).toContainText("Ay kilitleniyor");
  // The window answers while it waits.
  const frames = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const end = performance.now() + 500;
        let count = 0;
        const next = (): void => {
          count += 1;
          if (performance.now() < end) requestAnimationFrame(next);
          else resolve(count);
        };
        requestAnimationFrame(next);
      })
  );
  expect(frames).toBeGreaterThan(5);
  await page.getByText(/gününe kadar kilitli/).waitFor();
  await expect(given(page)).toHaveCount(1);
  expect(await calls(app)).toEqual({
    "accountingExport.check": 2,
    "accountingExport.build": 1,
  });
  await app.close();
});

test("a press on the menu asks for what was typed and is never lost", async () => {
  test.setTimeout(5 * 60_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(15_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const today = page.getByRole("link", { name: "Bugün", exact: true }).first();

  await summary(page);
  await page.getByRole("button", { name: /Kontrol/ }).click();
  await page.getByRole("main").getByRole("textbox").first().fill("120.99");
  await menu(page, "Bugün");
  await button(page, "Kaydetmeden devam et").waitFor();
  await expect(today).not.toHaveAttribute("aria-current", "page");
  await button(page, "Kaydetmeden devam et").click();
  await expect(today).toHaveAttribute("aria-current", "page");

  // The menu pressed in the same breath as a button of the wizard.
  for (const name of [/Adım 1/, /Kontrol/, /^Geri$/]) {
    await summary(page);
    await page
      .getByTestId("period-close")
      .getByRole("button", { name })
      .click();
    await leaveTo(page, "Bugün");
    await expect(today).toHaveAttribute("aria-current", "page");
  }
  await app.close();
});
