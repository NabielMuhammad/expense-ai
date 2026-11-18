import type {
  BotCommandDefinition,
  DownloadedTelegramFile,
  EditMessageOptions,
  InlineKeyboardButton,
  ITelegramClient,
  SendMessageOptions,
} from "@/domain/ports/telegram-client";
import { inferImageMimeType } from "@/domain/receipt/receipt-types";

const TELEGRAM_API_BASE = "https://api.telegram.org";
const REQUEST_TIMEOUT_MS = 10_000;

interface TelegramApiResponse<T> {
  readonly ok: boolean;
  readonly result?: T;
  readonly description?: string;
}

export class TelegramHttpClient implements ITelegramClient {
  private readonly botToken: string | null;

  constructor(botToken: string | null) {
    this.botToken = botToken;
  }

  public async sendChatAction(
    chatId: number,
    action: "typing",
  ): Promise<void> {
    if (!this.botToken) {
      return;
    }

    await this.callMethod("sendChatAction", {
      chat_id: chatId,
      action,
    });
  }

  public async sendMessage(
    options: SendMessageOptions,
  ): Promise<{ messageId: number } | null> {
    if (!this.botToken) {
      return null;
    }

    const result = await this.callMethod<{ message_id: number }>("sendMessage", {
      chat_id: options.chatId,
      text: options.text,
      parse_mode: options.parseMode ?? "HTML",
      disable_web_page_preview: options.disableWebPagePreview ?? true,
      reply_markup: this.buildReplyMarkup(options.inlineKeyboard),
    });

    return result ? { messageId: result.message_id } : null;
  }

  public async editMessageText(options: EditMessageOptions): Promise<void> {
    if (!this.botToken) {
      return;
    }

    await this.callMethod("editMessageText", {
      chat_id: options.chatId,
      message_id: options.messageId,
      text: options.text,
      parse_mode: options.parseMode ?? "HTML",
      reply_markup: this.buildReplyMarkup(options.inlineKeyboard),
    });
  }

  public async answerCallbackQuery(
    callbackQueryId: string,
    text?: string,
  ): Promise<void> {
    if (!this.botToken) {
      return;
    }

    await this.callMethod("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      text,
    });
  }

  public async downloadFile(fileId: string): Promise<DownloadedTelegramFile> {
    if (!this.botToken) {
      throw new Error("TELEGRAM_BOT_TOKEN belum dikonfigurasi");
    }

    const fileMeta = await this.callMethod<{ file_path?: string }>("getFile", {
      file_id: fileId,
    });

    if (!fileMeta?.file_path) {
      throw new Error("Telegram getFile tidak mengembalikan file_path");
    }

    const fileUrl = `${TELEGRAM_API_BASE}/file/bot${this.botToken}/${fileMeta.file_path}`;
    const response = await fetch(fileUrl, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(`Gagal mengunduh file Telegram: HTTP ${response.status}`);
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    const headerContentType = response.headers.get("content-type");
    const inferredMime = inferImageMimeType({
      headerContentType,
      filePath: fileMeta.file_path,
      buffer,
    });

    return {
      buffer,
      mimeType: inferredMime ?? headerContentType ?? "image/jpeg",
      filePath: fileMeta.file_path,
    };
  }

  public async setMyCommands(
    commands: readonly BotCommandDefinition[],
  ): Promise<void> {
    if (!this.botToken) {
      return;
    }
    await this.callMethod("setMyCommands", { commands });
  }

  public async setChatMenuButton(dashboardUrl: string): Promise<void> {
    if (!this.botToken) {
      return;
    }
    await this.callMethod("setChatMenuButton", {
      menu_button: {
        type: "web_app",
        text: "Dashboard",
        web_app: { url: dashboardUrl },
      },
    });
  }

  private buildReplyMarkup(
    inlineKeyboard?: readonly (readonly InlineKeyboardButton[])[],
  ): { inline_keyboard: readonly (readonly InlineKeyboardButton[])[] } | undefined {
    if (!inlineKeyboard) {
      return undefined;
    }
    return { inline_keyboard: inlineKeyboard };
  }

  private async callMethod<T>(
    method: string,
    payload: Record<string, unknown>,
  ): Promise<T | null> {
    if (!this.botToken) {
      return null;
    }

    const url = `${TELEGRAM_API_BASE}/bot${this.botToken}/${method}`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const json = (await response.json()) as TelegramApiResponse<T>;
    if (!response.ok || !json.ok) {
      throw new Error(
        `Telegram API ${method} gagal (${response.status}): ${json.description ?? "Unknown error"}`,
      );
    }

    return json.result ?? null;
  }
}
