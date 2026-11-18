"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Lock,
  LogOut,
  Pencil,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import type { AuthUserProfile } from "@/application/auth/auth-service";
import type { CategoryDto } from "@/application/dashboard/dashboard-types";
import {
  CATEGORY_COLOR_TOKENS,
  getCategoryVisualPalette,
} from "@/domain/categories/category-colors";
import { apiJson } from "@/lib/api-client";
import { SettingsThemeSelector } from "@/components/theme/theme-controller";
import { CategoryChip } from "@/components/ui/category-chip";
import { PwaStatusBanners } from "@/components/ui/pwa-banners";
import { useToast } from "@/components/ui/toast-provider";

const CUSTOM_EMOJI_OPTIONS = [
  "☕",
  "🍕",
  "🎬",
  "✈️",
  "🐾",
  "🎁",
  "📱",
  "🏋️",
  "🛠️",
  "🎵",
  "🧺",
  "💎",
] as const;

const TIMEZONE_OPTIONS = [
  { value: "Asia/Jakarta", label: "Asia/Jakarta (WIB · UTC+7)" },
  { value: "Asia/Makassar", label: "Asia/Makassar (WITA · UTC+8)" },
  { value: "Asia/Jayapura", label: "Asia/Jayapura (WIT · UTC+9)" },
] as const;

interface SettingsViewProps {
  readonly initialUser: AuthUserProfile;
  readonly initialCategories: readonly CategoryDto[];
}

