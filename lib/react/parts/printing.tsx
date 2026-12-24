import type { ProgramOutputItem, ProgramPrintable } from "@handijitcom/app-kit";
import {
  PRINTOUT_TEXTS,
  sayError,
  useDocumentActions,
  useEngine,
} from "@handijitcom/app-kit/program-react";
import { DocumentPreview, useReadOnly } from "@handijitcom/app-kit/react";
import { toast } from "@handijitcom/ui";
import { createContext, useContext, useMemo, useState } from "react";
import type { ReactElement, ReactNode } from "react";

type Items = readonly ProgramOutputItem[];
type Queued = {
  readonly document: ProgramPrintable;
  /** What it was rendered of. */
  readonly items: Items;
};
type Printing = {
  /** Shows a document as it prints (Yazdır, PDF kaydet, Kapat). */
  readonly print: (item: ProgramOutputItem) => Promise<void>;
  /** Shows several one after the other, each on its own paper. */
  readonly printAll: (items: Items) => Promise<void>;
  /** Shows several as one document, printed in one go. */
  readonly printMerged: (items: Items) => Promise<void>;
};

const PrintingContext = createContext<Printing | null>(null);

/**
 * The document in sight. One only looked at is not kept; Yazdır and PDF kaydet hand it out, and it
 * is kept as it was given (`outputs.keep`, ORTAK section 15).
 */
const Preview = ({
  queued: { document, items },
  onClose,
}: {
  readonly queued: Queued;
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const { loadPreview, onPrint, onSavePdf } = useDocumentActions();
  const isReadOnly = useReadOnly() !== null;
  const { heightMm, html, title, widthMm } = document;
  const keep = async (): Promise<void> => {
    // A program that takes no writes keeps nothing: the paper is out all the same.
    if (isReadOnly) return;
    try {
      await call("outputs.keep", { items });
    } catch (error) {
      toast.error(
        sayError(error, "Belge verildi ama kopyası saklanamadı. Yeniden basın.")
      );
    }
  };
  return (
    <DocumentPreview
      isOpen
      onClose={onClose}
      title={title}
      document={{
        html,
        widthMm,
        ...(heightMm === undefined ? {} : { heightMm }),
      }}
      fileName={title}
      onPrint={async (request) => {
        const answer = await onPrint(request);
        if (answer.printed) await keep();
        return answer;
      }}
      onSavePdf={async (request) => {
        const answer = await onSavePdf(request);
        if (answer.fileName !== null) await keep();
        return answer;
      }}
      loadPreview={loadPreview}
      testId="document-preview"
    />
  );
};

/** The printouts of every screen under it: they wait and are shown one after the other. */
const PrintingProvider = ({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement => {
  const { client } = useEngine();
  const [queue, setQueue] = useState<readonly Queued[]>([]);
  // Each document has its own preview: one's failure does not stand over the next.
  const [shown, setShown] = useState(0);
  const [first] = queue;
  const value = useMemo((): Printing => {
    const render = async (items: Items): Promise<void> => {
      try {
        const { document, error } = await client.outputs.render(items);
        if (document === null)
          toast.error(error ?? PRINTOUT_TEXTS.renderFailed);
        else setQueue((current) => [...current, { document, items }]);
      } catch (error) {
        toast.error(sayError(error, PRINTOUT_TEXTS.renderFailed));
      }
    };
    return {
      print: (item) => render([item]),
      printAll: async (items) => {
        for (const item of items) await render([item]);
      },
      printMerged: async (items) => {
        if (items.length > 0) await render(items);
      },
    };
  }, [client]);
  return (
    <PrintingContext value={value}>
      {children}
      {first === undefined ? null : (
        <Preview
          key={shown}
          queued={first}
          onClose={() => {
            setQueue((current) => current.slice(1));
            setShown((count) => count + 1);
          }}
        />
      )}
    </PrintingContext>
  );
};

const usePrinting = (): Printing => {
  const value = useContext(PrintingContext);
  if (value === null)
    throw new Error("usePrinting needs PrintingProvider above it.");
  return value;
};

export type { Printing };
export { PrintingProvider, usePrinting };
