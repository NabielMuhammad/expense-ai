import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/telegram/webhook/route";

describe("POST /api/telegram/webhook Route Handler", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.TELEGRAM_WEBHOOK_SECRET = "route-test-secret";
    process.env.ALLOWED_TELEGRAM_USER_IDS = "555111";
    process.env.TELEGRAM_BOT_TOKEN = "";
    delete process.env.DATABASE_URL;
    delete (globalThis as { expenseAiDefenseRuntime?: unknown })
      .expenseAiDefenseRuntime;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("returns 401 when secret token header is invalid or missing", async () => {
    const req = new Request("http://localhost:3000/api/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ update_id: 1 }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("returns 413 when payload exceeds 64KB cap", async () => {
    const req = new Request("http://localhost:3000/api/telegram/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": "route-test-secret",
      },
      body: "x".repeat(65 * 1024),
    });

    const res = await POST(req);
    expect(res.status).toBe(413);
  });

  it("accepts valid whitelisted /start webhook and returns 200 OK", async () => {
    const req = new Request("http://localhost:3000/api/telegram/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": "route-test-secret",
      },
      body: JSON.stringify({
        update_id: 9001,
        message: {
          message_id: 1,
          from: { id: 555111, username: "budi" },
          chat: { id: 555111, type: "private" },
          date: 1700000000,
          text: "/start",
        },
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean };
    expect(json.ok).toBe(true);
  });
});
