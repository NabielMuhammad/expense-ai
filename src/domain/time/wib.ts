/**
 * Deterministic Asia/Jakarta (WIB, fixed UTC+7) date utilities.
 * Indonesia has no Daylight Saving Time, so fixed +07:00 offset arithmetic is
 * deterministic across server locales and Docker containers.
 */

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const INDONESIAN_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

const INDONESIAN_MONTHS_FULL = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
] as const;

const INDONESIAN_DAYS = [
  "Minggu",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
] as const;

export interface WibDateParts {
  readonly year: number;
  readonly month: number; // 1..12
  readonly day: number; // 1..31
  readonly dayOfWeek: number; // 0..6 (Sunday..Saturday)
  readonly hour: number;
  readonly minute: number;
  readonly isoDate: string; // YYYY-MM-DD
  readonly monthKey: string; // YYYY-MM
}

export function getWibDateParts(date: Date = new Date()): WibDateParts {
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const dayOfWeek = shifted.getUTCDay();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();

  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");

  return {
    year,
    month,
    day,
    dayOfWeek,
    hour,
    minute,
    isoDate: `${year}-${mm}-${dd}`,
    monthKey: `${year}-${mm}`,
  };
}

/**
 * Formats a Date or YYYY-MM-DD string into "29 Okt 2026" as required by desain.md.
 */
export function formatWibShortDate(input: Date | string): string {
  let year: number;
  let month: number;
  let day: number;

  if (typeof input === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
    if (match) {
      year = Number(match[1]);
      month = Number(match[2]);
      day = Number(match[3]);
    } else {
      const parsed = getWibDateParts(new Date(input));
      year = parsed.year;
      month = parsed.month;
      day = parsed.day;
    }
  } else {
    const parts = getWibDateParts(input);
    year = parts.year;
    month = parts.month;
    day = parts.day;
  }

  const monthLabel = INDONESIAN_MONTHS_SHORT[month - 1] ?? "Jan";
  return `${day} ${monthLabel} ${year}`;
}

export function formatMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) {
    return monthKey;
  }
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const monthName = INDONESIAN_MONTHS_FULL[monthIdx] ?? match[2];
  return `${monthName} ${year}`;
}

/**
 * Injects explicit WIB date/day context into Gemini system prompt so relative
 * expressions ("tadi", "kemarin", "dua hari lalu") resolve accurately.
 */
export function buildWibDatePromptContext(date: Date = new Date()): string {
  const parts = getWibDateParts(date);
  const dayName = INDONESIAN_DAYS[parts.dayOfWeek] ?? "Senin";
  const hh = String(parts.hour).padStart(2, "0");
  const min = String(parts.minute).padStart(2, "0");
  return `Tanggal saat ini (Asia/Jakarta, WIB): ${dayName}, ${formatWibShortDate(parts.isoDate)} (${parts.isoDate}), pukul ${hh}:${min} WIB.`;
}

/**
 * Parses a strict "YYYY-MM-DD" calendar string into a UTC-midnight Date
 * matching PostgreSQL @db.Date semantics without local-TZ shift.
 */
export function parseIsoDateToUtcDate(isoDate: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) {
    throw new Error(`Format tanggal ISO tidak valid: "${isoDate}"`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));

  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() + 1 !== month ||
    utc.getUTCDate() !== day
  ) {
    throw new Error(`Tanggal kalender tidak valid: "${isoDate}"`);
  }

  return utc;
}

export function shiftWibIsoDate(isoDate: string, daysDelta: number): string {
  const utc = parseIsoDateToUtcDate(isoDate);
  utc.setUTCDate(utc.getUTCDate() + daysDelta);
  return utc.toISOString().slice(0, 10);
}

/**
 * Returns Monday (Senin) of the ISO week containing `isoDate` as "YYYY-MM-DD".
 */
export function getWibWeekStartIsoDate(isoDate: string): string {
  const utc = parseIsoDateToUtcDate(isoDate);
  const dayOfWeek = utc.getUTCDay();
  const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  return shiftWibIsoDate(isoDate, -diffToMonday);
}

/**
 * Returns inclusive { startIso, endIso } for a given "YYYY-MM" month key.
 */
export function getWibMonthDateRange(monthKey: string): {
  readonly startIso: string;
  readonly endIso: string;
} {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) {
    throw new Error(`Format monthKey tidak valid: "${monthKey}"`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error(`Bulan tidak valid pada monthKey: "${monthKey}"`);
  }

  const startIso = `${match[1]}-${match[2]}-01`;
  const lastDayUtc = new Date(Date.UTC(year, month, 0));
  const endIso = lastDayUtc.toISOString().slice(0, 10);

  return { startIso, endIso };
}

export function shiftMonthKey(monthKey: string, monthsDelta: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) {
    return getWibDateParts().monthKey;
  }

  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1 + monthsDelta;
  const shifted = new Date(Date.UTC(year, monthIndex, 1));
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function isValidMonthKey(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  const match = /^(\d{4})-(\d{2})$/.exec(raw.trim());
  if (!match) return false;
  const m = Number(match[2]);
  return m >= 1 && m <= 12;
}

/**
 * Parses user-typed dates in "YYYY-MM-DD", "DD/MM/YYYY", or "DD-MM-YYYY" format.
 * Returns normalized "YYYY-MM-DD" or null if invalid.
 */
export function parseFlexibleDateInput(raw: string): string | null {
  const trimmed = raw.trim();

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const candidate = `${isoMatch[1]}-${isoMatch[2]!.padStart(2, "0")}-${isoMatch[3]!.padStart(2, "0")}`;
    try {
      parseIsoDateToUtcDate(candidate);
      return candidate;
    } catch {
      return null;
    }
  }

  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const candidate = `${dmyMatch[3]}-${dmyMatch[2]!.padStart(2, "0")}-${dmyMatch[1]!.padStart(2, "0")}`;
    try {
      parseIsoDateToUtcDate(candidate);
      return candidate;
    } catch {
      return null;
    }
  }

  return null;
}
