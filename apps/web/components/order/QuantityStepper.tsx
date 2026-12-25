"use client";

type QuantityStepperProps = {
  name: string;
  quantity: number;
  disabled?: boolean;
  decreaseDisabled?: boolean;
  increaseDisabled?: boolean;
  onDecrease: () => void;
  onIncrease: () => void;
  compact?: boolean;
};

export function QuantityStepper({
  name,
  quantity,
  disabled = false,
  decreaseDisabled = false,
  increaseDisabled = false,
  onDecrease,
  onIncrease,
  compact = false,
}: QuantityStepperProps) {
  const buttonClass = compact
    ? "inline-flex min-h-11 min-w-11 items-center justify-center rounded-card bg-surface-2 text-lg text-ink disabled:opacity-50"
    : "inline-flex min-h-11 min-w-11 items-center justify-center rounded-card bg-surface-2 text-xl text-ink disabled:opacity-50";
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        className={buttonClass}
        aria-label={`Decrease quantity of ${name}`}
        disabled={disabled || decreaseDisabled || quantity <= 0}
        onClick={onDecrease}
      >
        −
      </button>
      <span
        className={`min-w-6 text-center font-semibold text-ink ${compact ? "text-sm" : "text-lg"}`}
        aria-live="polite"
        aria-atomic="true"
        aria-label={`${name} quantity ${quantity}`}
      >
        {quantity}
      </span>
      <button
        type="button"
        className={buttonClass}
        aria-label={`Increase quantity of ${name}`}
        disabled={disabled || increaseDisabled}
        onClick={onIncrease}
      >
        +
      </button>
    </div>
  );
}
