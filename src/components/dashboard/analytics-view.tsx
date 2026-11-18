"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Sparkles,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Pie,
  PieChart,
  Rectangle,
  ReferenceLine,
  ResponsiveContainer,
  Sector,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
  type PieSectorShapeProps,
} from "recharts";
import type { AnalyticsPayload } from "@/application/dashboard/dashboard-types";
import { getCategoryVisualPalette } from "@/domain/categories/category-colors";
import { formatIdr } from "@/domain/money/idr";
import { isValidMonthKey } from "@/domain/time/wib";
import { apiJson } from "@/lib/api-client";
import { TRANSACTION_MUTATION_EVENT } from "@/components/layout/app-shell";
import { useIsClient } from "@/components/theme/theme-controller";
import { PwaStatusBanners } from "@/components/ui/pwa-banners";
import {
  DashboardSkeleton,
  EmptyExpenseState,
  ErrorRetryCard,
} from "@/components/ui/states";

type AnalyticsTab = "DAILY" | "MONTHLY" | "REPORT";

interface AnalyticsViewProps {
  readonly initialData: AnalyticsPayload;
  readonly initialMonthKey: string;
}

function formatCompactRupiah(val: number): string {
  if (val >= 1_000_000) {
    const m = val / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1).replace(".", ",")}jt`;
  }
  if (val >= 1_000) {
    return `${Math.round(val / 1_000)}rb`;
  }
  return String(val);
}

interface CustomTooltipPayloadItem {
  readonly payload?: {
    readonly label?: string;
    readonly monthKey?: string;
    readonly amount?: number;
    readonly isHighest?: boolean;
    readonly categoryName?: string;
    readonly categoryIcon?: string;
    readonly totalSpent?: number;
    readonly sharePct?: number;
  };
}

function TrendTooltip({
  active,
  payload,
}: {
  readonly active?: boolean;
  readonly payload?: readonly CustomTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item || typeof item.amount !== "number") return null;

  return (
    <div
      className="rounded-xl border px-3 py-2 text-xs shadow-md"
      style={{
        backgroundColor: "var(--surface)",
        borderColor: "var(--border)",
        color: "var(--text)",
      }}
    >
      <p className="font-semibold">{item.label ?? item.monthKey}</p>
      <p className="tabular-money mt-0.5 text-sm font-bold">
        {formatIdr(item.amount)}
      </p>
      {item.isHighest && (
        <p
          className="mt-0.5 text-[11px] font-semibold"
          style={{ color: "var(--brand-text)" }}
        >
          Pengeluaran tertinggi
        </p>
      )}
    </div>
  );
}

function DonutTooltip({
  active,
  payload,
}: {
  readonly active?: boolean;
  readonly payload?: readonly CustomTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item || typeof item.totalSpent !== "number") return null;

  return (
    <div
      className="rounded-xl border px-3 py-2 text-xs shadow-md"
      style={{
        backgroundColor: "var(--surface)",
        borderColor: "var(--border)",
        color: "var(--text)",
      }}
    >
      <p className="font-semibold">
        {item.categoryIcon} {item.categoryName}
      </p>
      <p className="tabular-money mt-0.5 text-sm font-bold">
        {formatIdr(item.totalSpent)} ({item.sharePct}%)
      </p>
    </div>
  );
}

export function AnalyticsView({
  initialData,
  initialMonthKey,
}: AnalyticsViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isClient = useIsClient();

  const monthParam = searchParams.get("month");
  const activeMonth = isValidMonthKey(monthParam) ? monthParam : initialMonthKey;

  const [data, setData] = useState<AnalyticsPayload>(initialData);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offlineCached, setOfflineCached] = useState(false);
  const [activeTab, setActiveTab] = useState<AnalyticsTab>("DAILY");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null,
  );

  const fetchAnalytics = useCallback(
    async (monthKey: string, silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      setErrorMsg(null);
      const res = await apiJson<AnalyticsPayload>(
        `/api/analytics?month=${encodeURIComponent(monthKey)}`,
      );
      setLoading(false);

      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok || !res.data) {
        setErrorMsg(res.error ?? "Gagal memuat data analitik.");
        return;
      }

      setData(res.data);
      setOfflineCached(res.offlineCached);
    },
    [router],
  );

  useEffect(() => {
    const onMutation = () => {
      void fetchAnalytics(activeMonth, true);
    };
    window.addEventListener(TRANSACTION_MUTATION_EVENT, onMutation);
    return () => {
      window.removeEventListener(TRANSACTION_MUTATION_EVENT, onMutation);
    };
  }, [activeMonth, fetchAnalytics]);

  const trendSeries = useMemo(
    () =>
      activeTab === "DAILY"
        ? data.dailySeries.map((pt) => ({
            tickLabel: pt.dayNumber,
            label: pt.label,
            amount: pt.amount,
            isHighest: pt.isHighest,
          }))
        : data.monthlySeries.map((pt) => ({
            tickLabel: pt.label,
            label: pt.monthKey,
            amount: pt.amount,
            isHighest: pt.isHighest,
          })),
    [activeTab, data.dailySeries, data.monthlySeries],
  );

  const positiveCategories = useMemo(
    () => data.categoryBreakdown.filter((item) => item.totalSpent > 0),
    [data.categoryBreakdown],
  );

  const selectedCategoryEntry = useMemo(
    () =>
      selectedCategoryId
        ? (data.categoryBreakdown.find((c) => c.categoryId === selectedCategoryId) ??
          null)
        : null,
    [data.categoryBreakdown, selectedCategoryId],
  );

  const filteredBreakdownRows = useMemo(
    () =>
      selectedCategoryId
        ? data.categoryBreakdown.filter((c) => c.categoryId === selectedCategoryId)
        : data.categoryBreakdown,
    [data.categoryBreakdown, selectedCategoryId],
  );

  const monthlyTrendAverage = useMemo(() => {
    if (data.monthlySeries.length === 0) return 0;
    const sum = data.monthlySeries.reduce((acc, p) => acc + p.amount, 0);
    return Math.round(sum / data.monthlySeries.length);
  }, [data.monthlySeries]);

  const renderTrendBarShape = useCallback((props: BarShapeProps) => {
    const payload = props.payload as { isHighest?: boolean } | undefined;
    const isHighest = Boolean(payload?.isHighest);
    return (
      <Rectangle
        x={props.x}
        y={props.y}
        width={props.width}
        height={Math.max(0, props.height)}
        radius={[6, 6, 0, 0]}
        fill={isHighest ? "#D9541E" : "var(--chart-bar-ink)"}
      />
    );
  }, []);

  const renderCategorySlice = useCallback(
    (props: PieSectorShapeProps) => {
      const payload = props.payload as
        | { categoryId?: string; colorToken?: string }
        | undefined;
      const palette = getCategoryVisualPalette(payload?.colorToken);
      const dimmed =
        selectedCategoryId !== null && payload?.categoryId !== selectedCategoryId;

      return (
        <Sector
          cx={props.cx}
          cy={props.cy}
          innerRadius={props.innerRadius}
          outerRadius={props.outerRadius}
          startAngle={props.startAngle}
          endAngle={props.endAngle}
          cornerRadius={props.cornerRadius}
          fill={palette.chartColor}
          fillOpacity={dimmed ? 0.25 : 1}
        />
      );
    },
    [selectedCategoryId],
  );

  const tabs: ReadonlyArray<{ id: AnalyticsTab; label: string }> = [
    { id: "DAILY", label: "Harian" },
    { id: "MONTHLY", label: "Bulanan" },
    { id: "REPORT", label: "Laporan Bulanan" },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setActiveTab(tabs[(idx + 1) % tabs.length]!.id);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setActiveTab(tabs[(idx - 1 + tabs.length) % tabs.length]!.id);
    }
  };

  if (loading) {
    return <DashboardSkeleton rows={4} />;
  }

  if (errorMsg) {
    return (
      <ErrorRetryCard
        message={errorMsg}
        onRetry={() => {
          void fetchAnalytics(activeMonth);
        }}
      />
    );
  }

  return (
    <div className="space-y-5">
      <PwaStatusBanners offlineCached={offlineCached} />

      {/* Segmented Tabs Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Mode tampilan analitik"
          className="inline-flex flex-wrap rounded-[12px] border p-1"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          {tabs.map((tab, idx) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`analytics-tab-${tab.id}`}
                role="tab"
                type="button"
                aria-selected={selected}
                aria-controls={`analytics-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className="min-h-10 rounded-[9px] px-4 text-xs font-semibold transition-colors sm:text-sm"
                style={{
                  backgroundColor: selected ? "var(--brand)" : "transparent",
                  color: selected ? "var(--brand-on-fill)" : "var(--text-secondary)",
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <p className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
          Hanya transaksi berstatus terkonfirmasi (CONFIRMED)
        </p>
      </div>

      {/* Tab Panel: Harian & Bulanan */}
      {activeTab !== "REPORT" ? (
        <div
          id={`analytics-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`analytics-tab-${activeTab}`}
          className="space-y-5"
        >
          {/* Trend Chart Card */}
          <section className="ea-card p-5">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">
                  {activeTab === "DAILY"
                    ? `Tren Pengeluaran Harian — ${data.monthLabel}`
                    : "Tren Pengeluaran 6 Bulan Terakhir"}
                </h2>
                <p
                  className="mt-0.5 text-xs"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {activeTab === "DAILY"
                    ? `Rata-rata harian ${formatIdr(data.dailyAverage)}${
                        data.highestDay
                          ? ` · Puncak ${data.highestDay.label} (${formatIdr(data.highestDay.amount)})`
                          : ""
                      }`
                    : `Rata-rata 6 bulan ${formatIdr(monthlyTrendAverage)}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ backgroundColor: "var(--chart-bar-ink)" }}
                  />
                  <span>Normal</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ backgroundColor: "#D9541E" }}
                  />
                  <span>Tertinggi</span>
                </span>
              </div>
            </div>

            {data.transactionCount === 0 && activeTab === "DAILY" ? (
              <EmptyExpenseState
                title={`Belum ada pengeluaran tercatat pada ${data.monthLabel}`}
                description="Grafik harian akan muncul otomatis setelah transaksi pertama tercatat."
              />
            ) : (
              <figure aria-label="Grafik batang tren pengeluaran">
                <div className="h-[300px] w-full">
                  {isClient ? (
                    <ResponsiveContainer
                      width="100%"
                      height={300}
                      initialDimension={{ width: 560, height: 300 }}
                    >
                      <BarChart
                        data={trendSeries}
                        margin={{ top: 12, right: 8, left: 0, bottom: 4 }}
                      >
                        <CartesianGrid
                          stroke="var(--chart-grid)"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="tickLabel"
                          tick={{ fill: "var(--text-secondary)", fontSize: 11 }}
                          axisLine={{ stroke: "var(--border)" }}
                          tickLine={false}
                          interval={activeTab === "DAILY" ? 2 : 0}
                        />
                        <YAxis
                          tickFormatter={formatCompactRupiah}
                          tick={{ fill: "var(--text-secondary)", fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                          width={46}
                        />
                        <Tooltip
                          content={<TrendTooltip />}
                          cursor={{ fill: "var(--brand-tint)", opacity: 0.45 }}
                        />
                        {(activeTab === "DAILY"
                          ? data.dailyAverage
                          : monthlyTrendAverage) > 0 && (
                          <ReferenceLine
                            y={
                              activeTab === "DAILY"
                                ? data.dailyAverage
                                : monthlyTrendAverage
                            }
                            stroke="var(--chart-avg)"
                            strokeDasharray="5 5"
                          />
                        )}
                        <Bar
                          dataKey="amount"
                          shape={renderTrendBarShape}
                          isAnimationActive={false}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div
                      className="h-full w-full animate-pulse rounded-xl"
                      style={{ backgroundColor: "var(--surface-muted)" }}
                    />
                  )}
                </div>
                <figcaption className="visually-hidden">
                  Grafik batang pengeluaran{" "}
                  {activeTab === "DAILY" ? "harian" : "6 bulan terakhir"}.
                  Rincian angka tersedia pada tabel di bawah.
                </figcaption>
              </figure>
            )}
          </section>

          {/* Donut + MoM Comparison */}
          <div className="grid gap-5 lg:grid-cols-12">
            {/* Category Donut & Clickable Legend */}
            <section
              aria-labelledby="category-donut-heading"
              className="ea-card p-5 lg:col-span-5"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 id="category-donut-heading" className="text-base font-bold">
                  Proporsi Kategori
                </h2>
                {selectedCategoryId && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId(null)}
                    className="text-xs font-semibold hover:underline"
                    style={{ color: "var(--brand-text)" }}
                  >
                    Tampilkan semua
                  </button>
                )}
              </div>

              {positiveCategories.length === 0 ? (
                <p
                  className="py-12 text-center text-sm"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Belum ada distribusi kategori bulan ini.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="relative h-[240px] w-full">
                    {isClient && (
                      <ResponsiveContainer
                        width="100%"
                        height={240}
                        initialDimension={{ width: 280, height: 240 }}
                      >
                        <PieChart>
                          <Tooltip content={<DonutTooltip />} />
                          <Pie
                            data={positiveCategories}
                            dataKey="totalSpent"
                            nameKey="categoryName"
                            innerRadius={64}
                            outerRadius={98}
                            paddingAngle={2}
                            cornerRadius={4}
                            shape={renderCategorySlice}
                            isAnimationActive={false}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    )}
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span
                        className="text-[11px] font-medium"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {selectedCategoryEntry
                          ? selectedCategoryEntry.categoryName
                          : "Total"}
                      </span>
                      <span className="tabular-money text-sm font-bold">
                        {formatIdr(
                          selectedCategoryEntry
                            ? selectedCategoryEntry.totalSpent
                            : data.monthlyTotal,
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Interactive Legend Filter */}
                  <ul className="space-y-1.5">
                    {positiveCategories.map((cat) => {
                      const palette = getCategoryVisualPalette(cat.colorToken);
                      const isSelected = selectedCategoryId === cat.categoryId;
                      return (
                        <li key={cat.categoryId}>
                          <button
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() =>
                              setSelectedCategoryId((prev) =>
                                prev === cat.categoryId ? null : cat.categoryId,
                              )
                            }
                            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs transition-colors"
                            style={{
                              borderColor: isSelected
                                ? "var(--brand)"
                                : "var(--border)",
                              backgroundColor: isSelected
                                ? "var(--brand-tint)"
                                : "var(--bg)",
                            }}
                          >
                            <span className="flex min-w-0 items-center gap-2 font-semibold">
                              <span
                                aria-hidden="true"
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: palette.chartColor }}
                              />
                              <span aria-hidden="true">{cat.categoryIcon}</span>
                              <span className="truncate">{cat.categoryName}</span>
                            </span>
                            <span className="tabular-money shrink-0 font-bold">
                              {formatIdr(cat.totalSpent)}{" "}
                              <span
                                className="font-normal"
                                style={{ color: "var(--text-secondary)" }}
                              >
                                ({cat.sharePct}%)
                              </span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>

            {/* Month-over-Month Comparison Semantic Table */}
            <section
              aria-labelledby="mom-comparison-heading"
              className="ea-card flex flex-col p-5 lg:col-span-7"
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 id="mom-comparison-heading" className="text-base font-bold">
                    Perbandingan vs {data.prevMonthLabel}
                  </h2>
                  <p
                    className="text-xs"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Klik kategori pada legenda donat untuk memfilter baris tabel.
                  </p>
                </div>
                {data.momChangePct !== null && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
                    style={{
                      backgroundColor:
                        data.momChangePct <= 0
                          ? "var(--status-safe-tint)"
                          : "var(--status-danger-tint)",
                      color:
                        data.momChangePct <= 0
                          ? "var(--status-safe-text)"
                          : "var(--status-danger-text)",
                    }}
                  >
                    {data.momChangePct <= 0 ? (
                      <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span className="tabular-money">
                      Total {data.momChangePct > 0 ? "+" : ""}
                      {Math.abs(data.momChangePct).toFixed(1).replace(".", ",")}%
                    </span>
                  </span>
                )}
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-labelledby="analytics-mom-caption"
                className="ea-table-region flex-1"
              >
                <table className="w-full text-sm">
                  <caption id="analytics-mom-caption" className="visually-hidden">
                    Tabel perbandingan pengeluaran per kategori bulan ini terhadap bulan lalu
                  </caption>
                  <thead>
                    <tr
                      className="border-b text-xs font-semibold uppercase tracking-wide"
                      style={{
                        borderColor: "var(--border)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      <th scope="col" className="px-3 py-2.5 text-start">
                        Kategori
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-end">
                        Bulan Ini
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-end">
                        Bulan Lalu
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-end">
                        Perubahan
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBreakdownRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="px-3 py-8 text-center text-xs"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          Belum ada data perbandingan kategori pada periode ini.
                        </td>
                      </tr>
                    ) : (
                      filteredBreakdownRows.map((row) => (
                        <tr
                          key={row.categoryId}
                          className="border-b last:border-b-0"
                          style={{ borderColor: "var(--border)" }}
                        >
                          <th scope="row" className="px-3 py-2.5 text-start font-semibold">
                            <span className="flex items-center gap-2">
                              <span aria-hidden="true">{row.categoryIcon}</span>
                              <span>{row.categoryName}</span>
                            </span>
                          </th>
                          <td className="tabular-money px-3 py-2.5 text-end font-semibold">
                            {formatIdr(row.totalSpent)}
                          </td>
                          <td
                            className="tabular-money px-3 py-2.5 text-end"
                            style={{ color: "var(--text-secondary)" }}
                          >
                            {formatIdr(row.previousSpent)}
                          </td>
                          <td className="px-3 py-2.5 text-end">
                            {row.momChangePct === null ? (
                              <span
                                className="text-xs font-medium"
                                style={{ color: "var(--text-secondary)" }}
                              >
                                Baru
                              </span>
                            ) : row.momChangePct === 0 ? (
                              <span
                                className="text-xs font-medium"
                                style={{ color: "var(--text-secondary)" }}
                              >
                                Stabil
                              </span>
                            ) : (
                              <span
                                className="tabular-money inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold"
                                style={{
                                  backgroundColor:
                                    row.momChangePct <= 0
                                      ? "var(--status-safe-tint)"
                                      : "var(--status-danger-tint)",
                                  color:
                                    row.momChangePct <= 0
                                      ? "var(--status-safe-text)"
                                      : "var(--status-danger-text)",
                                }}
                              >
                                <span aria-hidden="true">
                                  {row.momChangePct > 0 ? "↑" : "↓"}
                                </span>
                                <span>
                                  {Math.abs(row.momChangePct)
                                    .toFixed(1)
                                    .replace(".", ",")}
                                  %
                                </span>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      ) : (
        /* Tab Panel: Laporan Bulanan */
        <div
          id="analytics-panel-REPORT"
          role="tabpanel"
          aria-labelledby="analytics-tab-REPORT"
          className="space-y-5"
        >
          <section className="ea-card p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold">
                  Laporan Bulanan — {data.monthLabel}
                </h2>
                <p
                  className="mt-1 text-sm"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Ringkasan berbasis angka terkonfirmasi pada zona waktu WIB.
                </p>
              </div>
              <Link
                href="/settings"
                className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold hover:underline"
                style={{ color: "var(--brand-text)" }}
              >
                <span>Atur jadwal laporan tgl 1</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-3">
              <div
                className="rounded-2xl border p-4"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--bg)",
                }}
              >
                <p
                  className="text-xs font-semibold"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Total Bulan Ini
                </p>
                <p className="tabular-money mt-1.5 text-2xl font-bold">
                  {formatIdr(data.monthlyTotal)}
                </p>
                <p
                  className="mt-1 text-xs"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {data.transactionCount} transaksi · vs{" "}
                  {formatIdr(data.previousMonthTotal)} ({data.prevMonthLabel})
                </p>
              </div>

              <div
                className="rounded-2xl border p-4"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--bg)",
                }}
              >
                <p
                  className="text-xs font-semibold"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Rata-Rata Harian
                </p>
                <p className="tabular-money mt-1.5 text-2xl font-bold">
                  {formatIdr(data.dailyAverage)}
                </p>
                <p
                  className="mt-1 text-xs"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Dihitung dari hari aktif periode ini
                </p>
              </div>

              <div
                className="rounded-2xl border p-4"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--bg)",
                }}
              >
                <p
                  className="text-xs font-semibold"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Hari Pengeluaran Tertinggi
                </p>
                {data.highestDay ? (
                  <>
                    <p
                      className="tabular-money mt-1.5 text-2xl font-bold"
                      style={{ color: "var(--brand-text)" }}
                    >
                      {formatIdr(data.highestDay.amount)}
                    </p>
                    <p
                      className="mt-1 text-xs"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      Pada {data.highestDay.label}
                    </p>
                  </>
                ) : (
                  <p
                    className="mt-1.5 text-base font-semibold"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    Belum ada data
                  </p>
                )}
              </div>
            </div>
          </section>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Top 3 Categories Card */}
            <section className="ea-card p-5 lg:col-span-5">
              <h3 className="mb-3 text-base font-bold">3 Kategori Terbesar</h3>
              {positiveCategories.length === 0 ? (
                <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                  Belum ada kategori yang tercatat bulan ini.
                </p>
              ) : (
                <ol className="space-y-3">
                  {positiveCategories.slice(0, 3).map((cat, index) => (
                    <li
                      key={cat.categoryId}
                      className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm"
                      style={{
                        borderColor: "var(--border)",
                        backgroundColor: "var(--bg)",
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-2 font-semibold">
                        <span
                          className="tabular-money text-xs font-bold"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          #{index + 1}
                        </span>
                        <span aria-hidden="true">{cat.categoryIcon}</span>
                        <span className="truncate">{cat.categoryName}</span>
                      </span>
                      <span className="tabular-money shrink-0 font-bold">
                        {formatIdr(cat.totalSpent)} ({cat.sharePct}%)
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {/* ✨ Insight AI Card */}
            <section className="ea-card p-5 lg:col-span-7">
              <div className="mb-3 flex items-center gap-2">
                <Sparkles
                  className="h-4 w-4"
                  style={{ color: "var(--brand-text)" }}
                  aria-hidden="true"
                />
                <h3 className="text-base font-bold">Insight AI</h3>
              </div>
              <ul className="space-y-2.5">
                {data.insights.map((bullet, idx) => (
                  <li
                    key={idx}
                    className="rounded-xl border px-4 py-3 text-sm leading-relaxed"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--bg)",
                    }}
                  >
                    {bullet}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
