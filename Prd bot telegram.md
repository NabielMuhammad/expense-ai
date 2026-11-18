# PRODUCT REQUIREMENTS DOCUMENT (PRD)
## Expense AI — Personal Finance Assistant

| Metadata Dokumen | Detail |
| :--- | :--- |
| **Versi** | 2.0 (Final Production Blueprint — MVP & SaaS-Ready) |
| **Status** | Approved untuk Pengembangan MVP |
| **Platform** | Telegram Bot + Progressive Web App (PWA) |
| **Target Pengguna V1** | Satu pengguna (Personal Use, Multi-tenant Ready di Database) |
| **Bahasa Utama** | Bahasa Indonesia |
| **Mata Uang Utama** | Rupiah (IDR) |
| **Zona Waktu Default** | Asia/Jakarta (WIB) |

---

## 1. Product Overview
**Expense AI** adalah aplikasi pencatatan dan analisis pengeluaran pribadi berbasis AI. Pengguna dapat mencatat transaksi menggunakan bahasa sehari-hari melalui Telegram atau dashboard web, mengirim foto struk untuk diekstrak oleh AI, serta memantau laporan keuangan melalui dashboard PWA.

Sistem menggunakan **Gemini API** (Structured Outputs & Vision) untuk memahami pesan, mengekstrak data dari foto struk, mengategorikan transaksi, dan menghasilkan *insight* berdasarkan data pengeluaran yang tersimpan.

Aplikasi menggunakan **PostgreSQL** sebagai sumber kebenaran utama (*Single Source of Truth*). **Semua perhitungan nominal, agregasi transaksi, dan statistik dilakukan sepenuhnya oleh backend/database, bukan diserahkan kepada AI.**

### Product Vision
Membuat pencatatan pengeluaran semudah dan secepat mengirim pesan chat, serta membantu pengguna memahami ke mana uangnya pergi secara akurat.

### Prinsip Produk
1. **Zero-Friction Input:** Transaksi jelas dicatat dalam hitungan detik tanpa langkah konfirmasi yang bertele-tele.
2. **AI-Assisted, Deterministic Core:** AI bertugas mengubah input tidak terstruktur menjadi JSON terstruktur; perhitungan matematis tetap 100% deterministik di database.
3. **Data-Driven Insight:** Angka dan laporan berasal murni dari query transaksi nyata yang tervalidasi.
4. **Defense-in-Depth & Privacy-First:** Dilindungi dari serangan spam/bombing API, dan data keuangan hanya dapat diakses oleh pemiliknya.
5. **Personal-First, SaaS-Ready:** Fokus menyelesaikan masalah satu pengguna dengan skema data yang siap dibuka untuk multi-user di masa depan.

---

## 2. Problem Statement
1. **Tingginya Friksi Pencatatan Manual:** Pengguna meninggalkan aplikasi keuangan karena lelah harus membuka aplikasi, memilih kategori, mengetik nominal, menulis deskripsi, dan mengatur tanggal satu per satu setiap kali selesai berbelanja.
2. **Ketiadaan Insight yang Dapat Ditindaklanjuti:** Banyak pengguna memiliki catatan pengeluaran, namun kesulitan memahami pola kebocoran anggaran mereka tanpa harus membuat rumus spreadsheet sendiri.
3. **Kerentanan Bot AI terhadap Spam & Halusinasi Angka:** Integrasi chatbot AI yang buruk sering mengarang total pengeluaran (*hallucination*) dan rentan terhadap serangan *request bombing* yang menguras kuota API.

**Solusi Expense AI:** Menggabungkan kecepatan antarmuka chat Telegram (*Hybrid Optimistic Save*), akurasi ekstraksi struk berbasis AI Vision, keamanan berlapis (*5-Layer Defense Pipeline*), serta ketepatan analitik PostgreSQL dalam satu dashboard PWA yang responsif.

---

## 3. Goals dan Non-Goals

