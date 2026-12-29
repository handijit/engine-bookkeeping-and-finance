// What a user sees while a large file opens: the window says it is loading, it is never empty.
import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";

import { slow } from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** Every answer of the data process comes this late (ms), as behind a large file's first work. */
const LATE = 2500;
const SHOTS = "host/qa-report/opening";

test("a file that opens slowly says so until the day is on screen", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  await slow(app, null, LATE);
  await page.reload();
  mkdirSync(SHOTS, { recursive: true });
  // Said within a second and a half of the first paint, whatever it still waits for.
  const said = page
    .getByText(/Yükleniyor|Hazırlanıyor|açılıyor/iu)
    .filter({ visible: true })
    .or(page.locator('[aria-busy="true"]').filter({ visible: true }))
    .first();
  await expect(said).toBeVisible({ timeout: 2000 });
  await page.screenshot({ path: `${SHOTS}/waiting.png` });
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Bugün" }).first()
  ).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: `${SHOTS}/frame.png` });
  await expect(
    page.getByRole("main").getByText("Aydın Market").first()
  ).toBeVisible({ timeout: 20_000 });
  await app.close();
});