export function SettingsView({
  initialUser,
  initialCategories,
}: SettingsViewProps) {
  const router = useRouter();
  const { showToast } = useToast();

  const [user, setUser] = useState<AuthUserProfile>(initialUser);
  const [categories, setCategories] =
    useState<readonly CategoryDto[]>(initialCategories);

  // Preferences state
  const [timezone, setTimezone] = useState(initialUser.timezone);
  const [savingTimezone, setSavingTimezone] = useState(false);

  // Notifications switch state
  const [monthlyReportEnabled, setMonthlyReportEnabled] = useState(
    initialUser.monthlyReportEnabled,
  );
  const [budgetAlertEnabled, setBudgetAlertEnabled] = useState(
    initialUser.budgetAlertEnabled,
  );
  const [updatingNotifKey, setUpdatingNotifKey] = useState<string | null>(null);

  // Profile form state
  const [name, setName] = useState(initialUser.name);
  const [email, setEmail] = useState(initialUser.email ?? "");
  const [savingProfile, setSavingProfile] = useState(false);

  // Password form state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // Custom category create state
  const [newCatName, setNewCatName] = useState("");
  const [newCatIcon, setNewCatIcon] = useState<string>("☕");
  const [newCatColor, setNewCatColor] = useState<string>("amber");
  const [creatingCat, setCreatingCat] = useState(false);

  // Custom category inline edit state
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editCatName, setEditCatName] = useState("");
  const [editCatIcon, setEditCatIcon] = useState("");
  const [editCatColor, setEditCatColor] = useState("slate");
  const [savingCatEdit, setSavingCatEdit] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await apiJson("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  const systemCategories = categories.filter((c) => c.isSystem);
  const customCategories = categories.filter((c) => !c.isSystem);

  const notifyCategoriesChanged = () => {
    window.dispatchEvent(new CustomEvent("ea-categories-changed"));
  };

  const refreshCategories = async () => {
    const res = await apiJson<{ categories: CategoryDto[] }>("/api/categories");
    if (res.ok && res.data?.categories) {
      setCategories(res.data.categories);
      notifyCategoriesChanged();
    }
  };

  const handleSaveTimezone = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSavingTimezone(true);
    const res = await apiJson<{ user: AuthUserProfile }>("/api/settings", {
      method: "PATCH",
      body: JSON.stringify({ timezone }),
    });
    setSavingTimezone(false);

    if (!res.ok || !res.data) {
      showToast({
        title: "Gagal memperbarui zona waktu",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }

    setUser(res.data.user);
    showToast({
      title: "Preferensi wilayah disimpan",
      description: `Zona waktu aktif: ${res.data.user.timezone}`,
      variant: "success",
    });
  };

  const handleToggleNotification = async (
    key: "monthlyReportEnabled" | "budgetAlertEnabled",
    nextVal: boolean,
  ) => {
    const prevMonthly = monthlyReportEnabled;
    const prevBudget = budgetAlertEnabled;
    if (key === "monthlyReportEnabled") {
      setMonthlyReportEnabled(nextVal);
    } else {
      setBudgetAlertEnabled(nextVal);
    }
    setUpdatingNotifKey(key);

    const res = await apiJson<{ user: AuthUserProfile }>("/api/settings", {
      method: "PATCH",
      body: JSON.stringify({ [key]: nextVal }),
    });
    setUpdatingNotifKey(null);

    if (!res.ok || !res.data) {
      setMonthlyReportEnabled(prevMonthly);
      setBudgetAlertEnabled(prevBudget);
      showToast({
        title: "Gagal memperbarui notifikasi",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }

    setUser(res.data.user);
    showToast({
      title:
        key === "monthlyReportEnabled"
          ? `Laporan bulanan ${nextVal ? "diaktifkan" : "dinonaktifkan"}`
          : `Peringatan budget ${nextVal ? "diaktifkan" : "dinonaktifkan"}`,
      variant: "success",
    });
  };

  const handleSaveProfile = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSavingProfile(true);
    const res = await apiJson<{ user: AuthUserProfile }>("/api/settings", {
      method: "PATCH",
      body: JSON.stringify({
        name: name.trim(),
        email: email.trim(),
      }),
    });
    setSavingProfile(false);

    if (!res.ok || !res.data) {
      showToast({
        title: "Gagal menyimpan profil",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }

    setUser(res.data.user);
    router.refresh();
    showToast({
      title: "Profil akun diperbarui",
      variant: "success",
    });
  };

  const handleChangePassword = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!currentPassword || newPassword.length < 8) {
      showToast({
        title: "Periksa kata sandi",
        description: "Isi kata sandi saat ini dan kata sandi baru minimal 8 karakter.",
        variant: "error",
      });
      return;
    }

    setSavingPassword(true);
    const res = await apiJson<{ user: AuthUserProfile }>("/api/settings", {
      method: "PATCH",
      body: JSON.stringify({
        currentPassword,
        newPassword,
      }),
    });
    setSavingPassword(false);

    if (!res.ok) {
      showToast({
        title: "Gagal mengganti kata sandi",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }

    setCurrentPassword("");
    setNewPassword("");
    showToast({
      title: "Kata sandi berhasil diperbarui",
      variant: "success",
    });
  };

  const handleCreateCustomCategory = async (
    e: React.FormEvent<HTMLFormElement>,
  ) => {
    e.preventDefault();
    if (!newCatName.trim()) {
      showToast({
        title: "Nama kategori wajib diisi",
        variant: "error",
      });
      return;
    }

    setCreatingCat(true);
    const res = await apiJson<{ category: CategoryDto }>("/api/categories", {
      method: "POST",
      body: JSON.stringify({
        name: newCatName.trim(),
        icon: newCatIcon.trim() || "☕",
        colorToken: newCatColor,
      }),
    });
    setCreatingCat(false);

    if (!res.ok) {
      showToast({
        title: "Gagal membuat kategori",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }

    setNewCatName("");
    await refreshCategories();
    showToast({
      title: "Kategori kustom ditambahkan",
      variant: "success",
    });
  };

  const startEditCategory = (cat: CategoryDto) => {
    setEditingCatId(cat.id);
    setEditCatName(cat.name);
    setEditCatIcon(cat.icon);
    setEditCatColor(cat.colorToken);
  };

  const handleSaveCategoryEdit = async (
    e: React.FormEvent<HTMLFormElement>,
    catId: string,
  ) => {
    e.preventDefault();
    setSavingCatEdit(true);
    const res = await apiJson<{ category: CategoryDto }>("/api/categories", {
      method: "PATCH",
      body: JSON.stringify({
        id: catId,
        name: editCatName.trim(),
        icon: editCatIcon.trim(),
        colorToken: editCatColor,
      }),
    });
    setSavingCatEdit(false);

    if (!res.ok) {
      showToast({
        title: "Gagal memperbarui kategori",
        description: res.error ?? undefined,
        variant: "error",
      });
      return;
    }

    setEditingCatId(null);
    await refreshCategories();
    showToast({
      title: "Kategori diperbarui",
      variant: "success",
    });
  };

  const handleDeleteCustomCategory = async (cat: CategoryDto) => {
    const res = await apiJson<{ ok: boolean }>(
      `/api/categories?id=${encodeURIComponent(cat.id)}`,
      { method: "DELETE" },
    );

    if (!res.ok) {
      showToast({
        title: "Kategori tidak dapat dihapus",
        description: res.error ?? undefined,
        variant: "error",
        durationMs: 6000,
      });
      return;
    }

    await refreshCategories();
    showToast({
      title: `Kategori "${cat.name}" dihapus`,
      variant: "info",
    });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PwaStatusBanners />

      {/* 1. Theme */}
      <section aria-labelledby="settings-theme-heading" className="ea-card p-5 sm:p-6">
        <h2 id="settings-theme-heading" className="text-base font-bold">
          Tema Tampilan
        </h2>
        <p className="mt-1 mb-4 text-xs" style={{ color: "var(--text-secondary)" }}>
          Pilih palet Cream hangat, Ink gelap nyaman malam, atau ikuti preferensi sistem perangkatmu.
        </p>
        <SettingsThemeSelector />
      </section>

      {/* 2. Locale & Currency */}
      <section aria-labelledby="settings-locale-heading" className="ea-card p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-2">
          <Globe
            className="h-4 w-4"
            style={{ color: "var(--brand-text)" }}
            aria-hidden="true"
          />
          <h2 id="settings-locale-heading" className="text-base font-bold">
            Zona Waktu &amp; Mata Uang
          </h2>
        </div>

        <form onSubmit={handleSaveTimezone} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="settings-timezone"
                className="mb-1.5 block text-sm font-semibold"
              >
                Zona waktu
              </label>
              <select
                id="settings-timezone"
                name="timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="ea-input w-full px-3 text-sm"
              >
                {TIMEZONE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="settings-currency"
                className="mb-1.5 block text-sm font-semibold"
              >
                Mata uang utama
              </label>
              <input
                id="settings-currency"
                type="text"
                readOnly
                value={`${user.currency} — Rupiah Indonesia`}
                aria-describedby="currency-readonly-note"
                className="ea-input w-full cursor-not-allowed px-3.5 text-sm opacity-80"
                style={{ backgroundColor: "var(--surface-muted)" }}
              />
              <p
                id="currency-readonly-note"
                className="mt-1 text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                V1 hanya mendukung nominal Rupiah (IDR).
              </p>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingTimezone}
              className="ea-btn-primary min-h-11 px-4 text-sm disabled:opacity-60"
            >
              {savingTimezone ? "Menyimpan..." : "Simpan Preferensi"}
            </button>
          </div>
        </form>
      </section>

      {/* 3. Schedules & Bot Notifications */}
      <section aria-labelledby="settings-notif-heading" className="ea-card p-5 sm:p-6">
        <h2 id="settings-notif-heading" className="text-base font-bold">
          Jadwal Laporan &amp; Notifikasi Bot
        </h2>
        <p className="mt-1 mb-4 text-xs" style={{ color: "var(--text-secondary)" }}>
          Atur pengiriman otomatis ringkasan dan peringatan budget ke chat Telegram kamu.
        </p>

        <div className="divide-y" style={{ borderColor: "var(--border)" }}>
          <div className="flex items-center justify-between gap-4 py-3.5 first:pt-0">
            <div className="min-w-0">
              <label
                htmlFor="toggle-monthly-report"
                className="block cursor-pointer text-sm font-semibold"
              >
                Laporan bulanan otomatis
              </label>
              <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                Dikirim tiap tanggal 1 pukul 08:00 WIB dengan insight pengeluaran.
              </p>
            </div>
            <input
              id="toggle-monthly-report"
              type="checkbox"
              role="switch"
              checked={monthlyReportEnabled}
              disabled={updatingNotifKey === "monthlyReportEnabled"}
              onChange={(e) =>
                void handleToggleNotification(
                  "monthlyReportEnabled",
                  e.target.checked,
                )
              }
              className="ea-switch"
            />
          </div>

          <div className="flex items-center justify-between gap-4 py-3.5 last:pb-0">
            <div className="min-w-0">
              <label
                htmlFor="toggle-budget-alert"
                className="block cursor-pointer text-sm font-semibold"
              >
                Peringatan batas anggaran (80% &amp; 100%)
              </label>
              <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                Kirim notifikasi saat transaksi mendorong budget melewati ambang batas.
              </p>
            </div>
            <input
              id="toggle-budget-alert"
              type="checkbox"
              role="switch"
              checked={budgetAlertEnabled}
              disabled={updatingNotifKey === "budgetAlertEnabled"}
              onChange={(e) =>
                void handleToggleNotification(
                  "budgetAlertEnabled",
                  e.target.checked,
                )
              }
              className="ea-switch"
            />
          </div>
        </div>
      </section>

      {/* 4. Category Management */}
      <section aria-labelledby="settings-categories-heading" className="ea-card space-y-5 p-5 sm:p-6">
        <div>
          <h2 id="settings-categories-heading" className="text-base font-bold">
            Manajemen Kategori
          </h2>
          <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
            11 kategori bawaan terkunci agar klasifikasi AI konsisten. Kamu bisa menambah kategori kustom sesuai kebutuhanmu.
          </p>
        </div>

        {/* Create Custom Category Form */}
        <form
          onSubmit={handleCreateCustomCategory}
          className="space-y-3 rounded-2xl border p-4"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--bg)",
          }}
        >
          <h3 className="text-sm font-bold">Tambah Kategori Kustom</h3>

          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <label
                htmlFor="new-cat-name"
                className="mb-1 block text-xs font-semibold"
              >
                Nama kategori
              </label>
              <input
                id="new-cat-name"
                type="text"
                maxLength={40}
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Contoh: Kopi Spesialti"
                className="ea-input w-full px-3 text-sm"
              />
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="new-cat-icon"
                className="mb-1 block text-xs font-semibold"
              >
                Emoji
              </label>
              <input
                id="new-cat-icon"
                type="text"
                maxLength={8}
                required
                value={newCatIcon}
                onChange={(e) => setNewCatIcon(e.target.value)}
                className="ea-input w-full px-3 text-center text-base"
              />
            </div>

            <div className="flex items-end sm:col-span-3">
              <button
                type="submit"
                disabled={creatingCat}
                className="ea-btn-primary inline-flex min-h-11 w-full items-center justify-center gap-1.5 px-3 text-sm disabled:opacity-60"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{creatingCat ? "..." : "Tambah"}</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Pilih cepat emoji:
              </span>
              {CUSTOM_EMOJI_OPTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`Pilih emoji ${emoji}`}
                  aria-pressed={newCatIcon === emoji}
                  onClick={() => setNewCatIcon(emoji)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border text-base"
                  style={{
                    borderColor:
                      newCatIcon === emoji ? "var(--brand)" : "var(--border)",
                    backgroundColor:
                      newCatIcon === emoji
                        ? "var(--brand-tint)"
                        : "var(--surface)",
                  }}
                >
                  {emoji}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Warna chip:
                </span>
                {CATEGORY_COLOR_TOKENS.map((token) => {
                  const palette = getCategoryVisualPalette(token);
                  const selected = newCatColor === token;
                  return (
                    <button
                      key={token}
                      type="button"
                      aria-label={`Pilih warna ${token}`}
                      aria-pressed={selected}
                      onClick={() => setNewCatColor(token)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border-2"
                      style={{
                        backgroundColor: palette.chartColor,
                        borderColor: selected
                          ? "var(--text)"
                          : "transparent",
                      }}
                    />
                  );
                })}
              </div>

              <CategoryChip
                icon={newCatIcon || "☕"}
                name={newCatName.trim() || "Pratinjau"}
                colorToken={newCatColor}
              />
            </div>
          </div>
        </form>

        {/* Custom Categories List */}
        <div>
          <h3 className="mb-2.5 text-sm font-bold">
            Kategori Kustom ({customCategories.length})
          </h3>
          {customCategories.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              Belum ada kategori kustom. Gunakan formulir di atas untuk membuatnya.
            </p>
          ) : (
            <ul className="space-y-2">
              {customCategories.map((cat) => {
                const isEditing = editingCatId === cat.id;
                return (
                  <li
                    key={cat.id}
                    className="rounded-xl border p-3"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--bg)",
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CategoryChip
                        icon={cat.icon}
                        name={cat.name}
                        colorToken={cat.colorToken}
                        size="md"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            isEditing
                              ? setEditingCatId(null)
                              : startEditCategory(cat)
                          }
                          aria-label={`Edit kategori ${cat.name}`}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border hover:bg-[var(--surface)]"
                          style={{ borderColor: "var(--border)" }}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCustomCategory(cat)}
                          aria-label={`Hapus kategori ${cat.name}`}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border hover:bg-[var(--status-danger-tint)]"
                          style={{
                            borderColor: "var(--border)",
                            color: "var(--status-danger-text)",
                          }}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <form
                        onSubmit={(e) => handleSaveCategoryEdit(e, cat.id)}
                        className="mt-3 space-y-3 border-t pt-3"
                        style={{ borderColor: "var(--border)" }}
                      >
                        <div className="grid gap-2.5 sm:grid-cols-3">
                          <input
                            type="text"
                            required
                            maxLength={40}
                            value={editCatName}
                            onChange={(e) => setEditCatName(e.target.value)}
                            aria-label="Nama kategori baru"
                            className="ea-input px-3 text-sm sm:col-span-2"
                          />
                          <input
                            type="text"
                            required
                            maxLength={8}
                            value={editCatIcon}
                            onChange={(e) => setEditCatIcon(e.target.value)}
                            aria-label="Emoji kategori baru"
                            className="ea-input px-3 text-center text-base"
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap gap-1.5">
                            {CATEGORY_COLOR_TOKENS.map((token) => {
                              const palette = getCategoryVisualPalette(token);
                              return (
                                <button
                                  key={token}
                                  type="button"
                                  aria-label={`Pilih warna ${token}`}
                                  onClick={() => setEditCatColor(token)}
                                  className="h-7 w-7 rounded-full border-2"
                                  style={{
                                    backgroundColor: palette.chartColor,
                                    borderColor:
                                      editCatColor === token
                                        ? "var(--text)"
                                        : "transparent",
                                  }}
                                />
                              );
                            })}
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingCatId(null)}
                              className="ea-btn-secondary min-h-10 px-3 text-xs"
                            >
                              Batal
                            </button>
                            <button
                              type="submit"
                              disabled={savingCatEdit}
                              className="ea-btn-primary min-h-10 px-4 text-xs"
                            >
                              {savingCatEdit ? "..." : "Simpan"}
                            </button>
                          </div>
                        </div>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Locked System Categories */}
        <div>
          <h3 className="mb-2.5 flex items-center gap-1.5 text-sm font-bold">
            <Lock
              className="h-3.5 w-3.5"
              style={{ color: "var(--text-secondary)" }}
              aria-hidden="true"
            />
            <span>Kategori Bawaan Sistem ({systemCategories.length} — Terkunci)</span>
          </h3>
          <ul className="flex flex-wrap gap-2">
            {systemCategories.map((cat) => (
              <li key={cat.id}>
                <CategoryChip
                  icon={cat.icon}
                  name={cat.name}
                  colorToken={cat.colorToken}
                />
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 5. Account & Security */}
      <section aria-labelledby="settings-account-heading" className="ea-card space-y-6 p-5 sm:p-6">
        <h2 id="settings-account-heading" className="text-base font-bold">
          Akun &amp; Keamanan
        </h2>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="account-name"
                className="mb-1.5 block text-sm font-semibold"
              >
                Nama lengkap
              </label>
              <input
                id="account-name"
                name="name"
                type="text"
                autoComplete="name"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="ea-input w-full px-3.5 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="account-email"
                className="mb-1.5 block text-sm font-semibold"
              >
                Email login
              </label>
              <input
                id="account-email"
                name="email"
                type="email"
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="ea-input w-full px-3.5 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="ea-btn-primary min-h-11 px-4 text-sm disabled:opacity-60"
            >
              {savingProfile ? "Menyimpan..." : "Simpan Profil"}
            </button>
          </div>
        </form>

        <form
          onSubmit={handleChangePassword}
          className="space-y-4 border-t pt-5"
          style={{ borderColor: "var(--border)" }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold">Ganti Kata Sandi</h3>
              <p
                id="new-password-hint"
                className="mt-0.5 text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                Minimal 8 karakter. Wajib memasukkan kata sandi saat ini terlebih dahulu.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              aria-pressed={showPasswords}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold"
              style={{ color: "var(--brand-text)" }}
            >
              {showPasswords ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sembunyikan</span>
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tampilkan</span>
                </>
              )}
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="current-password"
                className="mb-1.5 block text-sm font-semibold"
              >
                Kata sandi saat ini
              </label>
              <input
                id="current-password"
                name="currentPassword"
                type={showPasswords ? "text" : "password"}
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="ea-input w-full px-3.5 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="new-password"
                className="mb-1.5 block text-sm font-semibold"
              >
                Kata sandi baru
              </label>
              <input
                id="new-password"
                name="newPassword"
                type={showPasswords ? "text" : "password"}
                autoComplete="new-password"
                minLength={8}
                required
                aria-describedby="new-password-hint"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="ea-input w-full px-3.5 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingPassword}
              className="ea-btn-secondary min-h-11 px-4 text-sm font-semibold disabled:opacity-60"
            >
              {savingPassword ? "Memperbarui..." : "Perbarui Kata Sandi"}
            </button>
          </div>
        </form>
      </section>

      {/* 6. Telegram Connection Status */}
      <section aria-labelledby="settings-telegram-heading" className="ea-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{
                backgroundColor: "var(--brand-tint)",
                color: "var(--brand-text)",
              }}
            >
              <Send className="h-5 w-5" />
            </div>
            <div>
              <h2 id="settings-telegram-heading" className="text-base font-bold">
                Koneksi Bot Telegram
              </h2>
              <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                {user.telegramConnected
                  ? `Akun ditautkan dengan ${
                      user.telegramUsername
                        ? `@${user.telegramUsername}`
                        : "Telegram ID pemilik"
                    }.`
                  : "Kirim /start ke bot Telegram untuk menautkan akun."}
              </p>
            </div>
          </div>

          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
            style={{
              backgroundColor: user.telegramConnected
                ? "var(--status-safe-tint)"
                : "var(--surface-muted)",
              color: user.telegramConnected
                ? "var(--status-safe-text)"
                : "var(--text-secondary)",
            }}
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{user.telegramConnected ? "Terhubung" : "Belum terhubung"}</span>
          </span>
        </div>
      </section>

      {/* 7. Session & Logout */}
      <section aria-labelledby="settings-logout-heading" className="ea-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 id="settings-logout-heading" className="text-base font-bold">
              Sesi Akun
            </h2>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              Masuk sebagai <strong>{user.name}</strong> ({user.email ?? "Akun Pribadi"}).
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border px-4 text-sm font-semibold transition-colors hover:opacity-90 disabled:opacity-60"
            style={{
              borderColor: "var(--status-danger-border, var(--border))",
              backgroundColor: "var(--status-danger-tint, var(--surface))",
              color: "var(--status-danger-text, var(--text))",
            }}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{loggingOut ? "Keluar..." : "Keluar dari Akun"}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
