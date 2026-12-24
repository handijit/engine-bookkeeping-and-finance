/** The engine's word for whom the books are kept with, in every form its texts have: "cariye". */
const CARI =
  /(?<!\p{L})([Cc])ari(?=(?:(?:ler)?(?:i|in|e|de|den)?|yi|ye|nin|de|den|si|sinin|sine|sinde)(?!\p{L}))/gu;

/** The menu's name of the due list, where a text sends the reader to it. */
const DUES = /(?<!\p{L})Vadeler(?!\p{L})/gu;

/** The words that take the endings the engine's texts put on "cari": "müşteri", "müşteriye". */
const TAKES_ENDINGS = /[eiöü][^aeıioöuü]*i$/u;

/** The parts of a definition people read; its keys, SQL and choices' values stay as they are. */
const READ = new Set([
  "description",
  "help",
  "hint",
  "label",
  "placeholder",
  "title",
]);

type Say = (text: string) => string;

/**
 * A program's own words in the engine's sentences: the texts say "cari" and "Vadeler", and a
 * program that calls them otherwise reads its own words in them, endings and all.
 */
const createWording = ({
  account,
  dues,
}: {
  /** "Cari", or the program's own word for it: "Müşteri". */
  readonly account: string;
  /** The due list's name in the menu. */
  readonly dues: string;
}): Say => {
  if (account !== "Cari" && !TAKES_ENDINGS.test(account))
    throw new TypeError(
      `defineBookkeepingProgram: the word "${account}" does not take the endings of "Cari"`
    );
  const lower = account.toLocaleLowerCase("tr-TR");
  return (text) =>
    text
      .replace(CARI, (_, first: string) => (first === "C" ? account : lower))
      .replace(DUES, dues);
};

/** A definition (a report, a record) with every text people read in it said by `say`. */
const sayIn = <T>(value: T, say: Say): T => {
  if (Array.isArray(value))
    return value.map((item: unknown) => sayIn(item, say)) as T;
  if (
    typeof value !== "object" ||
    value === null ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, part]) => [
      key,
      typeof part === "string"
        ? READ.has(key)
          ? say(part)
          : part
        : sayIn(part as unknown, say),
    ])
  ) as T;
};

export type { Say };
export { createWording, sayIn };
