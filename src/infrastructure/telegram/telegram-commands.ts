import type { BotCommandDefinition } from "@/domain/ports/telegram-client";

/**
 * Canonical BotFather command menu (PRD FR-01 & desain.md).
 */
export const TELEGRAM_BOT_COMMANDS: readonly BotCommandDefinition[] = [
  { command: "start", description: "Mulai & lihat contoh pencatatan" },
  { command: "help", description: "Panduan cara pakai bot" },
  { command: "today", description: "Ringkasan pengeluaran hari ini" },
  { command: "week", description: "Ringkasan pengeluaran minggu ini" },
  { command: "month", description: "Ringkasan pengeluaran bulan ini" },
  { command: "budget", description: "Cek progres anggaran" },
  { command: "summary", description: "Ringkasan cepat & status budget" },
  { command: "cancel", description: "Batalkan edit atau struk pending" },
] as const;
