import { describe, expect, it } from "vitest";
import {
  escapeHtml,
  formatAiError,
  formatAiTimeout,
  formatBudgetAlerts,
  formatBudgetOverview,
  formatClarification,
  formatDeletedMessage,
  formatMultiConfirmation,
  formatPeriodSummary,
  formatSingleConfirmation,
  isHttpsDashboardUrl,
  multiConfirmationKeyboard,
  renderProgressBar,
} from "@/application/telegram/message-formatter";

const makeTx = (overrides: Record<string, unknown> = {}) => ({
  id: "11111111-1111-4111-8111-111111111111",
  userId: "u-001",
  categoryId: "cat-001",
  amount: 25000n,
  currency: "IDR",
  description: "Ayam geprek",
  merchant: null,
  transactionDate: new Date("2026-10-29T00:00:00.000Z"),
  source: "TELEGRAM_TEXT" as const,
  status: "CONFIRMED" as const,
  idempotencyKey: null,
  telegramChatId: null,
  telegramMessageId: null,
  receiptPath: null,
  rawItems: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
  category: {
    id: "cat-001",
    name: "Makanan & Minuman",
    slug: "food-beverage",
    icon: "🍜",
  },
  ...overrides,
});

describe("Telegram Message Formatter", () => {
  it("escapes HTML special characters", () => {
    expect(escapeHtml("<b>test & 'go'</b>")).toBe(
      "&lt;b&gt;test &amp; 'go'&lt;/b&gt;",
    );
  });

  it("renders 10-block monospace progress bars and clamps bounds", () => {
    expect(renderProgressBar(0)).toBe("░░░░░░░░░░");
    expect(renderProgressBar(50)).toBe("█████░░░░░");
    expect(renderProgressBar(85)).toBe("█████████░");
    expect(renderProgressBar(150)).toBe("██████████");
  });

  it("formats single confirmation with 'Hari ini' label when matching todayIso", () => {
    const tx = makeTx();
    const todayMsg = formatSingleConfirmation(tx, "2026-10-29", "2026-10-29");
    expect(todayMsg).toContain("✅ <b>Tercatat!</b>");
    expect(todayMsg).toContain("<b>Ayam geprek</b> — Rp25.000");
    expect(todayMsg).toContain("🍜 Makanan &amp; Minuman · 📅 Hari ini (29 Okt 2026)");

    const pastMsg = formatSingleConfirmation(tx, "2026-10-28", "2026-10-29");
    expect(pastMsg).toContain("📅 28 Okt 2026");
    expect(pastMsg).not.toContain("Hari ini");
  });

  it("builds multi-expense keyboard within Telegram limits (<=3 per row, callback_data <=64 bytes)", () => {
    const txs = [
      makeTx({ id: "11111111-1111-4111-8111-111111111111", description: "Kopi", amount: 18000n }),
      makeTx({ id: "22222222-2222-4222-8222-222222222222", description: "Parkir", amount: 5000n }),
      makeTx({ id: "33333333-3333-4333-8333-333333333333", description: "Roti", amount: 12000n }),
      makeTx({ id: "44444444-4444-4444-8444-444444444444", description: "Air", amount: 4000n }),
    ];

    const text = formatMultiConfirmation(txs, 39000n);
    expect(text).toContain("4 Transaksi Tercatat! (Total: Rp39.000)");
    expect(text).toContain("1. <b>Kopi</b>");
    expect(text).toContain("4. <b>Air</b>");

    const keyboard = multiConfirmationKeyboard(txs);
    expect(keyboard).toHaveLength(3); // 3 edit + 1 edit + 1 destructive row
    expect(keyboard[0]).toHaveLength(3);
    expect(keyboard[1]).toHaveLength(1);
    expect(keyboard[2]).toEqual([
      {
        text: "🗑️ Batalkan Semua",
        callback_data: "delall:11111111-1111-4111-8111-111111111111",
      },
    ]);

    for (const row of keyboard) {
      for (const btn of row) {
        if (btn.callback_data) {
          expect(Buffer.byteLength(btn.callback_data, "utf8")).toBeLessThanOrEqual(64);
        }
      }
    }
  });

  it("formats deleted message, budget alerts, summaries, and error notices", () => {
    expect(formatDeletedMessage(makeTx())).toBe(
      "🗑️ <b>Dihapus:</b> Ayam geprek — Rp25.000",
    );

    expect(formatBudgetAlerts([])).toBe("");
    const warn = formatBudgetAlerts([
      {
        thresholdCrossed: 80,
        categoryName: "Makanan & Minuman",
        categoryIcon: "🍜",
        spent: 765000n,
        budgetAmount: 900000n,
        percentage: 85,
      },
    ]);
    expect(warn).toContain("⚠️ <b>Perhatian:</b> Budget Makanan &amp; Minuman");
    expect(warn).toContain("85% (Rp765.000 / Rp900.000)");

    const danger = formatBudgetAlerts([
      {
        thresholdCrossed: 100,
        categoryName: "Belanja",
        categoryIcon: "🛍️",
        spent: 640000n,
        budgetAmount: 500000n,
        percentage: 128,
      },
    ]);
    expect(danger).toContain("🔴 <b>Perhatian:</b>");

    expect(
      formatPeriodSummary("Hari Ini", {
        totalSpent: 0n,
        transactionCount: 0,
        topCategories: [],
      }),
    ).toContain("Belum ada transaksi");

    expect(formatBudgetOverview([], "November 2026")).toContain(
      "Belum ada anggaran",
    );
    expect(formatClarification("Berapa harganya?")).toBe("❓ Berapa harganya?");
    expect(formatAiTimeout()).toContain("15 detik");
    expect(formatAiError()).toContain("ayam geprek 25rb");
    expect(isHttpsDashboardUrl("https://expense.example.com")).toBe(true);
    expect(isHttpsDashboardUrl("http://localhost:3000")).toBe(false);
  });
});
