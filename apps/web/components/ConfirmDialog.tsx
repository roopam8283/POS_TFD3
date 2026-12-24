"use client";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Go back",
  destructive = true,
  busy = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center overflow-y-auto bg-black/40 p-4 sm:items-center no-print">
      <div className="my-4 w-full max-w-md rounded-lg bg-white p-5 shadow">
        <h2 className="mb-3 text-2xl font-semibold">{title}</h2>
        <p className="mb-5 text-lg text-stone-700">{message}</p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            className="min-h-12 flex-1 rounded-lg bg-stone-200 text-lg"
            onClick={onCancel}
            disabled={busy}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`min-h-12 flex-1 rounded-lg text-lg text-white disabled:bg-stone-400 ${
              destructive ? "bg-red-700" : "bg-stone-900"
            }`}
            onClick={onConfirm}
            disabled={busy}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
