"use client";

import { useState } from "react";

interface IdrAmountInputProps {
  readonly id: string;
  readonly name?: string;
  readonly value: number;
  readonly onChange: (amount: number) => void;
  readonly placeholder?: string;
  readonly large?: boolean;
  readonly required?: boolean;
  readonly autoFocus?: boolean;
  readonly ariaDescribedBy?: string;
}

function formatThousandDots(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "";
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function IdrAmountInput({
  id,
  name = "amount",
  value,
  onChange,
  placeholder = "25.000",
  large = false,
  required = true,
  autoFocus = false,
  ariaDescribedBy,
}: IdrAmountInputProps) {
  const [touched, setTouched] = useState(false);

  const formattedValue = formatThousandDots(value);
  const showInvalidError = touched && value <= 0;

  return (
    <div>
      <div
        className={`flex items-center rounded-[10px] border transition-colors ${
          large ? "min-h-14 px-4" : "min-h-11 px-3"
        }`}
        style={{
          backgroundColor: showInvalidError
            ? "var(--status-danger-tint)"
            : "var(--surface)",
          borderColor: showInvalidError ? "var(--status-danger)" : "var(--border)",
        }}
      >
        <span
          className={`select-none font-bold ${large ? "text-xl" : "text-sm"}`}
          style={{ color: "var(--text-secondary)" }}
        >
          Rp
        </span>
        <input
          id={id}
          name={name}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          required={required}
          autoFocus={autoFocus}
          aria-invalid={showInvalidError ? "true" : undefined}
          aria-describedby={ariaDescribedBy}
          value={formattedValue}
          placeholder={placeholder}
          onChange={(e) => {
            const digitsOnly = e.target.value.replace(/\D+/g, "");
            if (!digitsOnly) {
              onChange(0);
              return;
            }
            const parsed = Math.min(9_999_999_999, Number.parseInt(digitsOnly, 10));
            onChange(Number.isFinite(parsed) ? parsed : 0);
          }}
          onBlur={() => setTouched(true)}
          className={`tabular-money w-full border-0 bg-transparent ps-2 focus:outline-none ${
            large ? "text-2xl font-bold tracking-tight" : "text-sm font-semibold"
          }`}
          style={{ color: "var(--text)" }}
        />
      </div>
      {showInvalidError && (
        <p
          role="alert"
          className="mt-1 text-xs font-medium"
          style={{ color: "var(--status-danger-text)" }}
        >
          Nominal harus lebih besar dari Rp0.
        </p>
      )}
    </div>
  );
}
