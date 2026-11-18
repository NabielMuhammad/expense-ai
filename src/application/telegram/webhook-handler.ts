import type { TelegramPhotoSize } from "@/infrastructure/telegram/telegram-schemas";

export interface TelegramTextContext {
  readonly updateId: number;
  readonly messageId: number;
  readonly chatId: number;
  readonly telegramUserId: number;
  readonly telegramUsername: string | null;
  readonly text: string;
}

export interface TelegramPhotoContext {
  readonly updateId: number;
  readonly messageId: number;
  readonly chatId: number;
  readonly telegramUserId: number;
  readonly telegramUsername: string | null;
  readonly photo: TelegramPhotoSize;
  readonly caption: string | null;
}

export interface TelegramCallbackContext {
  readonly updateId: number;
  readonly callbackQueryId: string;
  readonly chatId: number | null;
  readonly messageId: number | null;
  readonly telegramUserId: number;
  readonly data: string;
}

export interface ITelegramUpdateHandler {
  handleText(context: TelegramTextContext): Promise<void>;
  handlePhoto(context: TelegramPhotoContext): Promise<void>;
  handleCallback(context: TelegramCallbackContext): Promise<void>;
}
