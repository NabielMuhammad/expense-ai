/**
 * Layer 2 — Zero-DB User Whitelist
 * Validates Telegram user ID purely in RAM before touching DB or AI API.
 */
export class TelegramUserWhitelist {
  private readonly allowedIds: ReadonlySet<number>;

  constructor(allowedUserIds: readonly number[]) {
    this.allowedIds = new Set(allowedUserIds);
  }

  public isAllowed(telegramUserId: number | null | undefined): boolean {
    if (
      typeof telegramUserId !== "number" ||
      !Number.isSafeInteger(telegramUserId) ||
      telegramUserId <= 0
    ) {
      return false;
    }
    return this.allowedIds.has(telegramUserId);
  }

  public size(): number {
    return this.allowedIds.size;
  }
}
