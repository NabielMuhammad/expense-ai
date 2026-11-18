"use client";

import type { CSSProperties } from "react";
import { getCategoryVisualPalette } from "@/domain/categories/category-colors";

interface CategoryChipProps {
  readonly icon: string;
  readonly name: string;
  readonly colorToken?: string | null;
  readonly size?: "sm" | "md";
}

export function CategoryChip({
  icon,
  name,
  colorToken,
  size = "sm",
}: CategoryChipProps) {
  const palette = getCategoryVisualPalette(colorToken);

  const chipStyle = {
    backgroundColor: `light-dark(${palette.chipBgLight}, ${palette.chipBgDark})`,
    color: `light-dark(${palette.chipTextLight}, ${palette.chipTextDark})`,
    borderColor: "var(--border)",
  } as CSSProperties;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap ${
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm"
      }`}
      style={chipStyle}
    >
      <span aria-hidden="true">{icon}</span>
      <span>{name}</span>
    </span>
  );
}
