export interface InlineKeyboardButton {
  readonly text: string;
  readonly callback_data?: string;
  readonly url?: string;
  readonly web_app?: { readonly url: string };
}

export interface SendMessageOptions {
  readonly chatId: number;
  readonly text: string;
  readonly parseMode?: "HTML";
  readonly inlineKeyboard?: readonly (readonly InlineKeyboardButton[])[];
  readonly disableWebPagePreview?: boolean;
}

export interface EditMessageOptions {
  readonly chatId: number;
  readonly messageId: number;
  readonly text: string;
  readonly parseMode?: "HTML";
  readonly inlineKeyboard?: readonly (readonly InlineKeyboardButton[])[];
}

export interface BotCommandDefinition {
  readonly command: string;
  readonly description: string;
}

export interface DownloadedTelegramFile {
  readonly buffer: Buffer;
  readonly mimeType: string;
  readonly filePath: string;
}

export interface ITelegramClient {
  sendChatAction(chatId: number, action: "typing"): Promise<void>;
  sendMessage(options: SendMessageOptions): Promise<{ messageId: number } | null>;
  editMessageText(options: EditMessageOptions): Promise<void>;
  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void>;
  downloadFile(fileId: string): Promise<DownloadedTelegramFile>;
  setMyCommands(commands: readonly BotCommandDefinition[]): Promise<void>;
  setChatMenuButton(dashboardUrl: string): Promise<void>;
}
