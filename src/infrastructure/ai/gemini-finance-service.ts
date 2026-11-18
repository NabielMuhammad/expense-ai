import { GoogleGenAI, Type } from "@google/genai";
import {
  ExtractedReceiptResultSchema,
  ParsedMessageResultSchema,
  type ExtractedReceiptResult,
  type IAiFinanceService,
  type ParsedMessageResult,
} from "@/domain/ports/ai-finance-service";

const AI_TIMEOUT_MS = 15_000;
const AI_VISION_TIMEOUT_MS = 30_000;

export class AiTimeoutError extends Error {
  constructor(message = "Permintaan ke Gemini AI melebihi batas waktu.") {
    super(message);
    this.name = "AiTimeoutError";
  }
}

function cleanJsonText(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith("```json")) {
    cleaned = cleaned.slice(7);
  } else if (cleaned.startsWith("```")) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.endsWith("```")) {
    cleaned = cleaned.slice(0, -3);
  }
  return cleaned.trim();
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number = AI_TIMEOUT_MS,
): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      reject(new AiTimeoutError());
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

async function withRetry<T>(
  fn: () => Promise<T>,
  retries = 1,
  delayMs = 1000,
): Promise<T> {
  try {
    return await fn();
  } catch (error: unknown) {
    const err = error as { status?: number; message?: string } | undefined;
    const isTransient =
      err?.status === 503 ||
      err?.status === 429 ||
      (typeof err?.message === "string" &&
        (err.message.includes("high demand") ||
          err.message.includes("UNAVAILABLE") ||
          err.message.includes("Resource has been exhausted")));
    if (retries > 0 && isTransient) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return await withRetry(fn, retries - 1, delayMs * 2);
    }
    throw error;
  }
}

export class GeminiFinanceService implements IAiFinanceService {
  private readonly client: GoogleGenAI;
  private readonly model: string;

  constructor(options: { readonly apiKey: string; readonly model?: string }) {
    this.client = new GoogleGenAI({ apiKey: options.apiKey });
    this.model = options.model ?? "gemini-3.5-flash";
  }