### Goals V1
- Mencatat pengeluaran melalui teks bahasa Indonesia sehari-hari di Telegram dalam waktu < 5 detik.
- Mendukung pencatatan satu maupun beberapa transaksi sekaligus dalam satu pesan.
- Mengekstrak data transaksi dan rincian item (`JSONB`) dari foto struk belanja.
- Menerapkan mekanisme **Hybrid Confirmation** (*Optimistic Save* untuk teks jelas, *Pending Confirmation* untuk struk/input ambigu).
- Menyediakan PWA Dashboard untuk visualisasi grafik, pengelolaan transaksi (CRUD), dan pengaturan *budget*.
- Menjawab pertanyaan keuangan bahasa natural di Telegram berdasarkan hasil agregasi query PostgreSQL.
- Menghasilkan laporan bulanan otomatis di awal bulan melalui dashboard dan Telegram.
- Melindungi endpoint dari serangan spam/flooding (500+ request) dengan *in-memory rate limiting* dan verifikasi *webhook secret*.

### Non-Goals V1 (Ditunda ke Fase Berikutnya)
- Publikasi ke Apple App Store atau Google Play Store (menggunakan PWA).
- Registrasi publik, manajemen *multi-user* aktif, dan *payment gateway/subscription*.
- Sinkronisasi mutasi otomatis dari rekening bank atau e-wallet.
- Fitur transfer uang, pembayaran tagihan, atau rekomendasi instrumen investasi.
- Integrasi bot WhatsApp (fokus di Telegram untuk V1).
- Fitur upload dan tanya-jawab dokumen PDF finansial (RAG dokumen).

---

## 4. Target Penggunaan dan Platform

### 4.1 Telegram Bot — Quick Entry & AI Assistant
Digunakan untuk interaksi cepat saat pengguna sedang beraktivitas:
- Mencatat satu atau banyak pengeluaran lewat chat teks.
- Mengirim foto struk belanja/makan.
- Mengecek ringkasan pengeluaran hari ini (`/today`), minggu ini (`/week`), dan bulan ini (`/month`).
- Mengecek sisa anggaran (`/budget`).
- Bertanya langsung ke AI mengenai riwayat pengeluaran.
- Mengoreksi atau membatalkan transaksi yang baru saja tercatat lewat *Inline Keyboard*.

### 4.2 PWA Dashboard — Deep Finance Management
Web aplikasi responsif yang dapat di-*install* ke *Home Screen* smartphone maupun diakses lewat browser desktop:
- Melihat ringkasan eksekutif kondisi keuangan bulanan dan harian.
- Mencari, memfilter, mengedit, dan menghapus riwayat transaksi.
- Melihat rincian item dari foto struk yang pernah diunggah.
- Memantau grafik tren pengeluaran dan distribusi kategori.
- Mengatur anggaran (*budget*) bulanan maupun per kategori beserta ambang batas peringatannya.

---

## 5. User Journey Utama (dengan Hybrid Optimistic Flow)

### Journey A — Mencatat Pengeluaran Teks Jelas (Optimistic Save)
1. Pengguna mengirim pesan: `"Tadi makan ayam geprek 25 ribu"`
2. Backend lolos verifikasi keamanan 5 lapis dan mengirim teks ke Gemini API.
3. Gemini mengembalikan JSON terstruktur dengan `confidence: HIGH` dan `is_ambiguous: false`.
4. Backend memvalidasi skema via Zod dan **langsung menyimpan transaksi ke PostgreSQL** dengan status `CONFIRMED`.
5. Bot membalas dalam 1 langkah:
   > ✅ **Tercatat!**
   > **Ayam geprek** — Rp25.000
   > 📂 Makanan & Minuman • 📅 Hari ini (29 Okt 2026)
   > `[ ✏️ Edit ]` `[ 🗑️ Batal / Hapus ]`

### Journey B — Mencatat Beberapa Transaksi Sekaligus (Multi-Expense)
1. Pengguna mengirim: `"Kopi 18 ribu, parkir 5 ribu, terus beli roti 12 ribu"`
2. AI mengenali 3 entitas transaksi berbeda yang semuanya jelas.
3. Backend menyimpan ketiganya dalam satu *database transaction* (`CONFIRMED`) dan menampilkan rinciannya:
   > ✅ **3 Transaksi Tercatat! (Total: Rp35.000)**
   > 1. **Kopi** — Rp18.000 *(Makanan & Minuman)*
   > 2. **Parkir** — Rp5.000 *(Transportasi)*
   > 3. **Roti** — Rp12.000 *(Makanan & Minuman)*
   > `[ ✏️ Edit Item ]` `[ 🗑️ Batalkan Semua ]`

