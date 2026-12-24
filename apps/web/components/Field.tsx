import type { InputHTMLAttributes, ReactNode } from "react";

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
  children?: ReactNode;
};

export function Field({ label, error, id, className = "", ...props }: FieldProps) {
  const fieldId = id ?? label.toLowerCase().replace(/\s+/g, "-");
  return (
    <label className="block text-lg text-ink" htmlFor={fieldId}>
      {label}
      <input
        id={fieldId}
        className={`mt-1 min-h-12 w-full rounded-card border border-line bg-surface px-3 text-lg ${className}`}
        {...props}
      />
      {error ? <span className="mt-1 block text-base text-red-700">{error}</span> : null}
    </label>
  );
}
