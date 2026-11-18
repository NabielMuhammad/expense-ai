"use client";

import { useEffect, useState } from "react";
import { formatIdr } from "@/domain/money/idr";

/**
 * Displays tabular IDR with subtle 300ms count-up animation, automatically
 * respecting prefers-reduced-motion.
 */
export function CountUpMoney({
  amount,
  className = "",
}: {
  readonly amount: number;
  readonly className?: string;
}) {
  const [displayed, setDisplayed] = useState(amount);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      const id = requestAnimationFrame(() => setDisplayed(amount));
      return () => cancelAnimationFrame(id);
    }

    const startValue = displayed;
    const delta = amount - startValue;
    if (delta === 0) return;

    const duration = 300;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayed(Math.round(startValue + delta * eased));
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // Intentionally animate smoothly from last rendered displayed value when target amount changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount]);

  return (
    <span className={`tabular-money ${className}`}>{formatIdr(displayed)}</span>
  );
}
