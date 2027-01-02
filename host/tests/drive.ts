// What every host test does: go to a menu item or a settings section, answer the file dialogs.
import type { ElectronApplication, Locator, Page } from "@playwright/test";

/** The day `days` before today, as the program's own clock has it. */
export const daysAgo = (days: number): readonly [number, number, number] => {
  const day = new Date();
  day.setDate(day.getDate() - days);
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()];
};

/** A day as people type it: "05.03.2027". */
export const typedDay = ([year, month, day]: readonly [
  number,
  number,
  number,
]): string =>
  `${String(day).padStart(2, "0")}.${String(month).padStart(2, "0")}.${String(year)}`;

/** Answers the system's file dialogs, which no test can click. */
export const answerDialogs = (
  app: ElectronApplication,
  paths: { open: string; save: string }
) =>
  app.evaluate(({ dialog }, { open, save }) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: false, filePaths: [open] });
    dialog.showSaveDialog = () =>
      Promise.resolve({ canceled: false, filePath: save });
  }, paths);

/** The page on view: neither the strip of open tabs above it nor a page behind another tab. */
export const onView = (page: Page): Locator =>
  page.locator(".hd-app-shell__content").filter({ visible: true });

/** A button by its whole name, the names of the open tabs left out. */
export const buttonOf = (scope: Page | Locator, name: string): Locator =>
  scope
    .locator(":not(.hd-tab-strip *)")
    .and(scope.getByRole("button", { name, exact: true }));

export const menu = (page: Page, name: string) =>
  page.getByRole("link", { name, exact: true }).first().click();

export const settings = async (page: Page, section: string): Promise<void> => {
  await menu(page, "Ayarlar");
  await page
    .getByRole("navigation", { name: "Ayar bölümleri" })
    .getByRole("button", { name: section, exact: true })
    .click();
};

/**
 * Goes to a menu item from a form that may be filled in: its "kaydedilmedi" question is answered. The
 * question is drawn by the press itself, so two frames later it is there or was not asked; waiting a
 * fixed time for it left it open on a busy computer, over whatever was pressed next.
 */
export const leaveTo = async (page: Page, name: string): Promise<void> => {
  await menu(page, name);
  await page.evaluate(
    "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))"
  );
  const leave = page.getByRole("button", {
    name: /^(Sil ve çık|Kaydetmeden çık)$/,
  });
  if ((await leave.count()) > 0) await leave.click();
};

/** Holds the program's answer to one operation, or to every one (`null`), back, as a busy disk does. */
export const slow = (
  app: ElectronApplication,
  channel: string | null,
  milliseconds: number
): Promise<void> =>
  app.evaluate(
    ({ ipcMain }, { channel: held, milliseconds: wait }) => {
      type Handler = (event: unknown, ...args: unknown[]) => unknown;
      const handlers = (
        ipcMain as unknown as { _invokeHandlers: Map<string, Handler> }
      )._invokeHandlers;
      const answer = handlers.get("program:invoke") as Handler;
      handlers.set("program:invoke", async (event, ...args) => {
        const result = await answer(event, ...args);
        if (held === null || JSON.stringify(args).includes(`"${held}"`))
          await new Promise((done) => setTimeout(done, wait));
        return result;
      });
    },
    { channel, milliseconds }
  );

/** Opens a record from its row by its name: a value beside it, the middle of the row too, may be edited in its cell. */
export const openRow = async (row: Locator): Promise<void> => {
  await row.waitFor();
  const name = row.locator("[data-ui-record-link]");
  // The first cell may be a box to tick.
  const cells = row
    .locator("td")
    .filter({ hasNot: row.page().getByRole("checkbox") });
  await ((await name.count()) > 0 ? name.first() : cells.first()).click();
};

/** The money columns of the tables on view whose right edge stands outside what is seen of them. */
export const cutMoney = (page: Page): Promise<string[]> =>
  onView(page)
    .getByRole("table")
    .or(onView(page).getByRole("grid"))
    .evaluateAll((tables) => {
      const said = (cell: Element): string =>
        cell.querySelector("input")?.value ?? cell.textContent?.trim() ?? "";
      return tables.flatMap((table) => {
        let edge = window.innerWidth;
        for (let box = table.parentElement; box; box = box.parentElement)
          if (getComputedStyle(box).overflowX !== "visible")
            edge = Math.min(edge, box.getBoundingClientRect().right);
        const heads = [...table.querySelectorAll("th, [role=columnheader]")];
        const cells = [...table.querySelectorAll("td, [role=gridcell]")];
        return heads.flatMap((head) => {
          const { right, width } = head.getBoundingClientRect();
          const isMoney = cells.some(
            (cell) =>
              Math.abs(cell.getBoundingClientRect().right - right) < 2 &&
              /\d,\d\d( TL| ₺| [A-Z]{3})?( borçlu| alacaklı)?$/.test(said(cell))
          );
          return isMoney && width > 0 && right > edge + 1
            ? [`${said(head)} (${String(Math.round(right - edge))} px)`]
            : [];
        });
      });
    });
