export interface SystemCategoryDefinition {
  readonly name: string;
  readonly slug: string;
  readonly icon: string;
  readonly colorToken: string;
  readonly sortOrder: number;
}

/**
 * Canonical 11 system categories shared across Telegram Bot, PWA Dashboard,
 * AI classification schema, and PostgreSQL seed.
 * Uses emojis defined in desain.md.
 */
export const SYSTEM_CATEGORIES: readonly SystemCategoryDefinition[] = [
  {
    name: "Makanan & Minuman",
    slug: "food-beverage",
    icon: "🍜",
    colorToken: "amber",
    sortOrder: 1,
  },
  {
    name: "Transportasi & BBM",
    slug: "transportation",
    icon: "🚗",
    colorToken: "sky",
    sortOrder: 2,
  },
  {
    name: "Belanja",
    slug: "shopping",
    icon: "🛍️",
    colorToken: "violet",
    sortOrder: 3,
  },
  {
    name: "Tagihan & Utilitas",
    slug: "bills-utilities",
    icon: "💡",
    colorToken: "indigo",
    sortOrder: 4,
  },
  {
    name: "Tempat Tinggal",
    slug: "housing",
    icon: "🏠",
    colorToken: "blue",
    sortOrder: 5,
  },
  {
    name: "Kesehatan",
    slug: "health",
    icon: "💊",
    colorToken: "teal",
    sortOrder: 6,
  },
  {
    name: "Pendidikan",
    slug: "education",
    icon: "📚",
    colorToken: "cyan",
    sortOrder: 7,
  },
  {
    name: "Hiburan",
    slug: "entertainment",
    icon: "🎮",
    colorToken: "purple",
    sortOrder: 8,
  },
  {
    name: "Keluarga & Sosial",
    slug: "family-social",
    icon: "🤝",
    colorToken: "orange",
    sortOrder: 9,
  },
  {
    name: "Perawatan Diri",
    slug: "personal-care",
    icon: "💈",
    colorToken: "pink",
    sortOrder: 10,
  },
  {
    name: "Lainnya",
    slug: "other",
    icon: "📦",
    colorToken: "slate",
    sortOrder: 11,
  },
] as const;

export const SYSTEM_CATEGORY_SLUGS = SYSTEM_CATEGORIES.map((c) => c.slug);

export const SYSTEM_CATEGORY_BY_SLUG: ReadonlyMap<
  string,
  SystemCategoryDefinition
> = new Map(SYSTEM_CATEGORIES.map((category) => [category.slug, category]));

export function isSystemCategorySlug(slug: string): boolean {
  return SYSTEM_CATEGORY_BY_SLUG.has(slug);
}
