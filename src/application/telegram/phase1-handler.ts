import type { ITelegramClient } from "@/domain/ports/telegram-client";
import type {
  ITelegramUpdateHandler,
  TelegramCallbackContext,
  TelegramPhotoContext,
  TelegramTextContext,
} from "@/application/telegram/webhook-handler";

/**
 * Phase 1 baseline Telegram handler.
 * Handles /start, /help, and confirms webhook + 5-layer defense readiness
 * while Phase 2 (AI text flow) and Phase 3 (Receipt Vision) are wired next.
 */
export class Phase1TelegramUpdateHandler implements ITelegramUpdateHandler {
  private readonly telegramClient: ITelegramClient;
  private readonly dashboardUrl: string;

  constructor(options: {
    readonly telegramClient: ITelegramClient;
    readonly dashboardUrl: string;
  }) {
    this.telegramClient = options.telegramClient;
    this.dashboardUrl = options.dashboardUrl;
  }

  public async handleText(context: TelegramTextContext): Promise<void> {
    if (context.text.startsWith("/start")) {
      await this.telegramClient.sendMessage({
        chatId: context.chatId,
        text: [
          "Halo! Saya <b>Expense AI</b>. Kirimkan pengeluaranmu dalam bahasa sehari-hari atau foto struk, nanti saya catat otomatis.",
          "",
          "<b>Contoh:</b>",
          "• <code>ayam geprek 25rb</code>",
          "• <code>kopi senja 18.000</code>",
          "• <code>isi bensin pertamax 50rb</code>",
        ].join("\n"),
        inlineKeyboard: [
          [
            { text: "📖 Cara pakai", callback_data: "help:guide" },
            { text: "📊 Buka Dashboard", url: this.dashboardUrl },
          ],
        ],
      });
      return;
    }

    if (context.text.startsWith("/help")) {
      await this.telegramClient.sendMessage({
        chatId: context.chatId,
        text: [
          "📖 <b>Panduan Singkat Expense AI</b>",
          "• Catat teks: <code>makan siang 25rb</code>",
          "• Banyak item: <code>kopi 18rb, parkir 5rb</code>",
          "• Scan struk: kirim langsung sebagai <b>foto</b>",
          "• Cek ringkasan: /today /week /month /budget /summary",
        ].join("\n"),
      });
      return;
    }

    await this.telegramClient.sendMessage({
      chatId: context.chatId,
      text: "⏳ Pipeline keamanan aktif. Fitur pencatatan AI teks siap diaktifkan pada Phase 2.",
    });
  }

  public async handlePhoto(context: TelegramPhotoContext): Promise<void> {
    await this.telegramClient.sendMessage({
      chatId: context.chatId,
      text: "🧾 Foto struk diterima dan lolos validasi. Fitur pemindaian Gemini Vision siap diaktifkan pada Phase 3.",
    });
  }

  public async handleCallback(context: TelegramCallbackContext): Promise<void> {
    await this.telegramClient.answerCallbackQuery(context.callbackQueryId);

    if (context.data === "help:guide" && context.chatId !== null) {
      await this.telegramClient.sendMessage({
        chatId: context.chatId,
        text: [
          "📖 <b>Cara Pakai</b>",
          "Kirim pengeluaran seperti <code>ayam geprek 25rb</code> atau kirim foto struk langsung (bukan dokumen).",
        ].join("\n"),
      });
    }
  }
}
