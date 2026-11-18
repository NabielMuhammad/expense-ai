import type {
  ExtractedReceiptResult,
  IAiFinanceService,
  ParsedMessageResult,
} from "@/domain/ports/ai-finance-service";

/**
 * Deterministic safe stub used before GEMINI_API_KEY is configured (Phase 1 / tests).
 */
export class NoopFinanceService implements IAiFinanceService {
  public async parseUserMessage(): Promise<ParsedMessageResult> {
    return {
      intent: "UNKNOWN_OR_INCOMPLETE",
      is_ambiguous: true,
      clarification_needed:
        "Layanan AI belum dikonfigurasi. Lengkapi GEMINI_API_KEY di .env terlebih dahulu.",
      transactions: [],
      question_filter: null,
    };
  }

  public async extractReceiptImage(): Promise<ExtractedReceiptResult> {
    return {
      readable: false,
      unreadable_reason:
        "Layanan Gemini Vision belum dikonfigurasi (GEMINI_API_KEY kosong).",
      merchant: null,
      transaction_date: null,
      date_inferred: false,
      amount: null,
      tax_amount: null,
      discount_amount: null,
      category_slug: "other",
      raw_items: [],
    };
  }

  public async summarizeFinancialData(): Promise<string> {
    return "Ringkasan siap saat GEMINI_API_KEY aktif.";
  }

  public async generateMonthlyInsight(): Promise<string> {
    return "";
  }
}
