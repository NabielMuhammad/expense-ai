# Expense AI — Personal Finance Assistant

Asisten pencatatan dan analisis pengeluaran pribadi berbasis AI menggunakan **Telegram Bot** (*zero-friction entry*) dan **Next.js App Router PWA Dashboard** dengan **PostgreSQL + Prisma** sebagai *Single Source of Truth* yang 100% deterministik.

## Arsitektur & Clean Code Structure

```text
src/
├── app/              # Next.js App Router pages, PWA manifest, & API Route Handlers
├── domain/           # Entitas murni, kalkulator uang IDR (BigInt), waktu WIB, budget rules, & Ports
├── application/      # Use cases & 5-Layer Telegram webhook defense orchestrator
└── infrastructure/   # Prisma adapter, Gemini AI adapter, Telegram HTTP client, LRU/Rate Limiter, Private Storage
```

## Prasyarat

- Node.js `>=20.19` (atau Docker) & `pnpm`
- Database PostgreSQL (Supabase project `ZzZ` atau PostgreSQL lokal via Docker Compose)

## Setup Lokal

1. Salin template environment:
   ```bash
   cp .env.example .env
   ```
2. Isi `DATABASE_URL`, `AUTH_SESSION_SECRET`, dan (saat sudah tersedia) `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `ALLOWED_TELEGRAM_USER_IDS`, serta `GEMINI_API_KEY`.
3. Install dependencies, generate Prisma Client, dan jalankan verifikasi:
   ```bash
   pnpm install
   pnpm db:generate
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm build
   ```
4. Seed 11 kategori sistem (jika memakai database lokal baru):
   ```bash
   pnpm db:migrate:deploy
   pnpm db:seed
   ```

## Menjalankan dengan Docker

- **Menggunakan Supabase Postgres (atau DB eksternal di `.env`):**
  ```bash
  docker compose up -d --build
  ```
- **Menjalankan app + PostgreSQL lokal sekaligus:**
  ```bash
  docker compose --profile local-db up -d --build
  ```

## Mode Polling Lokal di Laptop (Tanpa Domain / Tunnel)

Jika ingin menjalankan bot sehari-hari di laptop/PC tanpa menyewa domain atau membuka tunnel `ngrok`:

```powershell
pnpm start
pnpm bot:polling
```

Script `bot:polling` otomatis melepas webhook lama (`drop_pending_updates=false`) dan meneruskan update ke server lokal `http://127.0.0.1:3000/api/telegram/webhook` (atau mengeksekusi langsung in-process jika server web belum dinyalakan).

## Mendaftarkan Webhook Telegram (Saat Token Siap)

Pastikan `APP_BASE_URL` menggunakan HTTPS publik dan `TELEGRAM_WEBHOOK_SECRET` cocok dengan `.env`:

```bash
curl -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://domain-anda.com/api/telegram/webhook",
    "secret_token": "'"${TELEGRAM_WEBHOOK_SECRET}"'",
    "allowed_updates": ["message", "callback_query"]
  }'
```

## Perintah Telegram Bot & Tanya-Jawab AI

- **Catat Transaksi Cepat:** `ayam geprek 25rb` atau multi-item `kopi 18rb, parkir 5rb, makan siang 32rb`
- **Scan Struk Otomatis:** Kirim foto struk langsung (bukan sebagai dokumen) -> preview -> `[✅ Simpan]` / `[✏️ Edit]` / `[❌ Batal]`
- **Tanya-Jawab Keuangan AI:** `Berapa pengeluaran saya bulan ini?` atau `Pengeluaran makan minggu ini berapa?`
- **Slash Commands:** `/start`, `/help`, `/today`, `/week`, `/month`, `/budget`, `/summary`, `/cancel`

## Jadwal Cron Otomatis (`CRON_SECRET`)

1. **Kedaluwarsa Struk `PENDING` (> 24 jam):** `POST /api/cron/expire-pending` (setiap 1 jam)
2. **Laporan Bulanan Otomatis:** `POST /api/cron/monthly-report` (setiap tanggal 1 pukul `01:00 UTC` / `08:00 WIB`, mendukung `?month=YYYY-MM` opsional)

```bash
curl -X POST "https://domain-anda.com/api/cron/monthly-report" \
  -H "Authorization: Bearer ${CRON_SECRET}"
```