### Journey C — Input Teks Ambigu atau Memindai Foto Struk (Pending Confirmation)
1. Pengguna mengirim foto struk minimarket atau teks tidak lengkap (misal: `"Beli bensin tadi siang"` tanpa nominal).
2. Jika teks tanpa nominal: Bot langsung meminta klarifikasi nominal tanpa menyimpan ke database.
3. Jika foto struk:
   - Backend memvalidasi ukuran file dan mengirim gambar ke Gemini Vision.
   - AI mengekstrak nama merchant, tanggal, total bayar, pajak/diskon, dan daftar item (`raw_items`).
   - Backend menyimpan data ke PostgreSQL dengan status **`PENDING`** (belum masuk perhitungan statistik/dashboard).
   - Bot menampilkan *preview* ekstraksi struk:
     > 🧾 **Konfirmasi Struk: Indomaret**
     > 💰 **Total Bayar:** Rp48.500
     > 📂 **Kategori:** Belanja (Shopping)
     > 📅 **Tanggal:** 29 Okt 2026
     > 🛒 **Rincian:** Kopi Kenangan (Rp9.500), Deterjen (Rp24.000), Roti (Rp15.000)
     > `[ ✅ Simpan ]` `[ ✏️ Edit ]` `[ ❌ Batal ]`
4. Saat pengguna menekan `[ ✅ Simpan ]`, status transaksi berubah menjadi `CONFIRMED`.

### Journey D — Bertanya kepada AI (Data-Driven Q&A)
1. Pengguna mengirim: `"Bulan ini uang saya paling banyak habis untuk apa?"`
2. AI mengklasifikasikan *intent* pesan sebagai `FINANCIAL_QUESTION` dan mengekstrak parameter waktu (`periode: current_month`).
3. Backend mengeksekusi query agregasi SQL (`SUM`, `GROUP BY category`, `COUNT`) pada transaksi berstatus `CONFIRMED`.
4. Hasil angka eksak dari database dikirim ke Gemini API untuk dirangkai menjadi narasi bahasa Indonesia yang natural dan bersahabat.

---

## 6. Functional Requirements

### FR-01 — Telegram Bot & Interactive Handler
**Prioritas:** Must Have
- Menerima pesan teks, foto terkompresi (`photo`), command, dan interaksi tombol (`callback_query`).
- Menjalankan autentikasi Telegram User ID di memori sebelum memproses logika apa pun.
- Menyediakan *Inline Keyboard* untuk aksi cepat: Simpan, Edit (Nominal/Kategori/Tanggal), dan Hapus/Batal.
- **Daftar Command Minimum:**

| Command | Fungsi |
| :--- | :--- |
| `/start` | Inisialisasi bot dan verifikasi status akses pengguna |
| `/help` | Menampilkan panduan singkat cara mencatat teks, struk, dan tanya AI |
| `/today` | Menampilkan total dan rincian pengeluaran hari ini |
| `/week` | Menampilkan ringkasan pengeluaran minggu berjalan |
| `/month` | Menampilkan total pengeluaran bulan berjalan, kategori terbesar, & jumlah transaksi |
| `/budget` | Menampilkan progres pemakaian anggaran bulanan dan per kategori |
| `/summary` | Menampilkan ringkasan eksekutif cepat beserta status kesehatan budget |
| `/cancel` | Membatalkan sesi edit atau konfirmasi transaksi `PENDING` yang sedang aktif |

### FR-02 — AI Text Parsing & Intent Classification
**Prioritas:** Must Have
- Setiap pesan teks yang bukan *command* diproses melalui satu panggilan terstruktur (*Single-Pass Structured Output*) yang menentukan jenis *intent*:
  1. `RECORD_EXPENSE` (Mencatat satu atau beberapa pengeluaran)
  2. `ASK_QUESTION` (Bertanya tentang statistik/keuangan)
  3. `UNKNOWN_OR_INCOMPLETE` (Pesan tidak relevan atau nominal/item tidak lengkap)
- Skema output JSON yang wajib divalidasi oleh **Zod** di backend:
```json
{
  "intent": "RECORD_EXPENSE",
  "is_ambiguous": false,
  "clarification_needed": null,
  "transactions": [
    {
      "amount": 25000,
      "currency": "IDR",
      "description": "Ayam geprek",
      "category_slug": "food-beverage",
      "transaction_date": "2026-10-29",
      "merchant": null,
      "confidence": 0.95
    }
  ]
}
```
- Backend wajib menerjemahkan kata keterangan waktu relatif (*"tadi"*, *"kemarin"*, *"dua hari lalu"*) dengan menyuntikkan informasi tanggal dan hari aktual (`Asia/Jakarta`) ke dalam *System Prompt* AI setiap kali request dikirim.

