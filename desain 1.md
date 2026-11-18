# Expense AI — Prompt Desain

Dokumen ini berisi dua prompt desain yang diturunkan dari PRD Expense AI v2.0:

1. **Prompt 1** — Web Dashboard (PWA / SaaS)
2. **Prompt 2** — Desain Bot Telegram

> **Revisi palet:** indigo diganti Cream #F3EEE3 · Ink Black #111111 · Burnt Orange #D9541E (referensi: landing page krem-hitam-oranye).

## Fondasi Bersama

- **Karakter:** tenang, hangat, tepercaya, cepat. Terasa seperti chat yang rapi, bukan spreadsheet.
- **Warna:** tiga warna inti: Cream #F3EEE3 (latar), Ink Black #111111 (teks dan elemen tegas), Burnt Orange #D9541E (aksen dan aksi utama). Karena oranye berdekatan dengan kuning dan merah, warna status budget (hijau, mustard, crimson) sengaja digeser dari oranye, dan status selalu disertai label teks + ikon, tidak hanya warna.
- **Ikon kategori:** emoji yang sama di web dan Telegram.
- **Format:** `Rp25.000` (titik ribuan, tanpa desimal) dan tanggal `29 Okt 2026`.

## Cara Pakai

- **Web:** cocok untuk v0, Lovable, Google Stitch, atau Figma Make. Kirim design system dan app shell dulu, lalu satu halaman per langkah agar hasilnya lebih rapi.
- **Telegram:** Bagian 1 output langsung bisa dipakai developer sebagai template pesan. Untuk Bagian 2 (mockup), Figma atau Stitch lebih aman daripada generator gambar karena generator gambar sering merusak teks.

## Tambahan di Luar PRD (hapus jika tidak perlu)

