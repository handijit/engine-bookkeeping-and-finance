/** A ready sentence as the quick movement reads it. */
type QuickText = {
  readonly text: string;
  readonly shortcut: string | null;
  readonly side: string | null;
  readonly default_amount: number | null;
};

const folded = (text: string): string => text.trim().toLocaleLowerCase("tr-TR");

/** The ready sentence whose shortcut was typed; null when the text is the user's own. */
const quickTextOf = <T extends QuickText>(
  texts: readonly T[],
  typed: string
): T | null => {
  const wanted = folded(typed);
  return wanted === ""
    ? null
    : (texts.find(
        ({ shortcut }) => shortcut !== null && folded(shortcut) === wanted
      ) ?? null);
};

export type { QuickText };
export { quickTextOf };