### FR-03 — Category Management
**Prioritas:** Must Have
- **Kategori Sistem Awal:**
  1. `Food & Beverage` (Makanan & Minuman)
  2. `Transportation` (Transportasi & BBM)
  3. `Shopping` (Belanja Kebutuhan/Barang)
  4. `Bills & Utilities` (Tagihan, Listrik, Internet, Pulsa)
  5. `Housing` (Tempat Tinggal, Kos, Perbaikan)
  6. `Health` (Kesehatan & Obat)
  7. `Education` (Pendidikan, Buku, Kursus)
  8. `Entertainment` (Hiburan, Game, Langganan Streaming)
  9. `Family & Social` (Keluarga, Sedekah, Hadiah)
  10. `Personal Care` (Perawatan Diri, Barbershop, Laundry)
  11. `Other` (Lainnya)
- Pengguna dapat mengubah kategori transaksi kapan saja lewat tombol Telegram maupun PWA Dashboard.

### FR-04 — Receipt Scanner (Gemini Vision)
**Prioritas:** Must Have
- Menerima foto struk dari Telegram, memvalidasi ukuran, dan mengekstrak:
  - `merchant` (Nama toko/restoran)
  - `transaction_date` (Tanggal pada struk; jika tidak terbaca, gunakan tanggal hari ini dengan penanda)
  - `amount` (Total pembayaran akhir setelah pajak/diskon, **bukan** uang tunai yang diserahkan atau kembalian)
  - `tax_amount` & `discount_amount` (Jika tertera)
  - `raw_items`: Array objek berisi `[{ "name": string, "qty": number, "unit_price": number, "subtotal": number }]`
- Jika foto buram atau angka total tidak dapat dibaca dengan pasti, sistem **dilarang menebak angka** dan wajib menolak penyimpanan sambil meminta pengguna mengirim foto ulang atau mengetik manual.

### FR-05 — Transaction Management
**Prioritas:** Must Have
- Mendukung operasi CRUD penuh (Create, Read, Update, Delete).
- Hanya transaksi dengan `status = 'CONFIRMED'` yang dihitung dalam dashboard, laporan, dan kalkulasi budget.
- Transaksi `PENDING` yang tidak dikonfirmasi dalam 24 jam akan otomatis ditandai sebagai `EXPIRED` oleh *scheduled job*.

### FR-06 — PWA Dashboard
**Prioritas:** Must Have
- **Halaman Utama (Overview):** Total pengeluaran bulan ini, pengeluaran hari ini, sisa *budget* utama, jumlah transaksi, 3 kategori teratas, dan daftar 5 transaksi terakhir.
- **Halaman Transaksi (Transactions):** Tabel/daftar transaksi dengan *pagination*, pencarian kata kunci (deskripsi/merchant), filter rentang tanggal, filter kategori, filter sumber (`TEXT` / `RECEIPT` / `WEB`), serta *modal* untuk melihat foto struk & rincian `raw_items`.
- **Halaman Analitik (Analytics):** Grafik tren pengeluaran harian/bulanan (*Bar/Area Chart*) dan proporsi kategori (*Donut Chart*) beserta persentase kenaikan/penurunan dibanding bulan lalu.
- **Halaman Anggaran (Budget):** Form pengaturan *budget* bulanan global dan per kategori, dilengkapi indikator *progress bar* berwarna (Hijau < 75%, Kuning 75–99%, Merah $\ge$ 100%).
- **Halaman Pengaturan (Settings):** Pengaturan zona waktu, manajemen kategori kustom, dan konfigurasi jadwal laporan/notifikasi.

### FR-07 — Proactive Budget Tracking & Alert
**Prioritas:** Should Have
- Setiap kali transaksi baru berstatus `CONFIRMED` disimpan, backend menghitung persentase pemakaian *budget* bulan berjalan (baik global maupun kategori terkait).
- Jika transaksi tersebut menyebabkan pemakaian melewati ambang **80%** atau **100%**, bot secara otomatis menyisipkan baris peringatan di bawah pesan konfirmasi transaksi Telegram:
  > ⚠️ *Perhatian: Budget Makanan & Minuman bulan ini telah terpakai 85% (Rp765.000 / Rp900.000).*

