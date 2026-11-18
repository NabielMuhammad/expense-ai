"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  PieChart,
  Plus,
  ReceiptText,
  Settings,
  Wallet,
} from "lucide-react";
import type { AuthUserProfile } from "@/application/auth/auth-service";
import type { CategoryDto } from "@/application/dashboard/dashboard-types";
import { formatMonthLabel, isValidMonthKey, shiftMonthKey } from "@/domain/time/wib";
import { apiJson } from "@/lib/api-client";
import { SidebarThemeToggle } from "@/components/theme/theme-controller";
import { TransactionFormDialog } from "@/components/transactions/transaction-form-dialog";

export const TRANSACTION_MUTATION_EVENT = "ea-transactions-changed";

interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly pageTitle: string;
  readonly Icon: typeof LayoutDashboard;
}

const NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/",
    label: "Overview",
    pageTitle: "Overview",
    Icon: LayoutDashboard,
  },
  {
    href: "/transactions",
    label: "Transaksi",
    pageTitle: "Transaksi",
    Icon: ReceiptText,
  },
  {
    href: "/analytics",
    label: "Analitik",
    pageTitle: "Analitik",
    Icon: PieChart,
  },
  {
    href: "/budgets",
    label: "Anggaran",
    pageTitle: "Anggaran",
    Icon: Wallet,
  },
  {
    href: "/settings",
    label: "Pengaturan",
    pageTitle: "Pengaturan",
    Icon: Settings,
  },
] as const;

interface AppShellProps {
  readonly user: AuthUserProfile;
  readonly initialCategories: readonly CategoryDto[];
  readonly currentMonthKey: string;
  readonly children: React.ReactNode;
}

