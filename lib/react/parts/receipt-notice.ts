import { toast } from "@handijitcom/ui";

/** The notices on screen that print a movement's receipt, by the movement. */
const shown = new Map<string, number>();

/** Says money was taken or paid, with its receipt to print. */
const sayReceipt = (
  message: string,
  movement: string,
  print: () => void
): void => {
  shown.set(
    movement,
    toast.success(message, {
      action: { label: "Makbuz yazdır", onClick: print },
    })
  );
};

/** A movement taken back has no receipt: the notice that offers it closes. */
const closeReceiptNotice = (movement: string): void => {
  const notice = shown.get(movement);
  if (notice === undefined) return;
  shown.delete(movement);
  toast.dismiss(notice);
};

export { closeReceiptNotice, sayReceipt };