### FR-08 — AI Financial Assistant
**Prioritas:** Should Have
- Menjawab pertanyaan analitis pengguna dengan alur **Text-to-Filter Parameters** (bukan *raw SQL generation* untuk mencegah SQL Injection):
  1. AI mengubah pertanyaan pengguna menjadi parameter filter JSON (contoh: `{ "metric": "SUM", "groupBy": "category", "dateRange": "this_month" }`).
  2. Backend menjalankan fungsi query Prisma yang sudah teruji keamanannya.
  3. Hasil agregasi dikirim kembali ke AI untuk dibuatkan narasi jawaban singkat.

### FR-09 — Automated Monthly Report
**Prioritas:** Should Have
- Berjalan setiap tanggal 1 pukul 08:00 WIB untuk merangkum data bulan sebelumnya.
- Mencakup: Total pengeluaran, perbandingan MoM (*Month-over-Month*), 3 kategori terbesar, hari dengan pengeluaran tertinggi, dan 2-3 poin *insight* penghematan dari AI.

### FR-10 — Rate Limiting, Anti-Spam & Security Guardrails
**Prioritas:** Must Have
- Melindungi sistem dari *request bombing* (500+ request) dan eksploitasi kuota API melalui aturan ketat pada Bagian 11.

---

## 7. AI Design dan Batas Tanggung Jawab

### Batas Tanggung Jawab (Strict Separation of Concerns)
| Komponen | Tanggung Jawab Utama | Dilarang Keras Melakukan |
| :--- | :--- | :--- |
| **Gemini API** | Memahami bahasa natural, mengekstrak entitas struk/teks ke JSON, memetakan kategori, merangkum statistik yang disuplai backend. | Menghitung penjumlahan total bulanan sendiri, menebak angka struk yang buram, menghasilkan perintah SQL mentah. |
| **Backend & PostgreSQL** | Otentikasi, rate-limiting, validasi Zod, kalkulasi matematika/agregasi, pengelolaan *state* transaksi, penyimpanan file privat. | Menyimpan output AI ke database tanpa validasi tipe data dan batas logika (misal: `amount <= 0`). |

### AI Provider Abstraction Layer
Seluruh interaksi AI dibungkus dalam *interface* `IAiFinanceService` agar mudah diganti atau di-*mock* saat pengujian:
- `parseUserMessage(text: string, currentDateContext: string): Promise<ParsedMessageResult>`
- `extractReceiptImage(imageBuffer: Buffer, mimeType: string): Promise<ExtractedReceiptResult>`
- `summarizeFinancialData(question: string, aggregatedData: object): Promise<string>`
- `generateMonthlyInsight(monthlyStats: object): Promise<string>`

---

## 8. Data Model (PostgreSQL / Prisma Schema Blueprint)

### 8.1 Tabel `users`
- `id` (UUID, Primary Key)
- `telegram_user_id` (BigInt, Unique, Indexed)
- `email` (String, Unique, Opsional untuk login PWA)
- `password_hash` (String, Opsional untuk autentikasi PWA)
- `name` (String)
- `timezone` (String, default: `'Asia/Jakarta'`)
- `currency` (String, default: `'IDR'`)
- `created_at` (Timestamptz)
- `updated_at` (Timestamptz)

### 8.2 Tabel `categories`
- `id` (UUID, Primary Key)
- `user_id` (UUID, Nullable — `NULL` untuk kategori sistem default, terisi untuk kategori kustom user)
- `name` (String)
- `slug` (String, Indexed)
- `icon` (String)
- `created_at` (Timestamptz)

### 8.3 Tabel `transactions`
- `id` (UUID, Primary Key)
- `user_id` (UUID, Foreign Key $\rightarrow$ `users.id`, Indexed)
- `category_id` (UUID, Foreign Key $\rightarrow$ `categories.id`, Indexed)
- `amount` (Decimal(15, 2) atau BigInt — **Bukan Float**)
- `currency` (String, default: `'IDR'`)
- `description` (String)
- `merchant` (String, Nullable)
- `transaction_date` (Date, Indexed — Tanggal kejadian transaksi)
- `source` (Enum: `'TELEGRAM_TEXT'`, `'TELEGRAM_RECEIPT'`, `'WEB_DASHBOARD'`)
- `status` (Enum: `'PENDING'`, `'CONFIRMED'`, `'CANCELLED'`, `'EXPIRED'`, Indexed)
- `idempotency_key` (String, Unique — Diisi dari `telegram_chat_id + telegram_message_id + item_index` untuk mencegah duplikasi webhook)
- `receipt_path` (String, Nullable — Path penyimpanan privat file struk)
- `raw_items` (JSONB, Nullable — Menyimpan rincian item struk, pajak, dan diskon)
- `created_at` (Timestamptz)
- `updated_at` (Timestamptz)

