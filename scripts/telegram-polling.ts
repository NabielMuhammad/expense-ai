import "dotenv/config";
import dns from "node:dns";
import net from "node:net";
import { runTelegramPollingLoop } from "@/application/telegram/polling-runner";
import { loadServerConfig } from "@/infrastructure/config/env";
import { buildWebhookPipelineDeps } from "@/infrastructure/security/defense-runtime";
import { TelegramHttpClient } from "@/infrastructure/telegram/telegram-http-client";

// Force IPv4-first DNS resolution & disable Happy Eyeballs fallback stalls on Node 20 Windows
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

  // Register slash commands cleanly so the bot menu stays up to date
  const tgClient = new TelegramHttpClient(config.telegramBotToken);
  const commands = [
    { command: "start", description: "Mulai dan lihat cara pakai Expense AI" },
    { command: "help", description: "Panduan singkat perintah bot" },
    { command: "today", description: "Ringkasan pengeluaran hari ini" },
    { command: "week", description: "Ringkasan pengeluaran minggu ini" },
    { command: "month", description: "Ringkasan pengeluaran bulan ini" },
    { command: "budget", description: "Cek status anggaran bulan ini" },
    { command: "summary", description: "Ringkasan cepat + alert budget" },
    { command: "cancel", description: "Batalkan aksi edit yang sedang aktif" },
  ];

  let commandsStatus = `${commands.length} perintah terdaftar`;
  try {
    await tgClient.setMyCommands(commands);
  } catch (err) {
    commandsStatus = `gagal sync (${err instanceof Error ? err.message : String(err)})`;
  }

  let cachedInProcessDeps: ReturnType<typeof buildWebhookPipelineDeps> | null =
    null;

  const abortController = new AbortController();
  const stop = () => {
    abortController.abort();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  const allowedDisplay =
    config.allowedTelegramUserIds.length > 0
      ? `${config.allowedTelegramUserIds.length} user (${config.allowedTelegramUserIds.join(", ")})`
      : "TIDAK ADA (semua pesan akan diabaikan!)";

  console.info("==================================================");
  console.info("  Expense AI — Telegram Bot Polling Runner");
  console.info("==================================================");
  console.info("  Mode       : In-Process (Live TypeScript)");
  console.info(`  Model AI   : ${config.geminiModel}`);
  console.info(`  Whitelist  : ${allowedDisplay}`);
  console.info(`  Commands   : ${commandsStatus}`);
  console.info("==================================================");

  await runTelegramPollingLoop({
    botToken: config.telegramBotToken,
    webhookSecret: config.telegramWebhookSecret,
    preferInProcess: true,
    signal: abortController.signal,
    createInProcessDeps: () => {
      if (!cachedInProcessDeps) {
        cachedInProcessDeps = buildWebhookPipelineDeps(config);
      }
      return cachedInProcessDeps;
    },
  });
}

void main().catch((error: unknown) => {
  console.error(
    "[bot:polling] Fatal error:",
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
});
