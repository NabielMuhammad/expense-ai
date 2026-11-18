/**
 * Telegram message formatting utilities for Expense AI.
 * Follows desain.md: parse_mode HTML, monospace progress bars, specific emoji per category,
 * max 3 inline keyboard buttons per row, destructive actions on their own row.
 */

import { formatIdr } from "@/domain/money/idr";
import { parseReceiptRawItemsPayload } from "@/domain/receipt/receipt-types";
import { formatWibShortDate, getWibDateParts } from "@/domain/time/wib";
import type { InlineKeyboardButton } from "@/domain/ports/telegram-client";
import type {
  BudgetAlertInfo,
  BudgetWithSpending,
} from "@/infrastructure/db/budget-repository";
import type {
  PeriodSummary,
  TransactionWithCategory,
} from "@/infrastructure/db/transaction-repository";

export function isHttpsDashboardUrl(url: string): boolean {
  return /^https:\/\/[^\s]+$/i.test(url.trim());
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Losslessly encodes a standard 36-char UUID into a 22-char base64url token
 * so multi-ID Telegram callback_data never exceeds Telegram's 64-byte cap.
 */
export function toCompactUuid(uuid: string): string {
  if (!UUID_REGEX.test(uuid)) {
    return uuid;
  }
  const hex = uuid.replace(/-/g, "");
  return Buffer.from(hex, "hex").toString("base64url");
}

export function fromCompactUuid(token: string): string {
  if (UUID_REGEX.test(token)) {
    return token.toLowerCase();
  }
  if (/^[A-Za-z0-9_-]{22}$/.test(token)) {
    const hex = Buffer.from(token, "base64url").toString("hex");
    if (hex.length === 32) {
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  }
  return token;
}

export function renderProgressBar(percent: number): string {
  const filled = Math.min(10, Math.max(0, Math.round(percent / 10)));
  const empty = 10 - filled;
  return "█".repeat(filled) + "░".repeat(empty);
}

export function formatSingleConfirmation(
  tx: TransactionWithCategory,
  transactionDate: string, // YYYY-MM-DD
  todayIso: string = getWibDateParts().isoDate,
): string {
  const dateLabel =
    transactionDate === todayIso
      ? `Hari ini (${formatWibShortDate(transactionDate)})`
      : formatWibShortDate(transactionDate);

  return [
    `✅ <b>Tercatat!</b>`,
    `<b>${escapeHtml(tx.description)}</b> — ${formatIdr(tx.amount)}`,
    `${tx.category.icon} ${escapeHtml(tx.category.name)} · 📅 ${dateLabel}`,
  ].join("\n");
}

export function singleConfirmationKeyboard(
  transactionId: string,
): InlineKeyboardButton[][] {
  return [
    [
      { text: "✏️ Edit", callback_data: `edit:${transactionId}` },
      { text: "🗑️ Hapus", callback_data: `del:${transactionId}` },
    ],
  ];
}

export function formatMultiConfirmation(
  transactions: readonly TransactionWithCategory[],
  totalAmount: bigint,
): string {
  const lines = [
    `✅ <b>${transactions.length} Transaksi Tercatat! (Total: ${formatIdr(totalAmount)})</b>`,
  ];

  for (let i = 0; i < transactions.length; i++) {
    const tx = transactions[i]!;
    lines.push(
      `${i + 1}. <b>${escapeHtml(tx.description)}</b> — ${formatIdr(tx.amount)} <i>(${escapeHtml(tx.category.name)})</i>`,
    );
  }

  return lines.join("\n");
}

/**
 * Multi-expense keyboard: up to 3 edit buttons per row, destructive action on its own row.
 * Uses the first transaction ID as an anchor so callback_data stays <= 43 bytes (Telegram cap: 64 bytes).
 */
export function multiConfirmationKeyboard(
  transactions: readonly TransactionWithCategory[],
): InlineKeyboardButton[][] {
  const rows: InlineKeyboardButton[][] = [];
  let currentRow: InlineKeyboardButton[] = [];

  for (let i = 0; i < transactions.length; i++) {
    const tx = transactions[i]!;
    currentRow.push({
      text: `✏️ Edit #${i + 1}`,
      callback_data: `edit:${tx.id}`,
    });
    if (currentRow.length === 3) {
      rows.push(currentRow);
      currentRow = [];
    }
  }
  if (currentRow.length > 0) {
    rows.push(currentRow);
  }

  if (transactions.length > 0) {
    rows.push([
      {
        text: "🗑️ Batalkan Semua",
        callback_data: `delall:${transactions[0]!.id}`,
      },
    ]);
  }

  return rows;
}

export function formatBudgetAlerts(
  alerts: readonly BudgetAlertInfo[],
): string {
  if (alerts.length === 0) return "";

  const lines = alerts.map((a) => {
    const emoji = a.thresholdCrossed >= 100 ? "🔴" : "⚠️";
    return `${emoji} <b>Perhatian:</b> Budget ${escapeHtml(a.categoryName)} bulan ini telah terpakai ${a.percentage}% (${formatIdr(a.spent)} / ${formatIdr(a.budgetAmount)}).`;
  });

  return "\n\n" + lines.join("\n");
}

export function formatClarification(clarificationText: string): string {
  return `❓ ${escapeHtml(clarificationText)}`;
}

export function formatDeletedMessage(tx: TransactionWithCategory): string {
  return `🗑️ <b>Dihapus:</b> ${escapeHtml(tx.description)} — ${formatIdr(tx.amount)}`;
}

export function formatDeletedAllMessage(count: number): string {
  return `🗑️ <b>Dihapus:</b> ${count} transaksi dari pesan ini.`;
}

export function undoKeyboard(transactionId: string): InlineKeyboardButton[][] {
  return [[{ text: "↩️ Urungkan", callback_data: `undo:${transactionId}` }]];
}

export function undoAllKeyboard(
  anchorTransactionId: string,
): InlineKeyboardButton[][] {
  return [
    [{ text: "↩️ Urungkan", callback_data: `undoall:${anchorTransactionId}` }],
  ];
}

export function editMenuKeyboard(
  transactionId: string,
): InlineKeyboardButton[][] {
  return [
    [
      { text: "💰 Nominal", callback_data: `ea:${transactionId}` },
      { text: "📂 Kategori", callback_data: `ec:${transactionId}` },
    ],
    [
      { text: "📅 Tanggal", callback_data: `ed:${transactionId}` },
      { text: "⬅️ Kembali", callback_data: `eb:${transactionId}` },
    ],
  ];
}

export function formatEditMenu(tx: TransactionWithCategory): string {
  return [
    `✏️ <b>Edit: ${escapeHtml(tx.description)}</b>`,
    `💰 Nominal: ${formatIdr(tx.amount)}`,
    `${tx.category.icon} Kategori: ${escapeHtml(tx.category.name)}`,
    `📅 Tanggal: ${formatWibShortDate(tx.transactionDate.toISOString().slice(0, 10))}`,
    "",
    "Pilih yang ingin diubah:",
  ].join("\n");
}

export function categoryPickerKeyboard(
  categories: readonly { id: string; icon: string; name: string }[],
  transactionId: string,
): InlineKeyboardButton[][] {
  const rows: InlineKeyboardButton[][] = [];
  const compactTxId = toCompactUuid(transactionId);

  for (let i = 0; i < categories.length; i += 2) {
    const row: InlineKeyboardButton[] = [];
    const cat1 = categories[i]!;
    row.push({
      text: `${cat1.icon} ${cat1.name}`,
      callback_data: `sc:${compactTxId}:${toCompactUuid(cat1.id)}`,
    });
    const cat2 = categories[i + 1];
    if (cat2) {
      row.push({
        text: `${cat2.icon} ${cat2.name}`,
        callback_data: `sc:${compactTxId}:${toCompactUuid(cat2.id)}`,
      });
    }
    rows.push(row);
  }
  rows.push([{ text: "⬅️ Kembali", callback_data: `edit:${transactionId}` }]);
  return rows;
}

export function datePickerKeyboard(
  transactionId: string,
): InlineKeyboardButton[][] {
  return [
    [
      { text: "Hari ini", callback_data: `sd:${transactionId}:0` },
      { text: "Kemarin", callback_data: `sd:${transactionId}:1` },
    ],
    [
      { text: "2 hari lalu", callback_data: `sd:${transactionId}:2` },
      { text: "✍️ Ketik tanggal", callback_data: `sd:${transactionId}:custom` },
    ],
    [{ text: "⬅️ Kembali", callback_data: `edit:${transactionId}` }],
  ];
}

export function formatPeriodSummary(
  periodLabel: string,
  summary: PeriodSummary,
): string {
  const lines = [
    `📊 <b>Ringkasan ${escapeHtml(periodLabel)}</b>`,
    `💰 Total: <b>${formatIdr(summary.totalSpent)}</b>`,
    `📝 Jumlah transaksi: ${summary.transactionCount}`,
  ];

  if (summary.topCategories.length > 0) {
    lines.push("");
    lines.push("📋 <b>Kategori terbesar:</b>");
    for (const cat of summary.topCategories.slice(0, 3)) {
      lines.push(
        `  ${cat.categoryIcon} ${escapeHtml(cat.categoryName)}: ${formatIdr(cat.totalSpent)} (${cat.transactionCount} transaksi)`,
      );
    }
  }

  if (summary.transactionCount === 0) {
    lines.push("");
    lines.push("Belum ada transaksi tercatat untuk periode ini.");
  }

  return lines.join("\n");
}

export function formatBudgetOverview(
  budgets: readonly BudgetWithSpending[],
  monthLabel: string,
): string {
  if (budgets.length === 0) {
    return [
      `📊 <b>Anggaran ${escapeHtml(monthLabel)}</b>`,
      "",
      "Belum ada anggaran yang diatur. Buka dashboard untuk mengatur budget.",
    ].join("\n");
  }

  const lines = [`📊 <b>Anggaran ${escapeHtml(monthLabel)}</b>`, ""];

  for (const b of budgets) {
    const icon = b.categoryIcon ?? "💰";
    const name = b.categoryName ?? "Total Bulanan";
    const pct = b.status.percentage;
    const bar = renderProgressBar(pct);

    lines.push(`${icon} <b>${escapeHtml(name)}</b>`);
    lines.push(
      `<code>${bar} ${pct}%</code> ${b.status.emoji} ${b.status.label}`,
    );
    lines.push(`${formatIdr(b.spent)} / ${formatIdr(b.budget.amount)}`);

    if (b.status.level === "EXCEEDED") {
      lines.push(`Melebihi ${formatIdr(b.status.overage)}`);
    } else {
      lines.push(`Sisa ${formatIdr(b.status.remaining)}`);
    }
    lines.push("");
  }

  return lines.join("\n").trim();
}

export function formatSummary(
  monthLabel: string,
  monthlySummary: PeriodSummary,
  todaySummary: PeriodSummary,
  budgets: readonly BudgetWithSpending[],
): string {
  const lines = [
    `📊 <b>Ringkasan Cepat — ${escapeHtml(monthLabel)}</b>`,
    "",
    `💰 Bulan ini: <b>${formatIdr(monthlySummary.totalSpent)}</b> (${monthlySummary.transactionCount} transaksi)`,
    `📅 Hari ini: <b>${formatIdr(todaySummary.totalSpent)}</b> (${todaySummary.transactionCount} transaksi)`,
  ];

  if (monthlySummary.topCategories.length > 0) {
    lines.push("");
    const top = monthlySummary.topCategories[0]!;
    lines.push(
      `🏆 Terbesar: ${top.categoryIcon} ${escapeHtml(top.categoryName)} ${formatIdr(top.totalSpent)}`,
    );
  }

  const budgetsInDanger = budgets.filter(
    (b) => b.status.level === "WARNING" || b.status.level === "EXCEEDED",
  );
  if (budgetsInDanger.length > 0) {
    lines.push("");
    for (const b of budgetsInDanger) {
      const icon = b.categoryIcon ?? "💰";
      const name = b.categoryName ?? "Total";
      lines.push(
        `${b.status.emoji} ${icon} ${escapeHtml(name)}: ${b.status.percentage}% — ${b.status.label}`,
      );
    }
  }

  return lines.join("\n");
}

export function formatAiTimeout(): string {
  return [
    "⏳ <b>AI sedang sibuk</b>",
    "Permintaan memakan waktu lebih dari 15 detik. Coba lagi dalam beberapa saat.",
  ].join("\n");
}

export function formatAiError(): string {
  return [
    "❌ <b>Terjadi kesalahan</b>",
    "Gagal memproses pesan. Coba kirim ulang atau ketik manual seperti <code>ayam geprek 25rb</code>.",
  ].join("\n");
}

export function formatReceiptScanningPlaceholder(): string {
  return "⏳ <b>Sedang membaca struk...</b>";
}

export function formatReceiptPreview(
  tx: TransactionWithCategory,
  todayIso: string = getWibDateParts().isoDate,
): string {
  const title = tx.merchant
    ? `🧾 <b>Konfirmasi Struk: ${escapeHtml(tx.merchant)}</b>`
    : `🧾 <b>Konfirmasi Struk</b>`;

  const dateIso = tx.transactionDate.toISOString().slice(0, 10);
  const rawPayload = parseReceiptRawItemsPayload(tx.rawItems);
  const baseDate =
    dateIso === todayIso
      ? `Hari ini (${formatWibShortDate(dateIso)})`
      : formatWibShortDate(dateIso);
  const dateLabel = rawPayload?.date_inferred
    ? `${baseDate} <i>(otomatis)</i>`
    : baseDate;

  const lines = [
    title,
    `💰 <b>Total Bayar:</b> ${formatIdr(tx.amount)}`,
    `${tx.category.icon} ${escapeHtml(tx.category.name)} · 📅 ${dateLabel}`,
  ];

  if (rawPayload && rawPayload.items.length > 0) {
    lines.push("🛒 <b>Rincian:</b>");
    const visibleItems = rawPayload.items.slice(0, 8);
    for (const item of visibleItems) {
      lines.push(
        `• ${escapeHtml(item.name)} (${item.qty}×) — ${formatIdr(item.subtotal)}`,
      );
    }
    if (rawPayload.items.length > visibleItems.length) {
      lines.push(
        `<i>…dan ${rawPayload.items.length - visibleItems.length} item lainnya</i>`,
      );
    }
  }

  if (rawPayload?.tax_amount && rawPayload.tax_amount > 0) {
    lines.push(`🧾 Pajak: ${formatIdr(rawPayload.tax_amount)}`);
  }
  if (rawPayload?.discount_amount && rawPayload.discount_amount > 0) {
    lines.push(`🏷️ Diskon: -${formatIdr(rawPayload.discount_amount)}`);
  }

  return lines.join("\n");
}

export function receiptPreviewKeyboard(
  transactionId: string,
): InlineKeyboardButton[][] {
  return [
    [
      { text: "✅ Simpan", callback_data: `rcok:${transactionId}` },
      { text: "✏️ Edit", callback_data: `edit:${transactionId}` },
      { text: "❌ Batal", callback_data: `rcno:${transactionId}` },
    ],
  ];
}

export function formatReceiptConfirmed(
  tx: TransactionWithCategory,
  todayIso: string = getWibDateParts().isoDate,
): string {
  const dateIso = tx.transactionDate.toISOString().slice(0, 10);
  const dateLabel =
    dateIso === todayIso
      ? `Hari ini (${formatWibShortDate(dateIso)})`
      : formatWibShortDate(dateIso);
  const label = tx.merchant ?? tx.description;

  return [
    `✅ <b>Struk tersimpan!</b>`,
    `<b>${escapeHtml(label)}</b> — ${formatIdr(tx.amount)}`,
    `${tx.category.icon} ${escapeHtml(tx.category.name)} · 📅 ${dateLabel}`,
  ].join("\n");
}

export function formatReceiptCancelled(tx: TransactionWithCategory): string {
  const label = tx.merchant ?? tx.description;
  return `❌ <b>Struk dibatalkan:</b> ${escapeHtml(label)} (${formatIdr(tx.amount)})`;
}

export function formatReceiptUnreadable(reason?: string | null): string {
  const detail = reason?.trim()
    ? `\n<i>Alasan: ${escapeHtml(reason.trim())}</i>`
    : "";
  return [
    `⚠️ <b>Struk tidak terbaca dengan jelas</b>${detail}`,
    "",
    "Tips: pastikan foto cukup terang, tidak buram, dan total bayar terlihat utuh.",
    "Atau catat manual seperti <code>Indomaret 48500</code>.",
  ].join("\n");
}

export function formatReceiptOversizedOrInvalid(): string {
  return [
    "⚠️ <b>Foto struk tidak dapat diproses</b>",
    "Ukuran foto melebihi 2 MB atau format gambar tidak didukung. Kirim foto JPEG/PNG/WebP yang ringkas, atau ketik manual seperti <code>Indomaret 48500</code>.",
  ].join("\n");
}

/**
 * Renders the appropriate bubble text and keyboard based on current transaction status
 * so Edit/Back actions preserve PENDING preview vs CONFIRMED confirmation cleanly.
 */
export function buildTransactionStatusView(
  tx: TransactionWithCategory,
  todayIso: string = getWibDateParts().isoDate,
): { text: string; inlineKeyboard: InlineKeyboardButton[][] } {
  if (tx.status === "PENDING" && tx.source === "TELEGRAM_RECEIPT") {
    return {
      text: formatReceiptPreview(tx, todayIso),
      inlineKeyboard: receiptPreviewKeyboard(tx.id),
    };
  }

  return {
    text: formatSingleConfirmation(
      tx,
      tx.transactionDate.toISOString().slice(0, 10),
      todayIso,
    ),
    inlineKeyboard: singleConfirmationKeyboard(tx.id),
  };
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export interface MonthlyReportCategoryStat {
  readonly categoryName: string;
  readonly categoryIcon: string;
  readonly totalSpent: bigint;
  readonly transactionCount: number;
  readonly sharePct: number;
}

export interface MonthlyReportMessageInput {
  readonly monthLabel: string;
  readonly totalSpent: bigint;
  readonly transactionCount: number;
  readonly previousMonthTotal: bigint;
  readonly momChangePct: number | null;
  readonly topCategories: readonly MonthlyReportCategoryStat[];
  readonly highestDay: { readonly isoDate: string; readonly amount: bigint } | null;
  readonly budgets: readonly BudgetWithSpending[];
  readonly aiInsight?: string | null;
}

export function formatMonthlyReportMessage(
  input: MonthlyReportMessageInput,
): string {
  const lines: string[] = [
    `📊 <b>Laporan Bulanan — ${escapeHtml(input.monthLabel)}</b>`,
    "",
    `💰 Total Pengeluaran: <b>${formatIdr(input.totalSpent)}</b>`,
    `📝 Jumlah Transaksi: <b>${input.transactionCount}</b>`,
  ];

  if (input.momChangePct !== null) {
    const sign = input.momChangePct > 0 ? "+" : "";
    const trendEmoji =
      input.momChangePct < 0 ? "📉" : input.momChangePct > 0 ? "📈" : "➖";
    lines.push(
      `${trendEmoji} vs Bulan Sebelumnya (${formatIdr(input.previousMonthTotal)}): <b>${sign}${input.momChangePct.toFixed(1)}%</b>`,
    );
  }

  if (input.topCategories.length > 0) {
    lines.push("");
    lines.push("🏆 <b>Top Kategori:</b>");
    for (const cat of input.topCategories.slice(0, 3)) {
      lines.push(
        `  ${cat.categoryIcon} ${escapeHtml(cat.categoryName)}: <b>${formatIdr(cat.totalSpent)}</b> (${cat.sharePct}% · ${cat.transactionCount}×)`,
      );
    }
  } else {
    lines.push("");
    lines.push("Belum ada pengeluaran tercatat pada bulan ini.");
  }

  if (input.highestDay) {
    lines.push("");
    lines.push(
      `📅 Hari Terboros: <b>${formatWibShortDate(input.highestDay.isoDate)}</b> (${formatIdr(input.highestDay.amount)})`,
    );
  }

  if (input.budgets.length > 0) {
    lines.push("");
    lines.push("🎯 <b>Status Anggaran:</b>");
    for (const b of input.budgets) {
      const icon = b.categoryIcon ?? "💰";
      const name = b.categoryName ?? "Total Bulanan";
      lines.push(
        `  ${b.status.emoji} ${icon} ${escapeHtml(name)}: ${b.status.percentage}% (${formatIdr(b.spent)} / ${formatIdr(b.budget.amount)})`,
      );
    }
  }

  const trimmedInsight = input.aiInsight?.trim();
  if (trimmedInsight) {
    lines.push("");
    lines.push("💡 <b>Insight Hemat:</b>");
    lines.push(escapeHtml(trimmedInsight));
  }

  return lines.join("\n");
}