  public async parseUserMessage(
    text: string,
    currentDateContext: string,
    availableCategorySlugs: readonly string[],
  ): Promise<ParsedMessageResult> {
    const systemInstruction = [
      "Kamu adalah parser transaksi keuangan berbahasa Indonesia untuk Expense AI.",
      currentDateContext,
      `Slug kategori yang valid: ${availableCategorySlugs.join(", ")}.`,
      "Aturan ketat:",
      "1. Klasifikasikan intent ke RECORD_EXPENSE, ASK_QUESTION, atau UNKNOWN_OR_INCOMPLETE.",
      "2. Jika pengguna mencatat pengeluaran tanpa nominal yang jelas (contoh: 'tadi makan siang'), set is_ambiguous=true, transactions=[], dan isi clarification_needed dengan pertanyaan singkat dalam bahasa Indonesia santai ('kamu').",
      "3. Nominal dalam IDR integer tanpa desimal (25rb = 25000, 1.5jt = 1500000).",
      "4. Jangan pernah mengarang angka atau menghitung total keseluruhan; cukup ekstrak setiap transaksi secara terpisah.",
    ].join("\n");

    const response = await withTimeout(
      withRetry(() =>
        this.client.models.generateContent({
          model: this.model,
          contents: text,
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                intent: {
                  type: Type.STRING,
                  enum: [
                    "RECORD_EXPENSE",
                    "ASK_QUESTION",
                    "UNKNOWN_OR_INCOMPLETE",
                  ],
                },
                is_ambiguous: { type: Type.BOOLEAN },
                clarification_needed: { type: Type.STRING, nullable: true },
                transactions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      amount: { type: Type.INTEGER },
                      currency: { type: Type.STRING, enum: ["IDR"] },
                      description: { type: Type.STRING },
                      category_slug: { type: Type.STRING },
                      transaction_date: { type: Type.STRING },
                      merchant: { type: Type.STRING, nullable: true },
                      confidence: { type: Type.NUMBER },
                    },
                    required: [
                      "amount",
                      "currency",
                      "description",
                      "category_slug",
                      "transaction_date",
                      "confidence",
                    ],
                  },
                },
                question_filter: {
                  type: Type.OBJECT,
                  nullable: true,
                  properties: {
                    metric: {
                      type: Type.STRING,
                      enum: ["SUM", "COUNT", "TOP_CATEGORIES", "DAILY_TREND"],
                    },
                    date_range: {
                      type: Type.STRING,
                      enum: [
                        "today",
                        "yesterday",
                        "this_week",
                        "this_month",
                        "last_month",
                      ],
                    },
                    category_slug: { type: Type.STRING, nullable: true },
                  },
                  required: ["metric", "date_range"],
                },
              },
              required: ["intent", "is_ambiguous", "transactions"],
            },
          },
        }),
      ),
    );

    const rawText = response.text;
    if (!rawText) {
      throw new Error("Gemini tidak mengembalikan output teks JSON");
    }

    const cleanedText = cleanJsonText(rawText);
    return ParsedMessageResultSchema.parse(JSON.parse(cleanedText));
  }

  public async extractReceiptImage(
    imageBuffer: Buffer,
    mimeType: string,
    currentDateContext: string,
    availableCategorySlugs: readonly string[],
  ): Promise<ExtractedReceiptResult> {
    const systemInstruction = [
      "Kamu adalah ekstraktor struk belanja berbahasa Indonesia untuk Expense AI.",
      currentDateContext,
      `Slug kategori yang valid: ${availableCategorySlugs.join(", ")}.`,
      "Aturan ketat:",
      "1. Jika foto buram atau total bayar tidak terbaca dengan pasti, set readable=false dan isi unreadable_reason. DILARANG MENEBAK ANGKA.",
      "2. amount adalah total pembayaran akhir setelah pajak/diskon (bukan uang tunai yang diserahkan atau kembalian).",
      "3. Format transaction_date WAJIB 'YYYY-MM-DD' (contoh: 2026-11-16). Konversi format tanggal DD/MM/YYYY atau DD-MM-YYYY dari struk ke format ISO YYYY-MM-DD.",
      "4. Jika tanggal di struk tidak terlihat jelas, gunakan tanggal hari ini WIB dan set date_inferred=true.",
      "5. Semua nominal uang (amount, tax_amount, discount_amount, unit_price, subtotal) WAJIB berupa integer positif tanpa desimal atau minus.",
    ].join("\n");

    const response = await withTimeout(
      withRetry(() =>
        this.client.models.generateContent({
          model: this.model,
          contents: [
            {
              inlineData: {
                mimeType,
                data: imageBuffer.toString("base64"),
              },
            },
            { text: "Ekstrak data struk belanja ini ke format JSON terstruktur." },
          ],
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                readable: { type: Type.BOOLEAN },
                unreadable_reason: { type: Type.STRING, nullable: true },
                merchant: { type: Type.STRING, nullable: true },
                transaction_date: { type: Type.STRING, nullable: true },
                date_inferred: { type: Type.BOOLEAN },
                amount: { type: Type.INTEGER, nullable: true },
                tax_amount: { type: Type.INTEGER, nullable: true },
                discount_amount: { type: Type.INTEGER, nullable: true },
                category_slug: { type: Type.STRING },
                raw_items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      qty: { type: Type.NUMBER },
                      unit_price: { type: Type.INTEGER },
                      subtotal: { type: Type.INTEGER },
                    },
                    required: ["name", "qty", "unit_price", "subtotal"],
                  },
                },
              },
              required: ["readable", "category_slug", "raw_items"],
            },
          },
        }),
      ),
      AI_VISION_TIMEOUT_MS,
    );

    const rawText = response.text;
    if (!rawText) {
      throw new Error("Gemini Vision tidak mengembalikan output teks JSON");
    }

    const cleanedText = cleanJsonText(rawText);
    return ExtractedReceiptResultSchema.parse(JSON.parse(cleanedText));
  }

  public async summarizeFinancialData(
    question: string,
    aggregatedData: Record<string, unknown>,
  ): Promise<string> {
    const prompt = [
      `Pertanyaan pengguna: ${question}`,
      `Data eksak dari database PostgreSQL (JANGAN mengubah angka): ${JSON.stringify(aggregatedData)}`,
      "Buat jawaban singkat, ramah (sapaan 'kamu'), akurat 100% sesuai angka di atas, dalam format HTML Telegram yang rapi (<b>, <code>).",
    ].join("\n\n");

    const response = await withTimeout(
      withRetry(() =>
        this.client.models.generateContent({
          model: this.model,
          contents: prompt,
        }),
      ),
    );

    return response.text?.trim() || "Ringkasan siap dilihat di dashboard.";
  }

  public async generateMonthlyInsight(
    monthlyStats: Record<string, unknown>,
  ): Promise<string> {
    const prompt = [
      `Statistik pengeluaran bulanan eksak dari database: ${JSON.stringify(monthlyStats)}`,
      "Berikan 2-3 poin insight penghematan singkat berbahasa Indonesia dengan nada sopan dan praktis tanpa mengubah satu pun nominal angka.",
    ].join("\n\n");

    const response = await withTimeout(
      withRetry(() =>
        this.client.models.generateContent({
          model: this.model,
          contents: prompt,
        }),
      ),
    );

    return response.text?.trim() || "";
  }
}