export function AppShell({
  user,
  initialCategories,
  currentMonthKey,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [categories, setCategories] =
    useState<readonly CategoryDto[]>(initialCategories);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const monthParam = searchParams.get("month");
  const activeMonth = isValidMonthKey(monthParam)
    ? monthParam
    : currentMonthKey;

  const currentNav =
    NAV_ITEMS.find((item) =>
      item.href === "/" ? pathname === "/" : pathname.startsWith(item.href),
    ) ?? NAV_ITEMS[0]!;

  useEffect(() => {
    const refreshCategories = async () => {
      const res = await apiJson<{ categories: CategoryDto[] }>(
        "/api/categories",
      );
      if (res.ok && res.data?.categories) {
        setCategories(res.data.categories);
      }
    };

    const onCategoryChanged = () => {
      void refreshCategories();
    };
    window.addEventListener("ea-categories-changed", onCategoryChanged);
    return () => {
      window.removeEventListener("ea-categories-changed", onCategoryChanged);
    };
  }, []);

  const navigateWithMonth = useCallback(
    (nextMonth: string) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("month", nextMonth);
      router.push(`${pathname}?${params.toString()}`);
    },
    [pathname, router, searchParams],
  );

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

  const initials =
    user.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "EA";

  const showMonthSwitcher = pathname !== "/settings";

  return (
    <div className="min-h-dvh pb-24 md:flex md:pb-0">
      <a
        href="#main-content"
        className="visually-hidden fixed top-3 left-3 z-50 rounded-[10px] px-4 py-2 text-sm font-semibold"
        style={{
          backgroundColor: "var(--brand)",
          color: "var(--brand-on-fill)",
        }}
      >
        Lewati ke konten utama
      </a>

      {/* Desktop >=1024px & Tablet 768px-1023px Sidebar */}
      <aside
        className="hidden md:sticky md:top-0 md:flex md:h-dvh md:w-[76px] lg:w-[240px] md:shrink-0 md:flex-col md:justify-between md:border-e md:p-3 lg:p-4"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
        }}
      >
        <div className="space-y-6">
          <Link
            href={activeMonth ? `/?month=${activeMonth}` : "/"}
            className="flex items-center gap-3 rounded-xl px-1.5 py-1"
            aria-label="Expense AI Dashboard"
          >
            <div
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-bold"
              style={{
                backgroundColor: "var(--brand)",
                color: "var(--brand-on-fill)",
              }}
            >
              Rp
            </div>
            <div className="hidden min-w-0 lg:block">
              <p className="font-heading truncate text-base font-bold tracking-tight">
                Expense AI
              </p>
              <p
                className="truncate text-[11px]"
                style={{ color: "var(--text-secondary)" }}
              >
                Keuangan Pribadi
              </p>
            </div>
          </Link>

          <nav aria-label="Menu utama" className="space-y-1.5">
            {NAV_ITEMS.map(({ href, label, Icon }) => {
              const active =
                href === "/" ? pathname === "/" : pathname.startsWith(href);
              const targetHref =
                href === "/settings" ? href : `${href}?month=${activeMonth}`;

              return (
                <Link
                  key={href}
                  href={targetHref}
                  aria-current={active ? "page" : undefined}
                  aria-label={label}
                  className="relative flex min-h-11 items-center gap-3 rounded-[10px] px-3 text-sm transition-colors"
                  style={{
                    backgroundColor: active ? "var(--brand-tint)" : "transparent",
                    color: active ? "var(--text)" : "var(--text-secondary)",
                    fontWeight: active ? 700 : 500,
                  }}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-2 inset-inline-start-0 w-1 rounded-full"
                      style={{ backgroundColor: "var(--brand)" }}
                    />
                  )}
                  <Icon
                    className="h-5 w-5 shrink-0"
                    style={{
                      color: active ? "var(--brand-text)" : "currentColor",
                    }}
                    aria-hidden="true"
                  />
                  <span className="hidden lg:inline">{label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Account & Theme Footer */}
        <div
          className="space-y-3 rounded-2xl border p-2.5 lg:p-3"
          style={{
            backgroundColor: "var(--bg)",
            borderColor: "var(--border)",
          }}
        >
          <div className="flex items-center gap-2.5">
            <div
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold"
              style={{
                backgroundColor: "var(--text)",
                color: "var(--bg)",
              }}
            >
              {initials}
            </div>
            <div className="hidden min-w-0 lg:block">
              <p className="truncate text-sm font-semibold">{user.name}</p>
              <p
                className="truncate text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                {user.email ?? "Akun Pribadi"}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 lg:flex-row">
            <div className="lg:flex-1">
              <div className="hidden lg:block">
                <SidebarThemeToggle />
              </div>
              <div className="flex justify-center lg:hidden">
                <SidebarThemeToggle compact />
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Keluar dari akun"
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] border px-3 text-xs font-medium transition-colors hover:opacity-90"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
              }}
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline">Keluar</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="sticky top-0 z-20 border-b px-4 py-3 backdrop-blur-sm md:px-6"
          style={{
            backgroundColor: "color-mix(in srgb, var(--bg) 92%, transparent)",
            borderColor: "var(--border)",
          }}
        >
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-xs font-bold md:hidden"
                style={{
                  backgroundColor: "var(--brand)",
                  color: "var(--brand-on-fill)",
                }}
              >
                Rp
              </div>
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                {currentNav.pageTitle}
              </h1>
            </div>

            <div className="flex items-center gap-2.5">
              {showMonthSwitcher && (
                <div
                  className="inline-flex items-center rounded-[10px] border p-0.5"
                  style={{
                    backgroundColor: "var(--surface)",
                    borderColor: "var(--border)",
                  }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      navigateWithMonth(shiftMonthKey(activeMonth, -1))
                    }
                    aria-label="Bulan sebelumnya"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg hover:opacity-80"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="min-w-28 px-2 text-center text-xs font-semibold sm:min-w-32 sm:text-sm">
                    {formatMonthLabel(activeMonth)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      navigateWithMonth(shiftMonthKey(activeMonth, 1))
                    }
                    aria-label="Bulan berikutnya"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg hover:opacity-80"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                className="ea-btn-primary hidden min-h-11 items-center gap-2 px-4 text-sm md:inline-flex"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tambah Transaksi</span>
              </button>

              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                aria-label="Keluar dari akun"
                title="Keluar dari akun"
                className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border transition-colors hover:opacity-90 disabled:opacity-60 md:hidden"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                }}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 md:px-6 md:py-6"
        >
          {children}
        </main>
      </div>

      {/* Mobile Floating Action Button (Ink icon on Burnt Orange) */}
      <button
        type="button"
        onClick={() => setAddModalOpen(true)}
        aria-label="Tambah transaksi baru"
        className="ea-btn-primary fixed end-4 bottom-[5.25rem] z-30 flex h-14 w-14 items-center justify-center rounded-full shadow-lg md:hidden"
        style={{
          marginBottom: "env(safe-area-inset-bottom, 0px)",
        }}
      >
        <Plus className="h-6 w-6" strokeWidth={2.5} aria-hidden="true" />
      </button>

      {/* Mobile Bottom 5-Tab Bar */}
      <nav
        aria-label="Menu bawah ponsel"
        className="fixed inset-x-0 bottom-0 z-30 border-t px-1 pt-1 md:hidden"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
          paddingBottom: "max(0.5rem, env(safe-area-inset-bottom, 0px))",
        }}
      >
        <ul className="grid grid-cols-5 gap-1">
          {NAV_ITEMS.map(({ href, label, Icon }) => {
            const active =
              href === "/" ? pathname === "/" : pathname.startsWith(href);
            const targetHref =
              href === "/settings" ? href : `${href}?month=${activeMonth}`;

            return (
              <li key={href}>
                <Link
                  href={targetHref}
                  aria-current={active ? "page" : undefined}
                  className="relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[10px] px-1 py-1 text-[11px] transition-colors"
                  style={{
                    backgroundColor: active ? "var(--brand-tint)" : "transparent",
                    color: active ? "var(--text)" : "var(--text-secondary)",
                    fontWeight: active ? 700 : 500,
                  }}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 inset-x-3 h-0.5 rounded-full"
                      style={{ backgroundColor: "var(--brand)" }}
                    />
                  )}
                  <Icon
                    className="h-5 w-5"
                    style={{
                      color: active ? "var(--brand-text)" : "currentColor",
                    }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <TransactionFormDialog
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onSaved={() => {
          window.dispatchEvent(new CustomEvent(TRANSACTION_MUTATION_EVENT));
          router.refresh();
        }}
        categories={categories}
      />
    </div>
  );
}
