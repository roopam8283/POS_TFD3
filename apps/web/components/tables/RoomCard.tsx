"use client";

type RoomCardProps = {
  number: string;
  guestName: string | null;
  busy: boolean;
  onOpen: () => void;
};

export function RoomCard({ number, guestName, busy, onOpen }: RoomCardProps) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onOpen}
      className="flex min-h-36 flex-col items-center rounded-card border border-line bg-surface p-3 text-center shadow-card disabled:opacity-60"
      aria-label={`Room ${number}, ${guestName ?? "Occupied"}`}
    >
      <span className="text-4xl leading-none" aria-hidden="true">
        🚪
      </span>
      <span className="mt-2 text-2xl font-semibold text-ink">{number}</span>
      <span className="text-sm text-muted">{guestName ?? "Occupied"}</span>
    </button>
  );
}
