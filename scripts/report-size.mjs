import { existsSync, readFileSync } from "node:fs";
import { brotliCompressSync, gzipSync } from "node:zlib";

// The ES module of each entry is what a bundler reads; each has a gzip budget. The files ship
// unminified with their comments (the consumer's bundler minifies), so the budgets sit a little
// above the measured size: enough to catch another entry bundled in by a relative import or a
// peer copied into the build, and at least 1 %: another computer's gzip differs by a few bytes.
const BUDGETS = {
  // 1.2.5 measured 35_284: the daily summary, the documents' list and the VAT reports ask their
  // rows in shapes of their own, read by index at 500,000 documents.
  // 1.2.7 measured 35_763: a card keeps the code of a sale without VAT.
  "build/index.mjs": 36_900,
  // 1.2.0 measured 78_595: the share of a discount taken back with returned goods, an invoice
  // issued anew within its sale and the accountant's export by invoice days are its own code.
  // 1.2.5 measured 81_998: the documents' list picks its way by filter and order.
  // 1.2.7 measured 85_090: drafts, cheques and promises follow their card, through a merge and in
  // the fourth migration step.
  "build/sqlite.mjs": 95_500,
  // 1.2.0 measured 86_952: the cells edited in place on every list.
  // 1.2.5 measured 89_100: a form writes nothing before what it shows is read.
  // 1.2.7 measured 89_286: the code of a sale without VAT on the card's form and summary.
  "build/react.mjs": 96_900,
  "build/testing.mjs": 3_000,
  "build/main.mjs": 2_000,
  "build/preload.mjs": 1_000,
};
const ENTRIES = ["index", "sqlite", "react", "testing", "main", "preload"];
const OUTPUTS = [
  ...Object.keys(BUDGETS),
  ...ENTRIES.map((entry) => `build/${entry}.cjs`),
  ...ENTRIES.map((entry) => `build/${entry}.d.ts`),
];

const missing = OUTPUTS.filter((file) => !existsSync(file));
if (missing.length > 0) {
  console.error(
    `report-size: missing ${missing.join(", ")}; run "npm run build" first`
  );
  process.exit(1);
}

const formatBytes = (bytes) => `${(bytes / 1000).toFixed(2)} kB`;

const rows = OUTPUTS.map((file) => {
  const content = readFileSync(file);
  return {
    file,
    raw: content.length,
    gzip: gzipSync(content, { level: 9 }).length,
    brotli: brotliCompressSync(content).length,
  };
});

console.log("| File | Raw | Gzip | Brotli | Gzip budget |");
console.log("| --- | --- | --- | --- | --- |");
for (const { file, raw, gzip, brotli } of rows) {
  const budget = BUDGETS[file];
  console.log(
    `| \`${file}\` | ${formatBytes(raw)} | ${formatBytes(gzip)} | ${formatBytes(brotli)} | ${budget === undefined ? "" : formatBytes(budget)} |`
  );
}

const over = rows.filter(
  ({ file, gzip }) => BUDGETS[file] !== undefined && gzip > BUDGETS[file]
);
for (const { file, gzip } of over) {
  console.error(
    `report-size: ${file} is ${gzip} B gzip, over its ${BUDGETS[file]} B budget`
  );
}
if (over.length > 0) process.exit(1);
console.log("\nEvery entry is within its gzip budget.");
