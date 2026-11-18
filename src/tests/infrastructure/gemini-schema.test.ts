import { describe, expect, it } from "vitest";
import {
  ExtractedReceiptResultSchema,
  ParsedMessageResultSchema,
} from "@/domain/ports/ai-finance-service";

describe("AI Structured Output Zod Contracts (PRD Section 7)", () => {
  it("accepts valid single/multi-expense Gemini JSON", () => {
    const parsed = ParsedMessageResultSchema.parse({
      intent: "RECORD_EXPENSE",
      is_ambiguous: false,
      clarification_needed: null,
      transactions: [
        {
          amount: 25000,
          currency: "IDR",
          description: "Ayam geprek",
          category_slug: "food-beverage",
          transaction_date: "2026-10-29",
          merchant: null,
          confidence: 0.95,
        },
      ],
    });

    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.transactions[0]?.amount).toBe(25000);
  });

  it("rejects hallucinated non-positive amounts or invalid date formats", () => {
    expect(() =>
      ParsedMessageResultSchema.parse({
        intent: "RECORD_EXPENSE",
        is_ambiguous: false,
        transactions: [
          {
            amount: 0,
            currency: "IDR",
            description: "Gratis",
            category_slug: "other",
            transaction_date: "29-10-2026",
            confidence: 0.9,
          },
        ],
      }),
    ).toThrow();
  });

  it("validates receipt extraction schema with raw_items", () => {
    const receipt = ExtractedReceiptResultSchema.parse({
      readable: true,
      merchant: "Indomaret",
      transaction_date: "2026-10-29",
      date_inferred: false,
      amount: 48500,
      tax_amount: 0,
      discount_amount: 0,
      category_slug: "shopping",
      raw_items: [
        {
          name: "Kopi Kenangan",
          qty: 1,
          unit_price: 9500,
          subtotal: 9500,
        },
      ],
    });

    expect(receipt.readable).toBe(true);
    expect(receipt.raw_items[0]?.subtotal).toBe(9500);
  });
});
