import type { Load } from "@handijitcom/app-kit/program-react";
import { ConfirmDialog } from "@handijitcom/ui";
import type { FC } from "react";

type UnreadDialogProps = {
  readonly title: string;
  /** What a dialog waits for before it opens. */
  readonly reads: readonly Pick<Load<unknown>, "error" | "reload">[];
  readonly onClose: () => void;
};

/** In the place of a dialog whose data could not be read: why, and trying again. */
const UnreadDialog: FC<UnreadDialogProps> = ({ title, reads, onClose }) => {
  const failed = reads.filter(({ error }) => error !== null);
  return failed.length === 0 ? null : (
    <ConfirmDialog
      isOpen
      variant="neutral"
      title={title}
      description={failed[0]?.error}
      confirmLabel="Yeniden dene"
      cancelLabel="Kapat"
      onConfirm={() => {
        for (const { reload } of failed) reload();
      }}
      onClose={onClose}
    />
  );
};

export { UnreadDialog };