### 8.4 Tabel `budgets`
- `id` (UUID, Primary Key)
- `user_id` (UUID, Foreign Key $\rightarrow$ `users.id`)
- `category_id` (UUID, Nullable — `NULL` berarti Budget Bulanan Global)
- `amount` (Decimal(15, 2) atau BigInt)
- `period` (Enum: `'MONTHLY'`)
- `alert_threshold_pct` (Integer, default: `80`)
- `created_at` (Timestamptz)
- `updated_at` (Timestamptz)

### 8.5 Tabel `ai_logs`
- `id` (UUID, Primary Key)
- `user_id` (UUID, Nullable)
- `task_type` (Enum: `'PARSE_TEXT'`, `'SCAN_RECEIPT'`, `'QA_INSIGHT'`, `'MONTHLY_REPORT'`)
- `status` (Enum: `'SUCCESS'`, `'VALIDATION_FAILED'`, `'API_ERROR'`, `'RATE_LIMITED'`)
- `latency_ms` (Integer)
- `token_usage` (Integer, Nullable)
- `error_code` (String, Nullable)
- `created_at` (Timestamptz)

---

## 9. Architecture & Defense Pipeline

```
                        [ Telegram User / Attacker ]
                                     |
                                     v
                     [ 1. Verify Secret Token Header ] ---> (Invalid: HTTP 401 Drop)
                                     |
                     [ 2. In-Memory User ID Whitelist ] --> (Unauthorized: Silent HTTP 200 Drop)
                                     |
                     [ 3. In-Memory Idempotency Lock ] ---> (Duplicate update_id: HTTP 200 Drop)
                                     |
                     [ 4. Sliding Window Rate Limiter ] --> (Exceeded: HTTP 200 + Cooldown Warn)
                                     |
                     [ 5. Payload Size & Length Cap ] ----> (>500 chars / Raw Doc: Reject)
                                     |
                                     v
                   +-----------------------------------+
                   |   Next.js Modular Backend Core    |
                   +-----------------+-----------------+
                                     |
                    +----------------+----------------+
                    |                                 |
                    v                                 v
           [ Gemini API Service ]            [ PostgreSQL + Prisma ]
          (Structured JSON / Vision)          (Single Source of Truth)
                    |                                 |
                    +----------------+----------------+
                                     |
                                     v
                        [ Next.js PWA Dashboard ]
```

---

## 10. Recommended Technology Stack

| Layer | Pilihan Teknologi | Alasan Pemilihan (PM & Architect View) |
| :--- | :--- | :--- |
| **Fullstack Framework** | **Next.js (App Router) + TypeScript** | Menyatukan PWA Dashboard dan API Webhook Telegram dalam satu *deployment* tanpa overhead pemeliharaan 2 server berbeda. |
| **Database & ORM** | **PostgreSQL + Prisma ORM** | Dukungan tipe `Decimal`/`BigInt`, `JSONB` untuk rincian struk, serta keamanan *type-safety* dan migrasi skema yang rapi. |
| **AI Model** | **Google Gemini 2.5 Flash** (`@google/genai`) | Kecepatan respon sangat tinggi (ideal untuk chat), biaya sangat efisien, serta kemampuan *Multimodal Vision* dan *Structured Outputs* (`responseSchema`) terbaik di kelasnya. |
| **Validation** | **Zod** | Memastikan output JSON dari Gemini dan input API sesuai skema sebelum menyentuh database. |
| **UI & Styling** | **Tailwind CSS + shadcn/ui + Recharts** | Pembuatan antarmuka PWA yang modern, responsif di mobile, dan visualisasi grafik yang ringan. |
| **Security & Limiter** | **In-Memory LRU / Rate-Limiter-Flexible** | Menangani *flooding* 500+ request langsung di RAM dengan latensi < 1ms tanpa biaya infrastruktur tambahan di V1. |
| **Authentication** | **Auth.js (NextAuth) / JWT HTTP-Only Cookie** | Melindungi halaman PWA Dashboard dengan sesi aman. |

---

## 11. Security, Privacy & Anti-Bombing Specification

