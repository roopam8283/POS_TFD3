"use client";

const PIN_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"];

type PinPadProps = {
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
};

export function PinPad({ value, onChange, maxLength = 12 }: PinPadProps) {
  function pressKey(key: string): void {
    if (key === "C") {
      onChange("");
      return;
    }
    if (key === "⌫") {
      onChange(value.slice(0, -1));
      return;
    }
    onChange(value.length >= maxLength ? value : value + key);
  }

  return (
    <div className="grid w-full max-w-sm grid-cols-3 gap-3">
      {PIN_KEYS.map((key) => (
        <button
          key={key}
          type="button"
          className="min-h-16 rounded-card bg-surface-2 text-2xl text-ink"
          onClick={() => pressKey(key)}
        >
          {key}
        </button>
      ))}
    </div>
  );
}

export function PinDots({ value }: { value: string }) {
  return (
    <p className="my-4 min-h-10 text-center text-4xl tracking-[0.4em]">
      {value.replace(/./g, "•")}
    </p>
  );
}
