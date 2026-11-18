import "dotenv/config";
import dns from "node:dns";
import net from "node:net";
import { loadServerConfig } from "@/infrastructure/config/env";
import { TelegramHttpClient } from "@/infrastructure/telegram/telegram-http-client";

dns.setDefaultResultOrder("ipv4first");
net.setDefaultAutoSelectFamily(false);

async function main(): Promise<void> {
  const config = loadServerConfig();

  if (!config.telegramBotToken) {
    throw new Error("TELEGRAM_BOT_TOKEN belum diisi di .env.");
  }
  if (!config.telegramWebhookSecret) {
    throw new Error("TELEGRAM_WEBHOOK_SECRET belum diisi di .env.");
  }

  const cliUrl = process.argv[2]?.trim();
  const baseUrl = (cliUrl || config.appBaseUrl).replace(/\/+$/, "");

  if (!baseUrl.startsWith("https://")) {
    throw new Error(
      `URL webhook wajib HTTPS (contoh: pnpm bot:webhook https://expense-ai.vercel.app). Diterima: "${baseUrl}"`,
    );
  }

  const webhookUrl = `${baseUrl}/api/telegram/webhook`;
  const apiBase = `https://api.telegram.org/bot${config.telegramBotToken}`;

  console.info(`[bot:webhook] Mendaftarkan webhook ke: ${webhookUrl}`);

  const res = await fetch(`${apiBase}/setWebhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Connection: "close" },
    body: JSON.stringify({
      url: webhookUrl,
      secret_token: config.telegramWebhookSecret,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: false,
    }),
  });

  const payload = (await res.json()) as {
    ok: boolean;
    description?: string;
  };

  if (!res.ok || !payload.ok) {
    throw new Error(
      `Gagal mendaftarkan webhook: ${payload.description ?? `HTTP ${res.status}`}`,
    );
  }

  const tgClient = new TelegramHttpClient(config.telegramBotToken);
  await tgClient.setMyCommands([
    { command: "start", description: "Mulai dan lihat cara pakai Expense AI" },
    { command: "help", description: "Panduan singkat perintah bot" },
    { command: "today", description: "Ringkasan pengeluaran hari ini" },
    { command: "week", description: "Ringkasan pengeluaran minggu ini" },
    { command: "month", description: "Ringkasan pengeluaran bulan ini" },
    { command: "budget", description: "Cek status anggaran bulan ini" },
    { command: "summary", description: "Ringkasan cepat + alert budget" },
    { command: "cancel", description: "Batalkan aksi edit yang sedang aktif" },
  ]);

  console.info("[bot:webhook] ✓ Webhook Telegram & 8 perintah aktif 24/7!");
  console.info(
    "[bot:webhook] Catatan: Hentikan 'pnpm bot:polling' di laptop agar tidak bentrok.",
  );
}

void main().catch((error: unknown) => {
  console.error(
    "[bot:webhook] ✗ Error:",
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
});