Untuk menangani skenario serangan *request bombing* (misal: 500 request beruntun) maupun kesalahan sistem, sistem wajib menerapkan **5 Lapis Pertahanan**:

1. **Lapis 1 — Webhook Origin Authentication:**
   - Endpoint `/api/telegram/webhook` wajib memeriksa header `X-Telegram-Bot-Api-Secret-Token` dan mencocokkannya dengan `process.env.TELEGRAM_WEBHOOK_SECRET`. Jika tidak cocok, tolak seketika dengan `HTTP 401 Unauthorized`.
2. **Lapis 2 — Zero-DB User Whitelist & Silent Drop:**
   - Daftar `ALLOWED_TELEGRAM_USER_IDS` disimpan di *environment variable* dan dibaca langsung dari RAM.
   - Jika `message.from.id` tidak terdaftar, sistem **wajib merespons `HTTP 200 OK` kosong tanpa memproses AI/DB dan tanpa mengirim pesan balasan ke Telegram**. Ini mencegah server Telegram melakukan *retry storm* dan mencegah bot terkena blokir *rate-limit* dari Telegram.
3. **Lapis 3 — Idempotency Protection:**
   - Menyimpan `update_id` / `message_id` terakhir di memori LRU Cache (kapasitas 1.000 ID terakhir) dan di kolom `idempotency_key` database. Webhook berulang dengan ID yang sama langsung dihentikan dengan `HTTP 200 OK`.
4. **Lapis 4 — Sliding Window Rate Limiting:**
   - **Pesan Teks Telegram:** Maksimal **10 request / menit** per User ID. Request ke-11 hingga ke-500 dalam menit yang sama langsung di-*drop* di memori (`HTTP 200 OK`). Bot hanya mengirim **1 kali** pesan peringatan (*cooldown notice*) pada pelanggaran ke-11.
   - **Foto Struk (Vision):** Maksimal **3 foto / menit** dengan **Concurrency = 1** per User ID untuk mencegah *Out-of-Memory* (OOM) dan habisnya kuota token Vision.
   - **Login PWA Dashboard:** Maksimal **5 percobaan gagal / 15 menit** per IP Address (`HTTP 429 Too Many Requests`).
5. **Lapis 5 — Payload & Token Exhaustion Guardrails:**
   - Panjang pesan teks dibatasi maksimal **500 karakter**. Pesan lebih dari 500 karakter ditolak sebelum dikirim ke Gemini API.
   - Hanya menerima foto melalui objek `message.photo` (terkompresi otomatis oleh Telegram, ambil resolusi maksimal ~1280px, ukuran < 2MB). Menolak mentah-mentah file dokumen tanpa kompresi (`message.document`).
   - Penyimpanan file foto struk diletakkan di *private storage* (tidak dapat diakses lewat URL publik tanpa sesi autentikasi pemilik).

---

## 12. Non-Functional Requirements

- **Performance:**
  - Verifikasi keamanan Lapis 1–5 harus selesai dalam waktu **< 5 milidetik**.
  - Waktu respons *end-to-end* pencatatan teks normal: **< 4 detik**.
  - Waktu respons pemindaian foto struk: **< 10 detik** (bot wajib mengirim status `typing` atau pesan *"⏳ Sedang membaca struk..."* terlebih dahulu).
- **Reliability & Data Integrity:**
  - *Timeout* panggilan ke Gemini API dibatasi maksimal **15 detik**. Jika *timeout*, batalkan proses dengan rapi dan beri tahu pengguna.
  - Seluruh kalkulasi uang wajib bebas dari kesalahan *floating-point* (`0.1 + 0.2 !== 0.300000004`).
- **Usability:**
  - PWA memiliki `manifest.json`, *service worker* dasar, dan *viewport mobile-first* sehingga terasa seperti aplikasi *native* saat dipasang di layar utama HP.

---

## 13. Acceptance Criteria (Uji Kelayakan MVP)

