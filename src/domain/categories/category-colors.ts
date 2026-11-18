/**
 * Desaturated warm category color tokens harmonized for Cream (#F3EEE3) and
 * Ink Black (#111111) per desain 1.md. Deliberately avoids Burnt Orange,
 * Status Green, Mustard, and Crimson.
 */
export interface CategoryVisualPalette {
  readonly chipBgLight: string;
  readonly chipBgDark: string;
  readonly chipTextLight: string;
  readonly chipTextDark: string;
  readonly chartColor: string;
}

const PALETTE_BY_TOKEN: Record<string, CategoryVisualPalette> = {
  amber: {
    chipBgLight: "#EFE4D1",
    chipBgDark: "rgba(155, 114, 68, 0.22)",
    chipTextLight: "#5B3E1E",
    chipTextDark: "#E4C49F",
    chartColor: "#8A6238",
  },
  sky: {
    chipBgLight: "#DFEAEE",
    chipBgDark: "rgba(78, 116, 138, 0.24)",
    chipTextLight: "#284B5E",
    chipTextDark: "#A9CDD9",
    chartColor: "#487085",
  },
  violet: {
    chipBgLight: "#EBE1EA",
    chipBgDark: "rgba(133, 94, 128, 0.24)",
    chipTextLight: "#563252",
    chipTextDark: "#DDB9D8",
    chartColor: "#825A7D",
  },
  indigo: {
    chipBgLight: "#E2E3EE",
    chipBgDark: "rgba(95, 99, 145, 0.24)",
    chipTextLight: "#363A63",
    chipTextDark: "#BFC4EC",
    chartColor: "#5C6091",
  },
  blue: {
    chipBgLight: "#E1E7EC",
    chipBgDark: "rgba(85, 108, 129, 0.24)",
    chipTextLight: "#2F475C",
    chipTextDark: "#B4CCE0",
    chartColor: "#546C82",
  },
  teal: {
    chipBgLight: "#DFECEA",
    chipBgDark: "rgba(77, 118, 115, 0.24)",
    chipTextLight: "#294F4D",
    chipTextDark: "#ABD3CF",
    chartColor: "#4F7875",
  },
  cyan: {
    chipBgLight: "#E0EAEC",
    chipBgDark: "rgba(82, 116, 125, 0.24)",
    chipTextLight: "#2B4C54",
    chipTextDark: "#AED1DA",
    chartColor: "#527680",
  },
  purple: {
    chipBgLight: "#E9E1EC",
    chipBgDark: "rgba(116, 94, 134, 0.24)",
    chipTextLight: "#4B335E",
    chipTextDark: "#CEBBE0",
    chartColor: "#755C8C",
  },
  orange: {
    chipBgLight: "#ECE3D9",
    chipBgDark: "rgba(143, 107, 81, 0.24)",
    chipTextLight: "#573C27",
    chipTextDark: "#DFC3AE",
    chartColor: "#8D684E",
  },
  pink: {
    chipBgLight: "#EEE1E4",
    chipBgDark: "rgba(135, 92, 104, 0.24)",
    chipTextLight: "#59303C",
    chipTextDark: "#DFB8C2",
    chartColor: "#8A5E6A",
  },
  slate: {
    chipBgLight: "#E6E1D6",
    chipBgDark: "rgba(115, 110, 99, 0.24)",
    chipTextLight: "#47433A",
    chipTextDark: "#C9C3B6",
    chartColor: "#736D60",
  },
};

export const CATEGORY_COLOR_TOKENS = Object.keys(PALETTE_BY_TOKEN);

export function getCategoryVisualPalette(
  colorToken: string | null | undefined,
): CategoryVisualPalette {
  if (colorToken && PALETTE_BY_TOKEN[colorToken]) {
    return PALETTE_BY_TOKEN[colorToken]!;
  }
  return PALETTE_BY_TOKEN.slate!;
}