- Tombol `[↩️ Urungkan]` setelah hapus.
- Menu Button bot yang membuka dashboard.
- Emoji spesifik per kategori sebagai ganti 📂 generik.
- Label teks "Aman / Hampir habis / Melebihi" di progress bar untuk aksesibilitas.
- Token teks oranye terpisah (#B34010) dan label tombol primer berwarna Ink, karena Burnt Orange di atas krem hanya 3,5:1 (di bawah AA untuk teks kecil).
- Warna status baru (hijau, mustard, crimson) digeser dari palet lama supaya tidak mirip oranye brand.

---

## Prompt 1 — Web Dashboard (PWA / SaaS)

```
PERAN
Kamu adalah Senior Product Designer (fintech, mobile-first). Rancang UI lengkap untuk "Expense AI", dashboard web PWA untuk pencatatan pengeluaran pribadi berbasis AI. Pencatatan utama terjadi lewat Telegram; dashboard ini dipakai untuk melihat, menganalisis, mengedit, dan mengatur budget.

KONTEKS PRODUK
- Pengguna V1: satu orang, tetapi tampilan harus terasa seperti produk SaaS matang dan siap multi-user (ada menu akun, avatar, pengaturan).
- Bahasa UI: Bahasa Indonesia. Uang: "Rp25.000" (titik ribuan, tanpa desimal). Tanggal: "29 Okt 2026". Zona waktu WIB.
- Stack target (agar mudah diimplementasi): Next.js App Router, Tailwind CSS, shadcn/ui, Recharts, ikon Lucide. Platform PWA, mobile-first, bisa di-install ke Home Screen.
- Hanya transaksi berstatus CONFIRMED yang masuk ke angka, grafik, dan budget.
- DI LUAR LINGKUP V1, jangan dibuat: halaman pricing, registrasi publik, pembayaran.

KARAKTER DESAIN
Tenang, hangat, tepercaya, cepat. Banyak white space di atas latar krem, kartu bersudut membulat, angka besar yang mudah dipindai, dekorasi minimal. Terasa seperti aplikasi chat yang rapi, bukan spreadsheet.

DESIGN SYSTEM
- Palet inti (wajib): Cream #F3EEE3, Ink Black #111111, Burnt Orange #D9541E. Proporsi kira-kira 60% krem, 30% ink, maksimal 10% oranye. Oranye hanya untuk aksi utama, item navigasi aktif, fokus, FAB, dan highlight data (mis. hari tertinggi di grafik). Jangan dipakai untuk status, dekorasi luas, atau latar kartu besar.
- Terang: bg Cream #F3EEE3, surface #FBF8F1, border #E0D8C7, teks Ink #111111, teks sekunder #5C574C. Jangan memakai putih murni #FFFFFF sebagai latar.
- Brand: Burnt Orange #D9541E (hover lebih terang #E36A33, tint #F6DDCF). Label tombol primer memakai Ink #111111 (kontras 4,7:1); teks putih di atas #D9541E hanya 4,0:1, jadi jangan dipakai untuk teks kecil. Teks atau tautan oranye di atas krem memakai #B34010 (≥4,5:1); #D9541E hanya untuk ikon, fill, dan teks besar (≥24px).
- Gelap (lengkap): bg Ink #111111, surface #1B1A18, border #2E2B26, teks Cream #F3EEE3, teks sekunder #A39D8F, brand #D9541E untuk fill dan #EC6A36 untuk teks atau tautan.
- Warna status, HANYA untuk status budget dan feedback (bukan dekorasi). Terang: Hijau #2E7D4F (<75%), Mustard #D9A300 (75–99%), Crimson #C42B3A (≥100%); teks status memakai versi lebih tua #1F6B3E, #8A5A00, #A61E2E. Gelap: #5FBF85, #E8B93A, #F07178. Mustard dan crimson sengaja digeser dari oranye brand agar tidak tertukar. Progress bar memakai track #E0D8C7 (gelap: #2E2B26) dengan border tipis, dan wajib disertai label teks plus ikon.
- Tipografi: Plus Jakarta Sans (judul), Inter (isi). Semua angka uang pakai tabular-nums dan rata kanan di tabel. Skala 12/14/16/20/28/36.
- Radius: kartu 16px, tombol dan input 10px, chip 999px. Shadow sangat halus, andalkan border.
- 11 kategori, masing-masing emoji + sepasang warna: tint lembut untuk chip dan tone lebih pekat untuk bar/donut. Pilih warna hangat berdesaturasi rendah yang serasi di atas krem; hindari oranye, hijau, kuning, dan merah yang menyerupai brand atau status:
  🍜 Makanan & Minuman, 🚗 Transportasi & BBM, 🛍️ Belanja, 💡 Tagihan & Utilitas, 🏠 Tempat Tinggal, 💊 Kesehatan, 📚 Pendidikan, 🎮 Hiburan, 🤝 Keluarga & Sosial, 💈 Perawatan Diri, 📦 Lainnya.
- Badge sumber: "Telegram" (TEXT), "Struk" (RECEIPT, ikon receipt), "Web" (WEB). Badge status kecil hanya jika bukan CONFIRMED (Pending = kuning, Expired = abu).

NAVIGASI
- Desktop ≥1024px: sidebar kiri 240px (logo, Overview, Transaksi, Analitik, Anggaran, Pengaturan; bawah: kartu akun dengan avatar, nama, toggle tema, keluar). Top bar: judul halaman, pemilih bulan (← Oktober 2026 →), tombol "+ Tambah Transaksi".
- Tablet: sidebar collapse jadi icon-only.
- Mobile: bottom tab bar 5 item + FAB "+" oranye (ikon Ink) mengambang di kanan bawah di atas tab bar. Hormati safe-area.
- Item navigasi aktif (sidebar dan tab bar): indikator oranye + label tebal + tint oranye lembut; jangan hanya mengandalkan warna.

HALAMAN

0. LOGIN
Kartu terpusat: logo, email, password, tombol "Masuk". Tanpa tombol daftar.
State: kredensial salah; terkunci (429, maks 5 gagal/15 menit): banner "Terlalu banyak percobaan. Coba lagi dalam 14:32", input disabled.

1. OVERVIEW
- Alert strip budget (jika ada): kuning "Budget Makanan & Minuman terpakai 85%", merah "Budget Belanja melewati 100%".
- Hero card: "Total pengeluaran bulan ini" Rp2.847.500 (angka besar), badge "↓ 5,5% vs September", progress budget global "Rp2.847.500 dari Rp4.000.000 · 71%".
- 3 stat card: Hari ini Rp96.500 (4 transaksi) · Sisa budget Rp1.152.500 · Jumlah transaksi 63.
- 3 kategori teratas (bar horizontal + persen): Makanan & Minuman Rp765.000 (27%), Belanja Rp640.000 (22%), Tagihan & Utilitas Rp520.000 (18%).
- 5 transaksi terakhir (emoji kategori, deskripsi, sumber, nominal) + tautan "Lihat semua".

2. TRANSAKSI
- Toolbar: pencarian (deskripsi/merchant), rentang tanggal (preset Hari ini, 7 hari, Bulan ini, Bulan lalu, Kustom), filter kategori multi-select dengan emoji, filter sumber segmented (Semua/Telegram/Struk/Web), chip filter aktif + "Reset".
- Desktop: tabel dengan kolom Tanggal, Deskripsi (merchant kecil di bawahnya), Kategori (chip), Sumber (badge), Nominal (rata kanan), Aksi (menu ⋯: Edit, Hapus). Baris struk punya ikon 🧾 yang membuka modal. Pagination 20 per halaman, "Menampilkan 1–20 dari 63".
- Mobile: list kartu dikelompokkan per tanggal (Hari ini, Kemarin, 27 Okt…) dengan subtotal harian. Tap membuka bottom sheet detail.
- Modal/bottom sheet "Detail Struk": foto struk (bisa zoom) + merchant "Indomaret", tanggal, tabel raw_items (Item, Qty, Harga, Subtotal): Kopi Kenangan 1×Rp9.500, Deterjen 1×Rp24.000, Roti 1×Rp15.000, baris Pajak/Diskon jika ada, Total Bayar Rp48.500 tebal. Tombol Edit dan Hapus.
- Form Tambah/Edit (sheet): Nominal besar dengan prefix Rp dan auto-format, Deskripsi, Kategori (grid emoji picker), Tanggal, Merchant (opsional), tombol Simpan. Validasi: nominal > 0.
- Dialog konfirmasi hapus dengan tombol destruktif merah.

3. ANALITIK
- Segmented Harian / Bulanan + tab "Laporan Bulanan".
- Area atau bar chart tren (Recharts): seri utama berwarna Ink (mode gelap: krem), tooltip nominal, garis rata-rata putus-putus berwarna abu hangat, hari tertinggi di-highlight oranye.
- Donut proporsi kategori: total di tengah, legenda dengan emoji + nominal + %. Klik legenda memfilter.
- Perbandingan vs bulan lalu: total dan per kategori. Naik = merah lembut, turun = hijau lembut, selalu disertai tanda panah.
- Tab Laporan Bulanan: total, perbandingan MoM, 3 kategori terbesar, hari pengeluaran tertinggi, dan 2–3 poin "✨ Insight AI" dalam kartu naratif.

4. ANGGARAN
- Kartu budget bulanan global: input nominal (Rp4.000.000) + slider ambang peringatan (default 80%).
- Daftar budget per kategori: emoji + nama, progress bar berwarna, "Rp765.000 / Rp900.000 · 85%", sisa/lebih. Edit inline, tombol "+ Tambah budget kategori".
- Contoh state: Makanan & Minuman 85% (kuning, Rp765.000/Rp900.000) · Transportasi 62% (hijau, Rp310.000/Rp500.000) · Belanja 128% (merah, Rp640.000/Rp500.000, "Melebihi Rp140.000") · Hiburan 50% (hijau, Rp150.000/Rp300.000).
- Progress bar WAJIB disertai label teks ("Aman", "Hampir habis", "Melebihi"), bukan hanya warna.

5. PENGATURAN
Zona waktu (default Asia/Jakarta), mata uang (IDR, read-only), manajemen kategori (kategori sistem terkunci, kategori kustom bisa tambah/edit/hapus dengan emoji picker), jadwal laporan dan notifikasi (toggle laporan bulanan tgl 1 pukul 08:00 WIB, toggle peringatan budget 80%/100%), tema (Terang/Gelap/Sistem), akun (nama, email, ganti password), status koneksi Telegram ("Terhubung").

STATE DAN PWA
Skeleton loading, empty state (ilustrasi sederhana + "Kirim pengeluaran pertamamu lewat Telegram" + tombol buka bot), error state dengan "Coba lagi", banner offline ("Kamu sedang offline. Menampilkan data terakhir."), kartu ajakan install PWA, toast sukses/gagal. Atur theme-color PWA ke #F3EEE3 (terang) dan #111111 (gelap); ikon aplikasi: koin + struk krem di atas oranye #D9541E.

AKSESIBILITAS DAN MOTION
Kontras WCAG AA, target sentuh ≥44px, fokus ring oranye 2px dengan offset 2px, informasi tidak hanya lewat warna, hormati prefers-reduced-motion. Animasi halus: count-up angka dan progress bar 300ms. Hindari animasi berlebihan.

OUTPUT YANG DIMINTA
1) Design system dan komponen reusable lebih dulu, lalu app shell (sidebar/tab bar), lalu Overview, lalu halaman lain.
2) Tiap halaman dalam mobile 390px dan desktop 1440px, versi terang dan gelap.
3) Gunakan data contoh di atas secara konsisten. Semua teks UI dalam Bahasa Indonesia.
4) Sertakan tabel token warna (nama, hex terang/gelap, rasio kontras) dan definisikan sebagai CSS variables agar mudah dipetakan ke Tailwind dan shadcn/ui.
```

---

## Prompt 2 — Desain Bot Telegram

Telegram tidak bisa diubah font, warna, atau bentuk bubble-nya. "Desain" di sini berarti struktur pesan, tata letak tombol, microcopy, dan identitas bot. Palet baru (krem, ink, oranye) hanya terlihat lewat foto profil bot dan dashboard yang dibuka dari Menu Button; selebihnya warna datang dari tema Telegram dan emoji status.

```
PERAN
Kamu adalah Senior Conversation/Product Designer yang berpengalaman merancang bot Telegram untuk fintech. Rancang pengalaman lengkap bot "Expense AI": identitas bot, struktur pesan, tata letak inline keyboard, microcopy, dan mockup layar chat.

KONTEKS
Expense AI mencatat pengeluaran lewat bahasa sehari-hari ("ayam geprek 25 ribu") dan foto struk. AI hanya mengubah input menjadi data terstruktur; semua angka berasal dari database. Pengguna V1 hanya satu orang. Bahasa: Indonesia. Mata uang: Rp25.000. Tanggal: 29 Okt 2026.

BATASAN PLATFORM TELEGRAM (wajib dipatuhi)
- Tampilan mengikuti tema Telegram pengguna. Desain harus terbaca baik di mode terang dan gelap.
- Format pesan: parse_mode HTML saja (<b>, <i>, <code>, <pre>, <blockquote>, <a>). Tidak ada tabel; untuk perataan kolom dan progress bar pakai <code> monospace.
- Batas: pesan ≤4096 karakter, caption ≤1024. Label tombol pendek (≤20 karakter). callback_data ≤64 byte. Inline keyboard maks 3 tombol per baris; aksi destruktif di baris sendiri.
- Jangan membanjiri chat: gunakan editMessageText untuk memperbarui pesan yang sama (mis. "⏳ Sedang membaca struk..." menjadi hasil struk; setelah tombol ditekan menjadi status akhir).
- Gunakan chat action "typing" selama AI memproses.
- User yang tidak terdaftar tidak mendapat balasan apa pun (silent drop), jadi tidak perlu didesain.

IDENTITAS BOT
- Nama: "Expense AI", username placeholder @ExpenseAI_bot.
- Foto profil 512×512: ikon sederhana (koin + struk) krem #F3EEE3 di atas latar Burnt Orange #D9541E, tanpa teks.
- About (≤120 karakter): satu kalimat nilai jual.
- Description (≤512 karakter, tampil sebelum /start): 2–3 kalimat + contoh input.
- Daftar command menu (BotFather) dengan deskripsi singkat: start, help, today, week, month, budget, summary, cancel.
- Saran: Menu Button bot diarahkan ke "Dashboard" (membuka PWA).

BAHASA DAN NADA
Santai tapi sopan, sapaan "kamu". Ringkas: konfirmasi maksimal 4–5 baris. Tidak menyalahkan pengguna saat error, selalu beri langkah berikutnya. Tebalkan nominal dan nama transaksi.

BAHASA VISUAL (konsisten dengan web)
✅ sukses · ⏳ proses · ⚠️ peringatan · ❌ gagal/batal · 🧾 struk · 📅 tanggal · 📊 laporan.
Kategori memakai emoji sendiri: 🍜 Makanan & Minuman, 🚗 Transportasi & BBM, 🛍️ Belanja, 💡 Tagihan & Utilitas, 🏠 Tempat Tinggal, 💊 Kesehatan, 📚 Pendidikan, 🎮 Hiburan, 🤝 Keluarga & Sosial, 💈 Perawatan Diri, 📦 Lainnya.
Status budget: 🟢 <75%, 🟡 75–99%, 🔴 ≥100%. Jangan memakai 🟠 untuk keperluan apa pun agar tidak tertukar dengan status.
Progress bar 10 blok dalam <code>, mis. <code>█████████░ 85%</code>.

CONTOH ACUAN GAYA
Pesan: ✅ <b>Tercatat!</b>
<b>Ayam geprek</b> — Rp25.000
🍜 Makanan & Minuman · 📅 Hari ini (29 Okt 2026)
Keyboard: [✏️ Edit] [🗑️ Hapus]

DAFTAR PESAN YANG HARUS DIDESAIN
Untuk tiap item berikan: (a) teks pesan final dalam HTML Telegram, (b) susunan keyboard (baris × tombol, label, callback_data), (c) tampilan pesan setelah tombol ditekan.

1. /start (sambutan + 3 contoh input; tombol [📖 Cara pakai] [📊 Buka Dashboard]) dan /help.
2. Teks jelas, simpan langsung (Optimistic Save), termasuk baris peringatan budget:
   "⚠️ Perhatian: Budget Makanan & Minuman bulan ini telah terpakai 85% (Rp765.000 / Rp900.000)." Buat varian 80% dan 100%.
3. Multi-expense: "Kopi 18 ribu, parkir 5 ribu, roti 12 ribu" → daftar bernomor + total Rp35.000; keyboard [✏️ Edit Item] [🗑️ Batalkan Semua].
4. Alur Edit: menu [💰 Nominal] [📂 Kategori] [📅 Tanggal] [⬅️ Kembali]. Grid kategori 11 emoji (2 kolom). Tanggal: [Hari ini] [Kemarin] [2 hari lalu] [✍️ Ketik tanggal]. Nominal: bot meminta ketik angka (contoh "30rb") + [❌ Batal]. Setelah Hapus: pesan berubah jadi "🗑️ Dihapus: …" (saran: tambah [↩️ Urungkan]).
5. Input ambigu tanpa nominal ("tadi beli makan siang"): pertanyaan klarifikasi nominal, tidak menyimpan apa pun.
6. Foto struk: "⏳ Sedang membaca struk..." → preview Indomaret (Total Rp48.500, kategori Belanja, tanggal 29 Okt 2026, rincian: Kopi Kenangan Rp9.500, Deterjen Rp24.000, Roti Rp15.000) dengan keyboard [✅ Simpan] [✏️ Edit] [❌ Batal]. Setelah Simpan menjadi "✅ Struk tersimpan" + [✏️ Edit] [🗑️ Hapus].
7. Struk gagal: foto buram atau total tidak terbaca (bot tidak menebak angka; beri tips foto dan opsi ketik manual "Indomaret 48500"). Juga: foto dikirim sebagai file dokumen (ditolak), dan pesan >500 karakter.
8. Tanya AI (Journey D): "Bulan ini uang saya paling banyak habis untuk apa?" → narasi singkat + angka eksak (3 kategori teratas dalam <code>), keyboard [📊 Lihat di Dashboard].
9. /today, /week, /month (total, kategori terbesar, jumlah transaksi), /summary, /cancel.
10. /budget dengan progress bar per kategori. Data: Makanan & Minuman 85% (Rp765.000/Rp900.000), Transportasi 62% (Rp310.000/Rp500.000), Belanja 128% (Rp640.000/Rp500.000, lewat Rp140.000), global 71% (Rp2.847.500/Rp4.000.000).
11. Cooldown rate limit (dikirim hanya 1 kali) dan timeout AI (15 detik).
12. Laporan bulanan otomatis tgl 1 pukul 08:00 WIB: total, perbandingan MoM, 3 kategori terbesar, hari tertinggi, 2–3 insight AI, tombol [📊 Buka Laporan Lengkap].

MOCKUP VISUAL
Buat mockup layar chat Telegram (iOS 390×844) untuk item 1, 2, 3, 6, 8, 10, 12, masing-masing versi terang dan gelap. Bubble bot di kiri, bubble user di kanan, inline keyboard di bawah bubble dengan gaya asli Telegram. Jangan menambahkan elemen yang tidak ada di Telegram asli, dan jangan mewarnai bubble atau tombol dengan palet brand (hanya avatar bot yang oranye).

OUTPUT YANG DIMINTA
Bagian 1: spesifikasi pesan dan keyboard (siap diserahkan ke developer). Bagian 2: mockup visual.
```