1. **[Happy Path - Text]** Mengirim `"makan siang 25 ribu"` langsung menyimpan transaksi `CONFIRMED` Rp25.000 pada kategori Makanan & Minuman untuk tanggal hari ini dan menampilkan tombol `[ ✏️ Edit ]` serta `[ 🗑️ Hapus ]`.
2. **[Multi-Expense]** Mengirim `"kopi 18rb, parkir 5rb"` menghasilkan 2 baris transaksi terpisah yang langsung terhitung di `/today` dengan total Rp23.000.
3. **[Ambiguous Input]** Mengirim `"tadi beli makan siang"` (tanpa harga) **tidak** membuat transaksi di database, melainkan membalas dengan pertanyaan klarifikasi nominal.
4. **[Receipt Vision]** Mengirim foto struk yang jelas akan membuat transaksi berstatus `PENDING` beserta rincian `raw_items`, menampilkan ringkasan di Telegram, dan baru masuk ke perhitungan `/today` setelah pengguna menekan `[ ✅ Simpan ]`.
5. **[Security - Bombing Test]** Menembakkan 500 *request* ke endpoint webhook tanpa `Secret Token` menghasilkan 500 respons `401` dan **0 panggilan** ke Gemini API maupun PostgreSQL.
6. **[Security - Flood Test]** Mengirim 30 pesan beruntun dari akun Telegram resmi dalam 10 detik hanya memproses 10 pesan pertama, mengirim 1 pesan peringatan *cooldown*, dan mengabaikan 20 pesan sisanya tanpa membuat server *crash*.
7. **[Idempotency]** Mengirim ulang payload JSON webhook Telegram dengan `message_id` yang sama persis tidak menggandakan catatan transaksi di database.
8. **[Accuracy]** Pertanyaan `"Berapa pengeluaran saya bulan ini?"` menghasilkan angka yang 100% identik dengan total pada halaman Overview PWA Dashboard.

---

## 14. Development Roadmap (Step-by-Step Execution)

- **Phase 1 — Foundation, Security & Database (Minggu 1)**
  - Inisialisasi proyek Next.js (TypeScript) + Tailwind CSS + Prisma + PostgreSQL.
  - Implementasi skema database (`users`, `categories`, `transactions`, `budgets`, `ai_logs`) dan *seed* kategori awal.
  - Pembuatan endpoint Webhook Telegram lengkap dengan **5-Layer Security Middleware** (Secret Token, Whitelist, Idempotency, Rate Limiter, Payload Cap).
- **Phase 2 — Core AI Text Flow & Optimistic Save (Minggu 2)**
  - Integrasi `@google/genai` dengan *Structured Outputs* dan validasi Zod.
  - Implementasi alur *Optimistic Save* untuk teks jelas, *Multi-expense*, dan *Callback Query* untuk tombol Edit/Hapus di Telegram.
  - Implementasi command `/start`, `/help`, `/today`, `/week`, `/month`, dan `/cancel`.
- **Phase 3 — Receipt Scanner & Private Storage (Minggu 3)**
  - Integrasi Gemini Vision untuk ekstraksi foto struk dan rincian item (`JSONB`).
  - Implementasi alur transaksi `PENDING` $\rightarrow$ Konfirmasi $\rightarrow$ `CONFIRMED`.
  - Penyimpanan file struk secara privat dan endpoint akses gambar terautentikasi.
- **Phase 4 — PWA Dashboard (Minggu 4)**
  - Pembuatan autentikasi login Dashboard.
  - Pembuatan halaman Overview, daftar Transaksi (Filter, Search, Edit, Delete, View Receipt), dan grafik Analitik (Recharts).
  - Konfigurasi PWA (`manifest.json` & ikon aplikasi).
- **Phase 5 — Budget Alert, AI Q&A & Monthly Report (Minggu 5)**
  - Implementasi manajemen Budget dan *proactive alert* (80% & 100%) saat transaksi masuk.
  - Implementasi fitur tanya-jawab keuangan berbasis query agregasi database.
  - Pembuatan *cron job* laporan bulanan otomatis dan pengujian akhir (*stress test* & *end-to-end test*).

---

## 15. Definition of Done (DoD)
MVP dinyatakan **Selesai (Done)** dan siap dipakai harian ketika:
1. Seluruh 8 skenario pada *Acceptance Criteria* (Bagian 13) lulus uji tanpa *bug* kritikal.
2. Endpoint webhook terbukti tahan terhadap uji *flooding* tanpa membocorkan kuota Gemini API.
3. Dashboard PWA dapat diakses dengan aman lewat HTTPS, nyaman dioperasikan lewat layar smartphone, dan angkanya 100% sinkron dengan bot Telegram.
4. Seluruh variabel lingkungan (`.env.example`), cara menjalankan migrasi Prisma, dan cara mendaftarkan webhook Telegram beserta `secret_token`-nya telah terdokumentasi di `README.md`.