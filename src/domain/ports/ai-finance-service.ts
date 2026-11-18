import { z } from "zod";

export const ParsedExpenseItemSchema = z.object({
  amount: z.number().int().positive(),
  currency: z.literal("IDR").default("IDR"),
  description: z.string().trim().min(1).max(200),
  category_slug: z.string().trim().min(1).max(64),
  transaction_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  merchant: z.string().trim().max(120).nullable().default(null),
  confidence: z.number().min(0).max(1),
});

export const ParsedMessageResultSchema = z.object({
  intent: z.enum(["RECORD_EXPENSE", "ASK_QUESTION", "UNKNOWN_OR_INCOMPLETE"]),
  is_ambiguous: z.boolean(),
  clarification_needed: z.string().trim().max(300).nullable().default(null),
  transactions: z.array(ParsedExpenseItemSchema).max(20).default([]),
  question_filter: z
    .object({
      metric: z.enum(["SUM", "COUNT", "TOP_CATEGORIES", "DAILY_TREND"]),
      date_range: z.enum([
        "today",
        "yesterday",
        "this_week",
        "this_month",
        "last_month",
      ]),
      category_slug: z.string().trim().nullable().default(null),
    })
    .nullable()
    .default(null),
});

export type ParsedMessageResult = z.infer<typeof ParsedMessageResultSchema>;

export function normalizeReceiptDate(val: unknown): string | null {
  if (typeof val !== "string") {
    return null;
  }
  const trimmed = val.trim();
  // 1. ISO YYYY-MM-DD (e.g. 2026-11-16 or 2026/11/16 14:05)
  const isoMatch = /\b(20\d{2})[/-](\d{1,2})[/-](\d{1,2})\b/.exec(trimmed);
  if (isoMatch) {
    const y = isoMatch[1]!;
    const m = isoMatch[2]!.padStart(2, "0");
    const d = isoMatch[3]!.padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  // 2. DMY DD/MM/YYYY or DD-MM-YYYY (e.g. 16/11/2026 14:05)
  const dmyMatch = /\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/.exec(trimmed);
  if (dmyMatch) {
    const d = dmyMatch[1]!.padStart(2, "0");
    const m = dmyMatch[2]!.padStart(2, "0");
    const y = dmyMatch[3]!;
    return `${y}-${m}-${d}`;
  }
  return null;
}

export const ReceiptLineItemSchema = z.object({
  name: z.string().trim().min(1).max(200).default("Item"),
  qty: z.preprocess(
    (v) => (typeof v === "number" && v > 0 ? v : 1),
    z.number().positive().default(1),
  ),
  unit_price: z.preprocess(
    (v) => (typeof v === "number" ? Math.max(0, Math.round(Math.abs(v))) : 0),
    z.number().int().nonnegative().default(0),
  ),
  subtotal: z.preprocess(
    (v) => (typeof v === "number" ? Math.max(0, Math.round(Math.abs(v))) : 0),
    z.number().int().nonnegative().default(0),
  ),
});

export const ExtractedReceiptResultSchema = z.object({
  readable: z.boolean(),
  unreadable_reason: z.string().trim().max(300).nullable().default(null),
  merchant: z.string().trim().max(120).nullable().default(null),
  transaction_date: z.preprocess(
    (val) => normalizeReceiptDate(val),
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  ),
  date_inferred: z.boolean().default(false),
  amount: z.preprocess(
    (val) =>
      typeof val === "number" && val > 0 ? Math.round(val) : null,
    z.number().int().positive().nullable().default(null),
  ),
  tax_amount: z.preprocess(
    (val) =>
      typeof val === "number" ? Math.max(0, Math.round(Math.abs(val))) : null,
    z.number().int().nonnegative().nullable().default(null),
  ),
  discount_amount: z.preprocess(
    (val) =>
      typeof val === "number" ? Math.max(0, Math.round(Math.abs(val))) : null,
    z.number().int().nonnegative().nullable().default(null),
  ),
  category_slug: z.string().trim().min(1).max(64).default("shopping"),
  raw_items: z.array(ReceiptLineItemSchema).max(100).default([]),
});

export type ExtractedReceiptResult = z.infer<typeof ExtractedReceiptResultSchema>;

export interface IAiFinanceService {
  parseUserMessage(
    text: string,
    currentDateContext: string,
    availableCategorySlugs: readonly string[],
  ): Promise<ParsedMessageResult>;

  extractReceiptImage(
    imageBuffer: Buffer,
    mimeType: string,
    currentDateContext: string,
    availableCategorySlugs: readonly string[],
  ): Promise<ExtractedReceiptResult>;

  summarizeFinancialData(
    question: string,
    aggregatedData: Record<string, unknown>,
  ): Promise<string>;

  generateMonthlyInsight(
    monthlyStats: Record<string, unknown>,
  ): Promise<string>;
}
