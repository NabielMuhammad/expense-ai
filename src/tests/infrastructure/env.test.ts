import { describe, expect, it } from "vitest";
import {
  loadServerConfig,
  parseAllowedTelegramUserIds,
} from "@/infrastructure/config/env";

describe("Server Environment Configuration", () => {
  it("parses comma-separated Telegram User IDs safely and ignores invalid tokens", () => {
    expect(parseAllowedTelegramUserIds("12345, 67890, abc, -1, 12345")).toEqual([
      12345,
      67890,
    ]);
    expect(parseAllowedTelegramUserIds("")).toEqual([]);
  });

  it("allows empty TELEGRAM_BOT_TOKEN and GEMINI_API_KEY during Phase 1 setup", () => {
    const config = loadServerConfig({
      NODE_ENV: "test",
      TELEGRAM_BOT_TOKEN: "",
      GEMINI_API_KEY: "   ",
      ALLOWED_TELEGRAM_USER_IDS: "987654321",
    });

    expect(config.telegramBotToken).toBeNull();
    expect(config.geminiApiKey).toBeNull();
    expect(config.allowedTelegramUserIds).toEqual([987654321]);
    expect(config.geminiModel).toBe("gemini-3.5-flash");
  });
});
