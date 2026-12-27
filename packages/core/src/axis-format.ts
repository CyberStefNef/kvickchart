import { SI_PREFIX_EXPONENTS } from "./si-prefix.ts";
import type { AxisLocale, NormalizedAxisDefinition } from "./types.ts";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 28 * DAY;
const YEAR = 365 * DAY;

/** Locale and neighbouring tick context used by the DOM axis formatters. */
export type KvickChartAxisValueFormatOptions = {
  /** Axis domain used to resolve one stable prefix for every displayed value. */
  readonly domain?: readonly [number, number];
  readonly locale?: AxisLocale;
  readonly ticks?: readonly number[];
};

const SI_EXPONENT_PREFIXES = new Map(
  Object.entries(SI_PREFIX_EXPONENTS).map(([prefix, exponent]) => [exponent, prefix]),
);

/**
 * Formats one numeric or temporal tick and returns an em dash when formatting fails.
 */
export function formatAxisTickValue(
  value: number,
  axis: NormalizedAxisDefinition,
  options: KvickChartAxisValueFormatOptions = {},
): string {
  const values = options.ticks ?? [value];
  const index = values.indexOf(value);
  if (index >= 0) {
    return formatAxisTickValues(values, axis, options)[index] ?? "—";
  }
  return (
    formatAxisTickValues([...values, value], axis, options)[values.length] ??
    "—"
  );
}

/**
 * Formats a complete tick set, using spacing to choose useful time precision and
 * disambiguating repeated wall times around daylight-saving transitions.
 */
export function formatAxisTickValues(
  values: readonly number[],
  axis: NormalizedAxisDefinition,
  options: Omit<KvickChartAxisValueFormatOptions, "ticks"> = {},
): readonly string[] {
  if (axis.type === "category") return values.map((value) => categoryLabel(axis, value));
  const locale = resolveLocale(options.locale ?? axis.format.locale);
  try {
    if (axis.type !== "time") {
      const scale = resolveNumberScale(axis, options.domain ?? values);
      const scaled = values.map((value) => value / scale.factor);
      const digits = tickFractionDigits(scaled, axis);
      return scaled.map((value) =>
        Number.isFinite(value)
          ? formatNumber(value, locale, axis, Math.max(digits, Math.abs(value) >= 10 ? 1 : 2))
          : "—",
      );
    }

    const dateTimeOptions = tickDateTimeOptions(
      tickStep(values),
      axis.format.timeZone ?? "UTC",
    );
    const formatter = cachedDateTimeFormat(locale, dateTimeOptions);
    const labels = values.map((value) =>
      Number.isFinite(value) ? formatter.format(value) : "—",
    );
    disambiguateWallTimes(values, labels, locale, dateTimeOptions);
    return labels;
  } catch {
    return values.map(() => "—");
  }
}

/** Formats a value for tooltips and inspection UI with more detail than an axis tick. */
export function formatAxisDetailValue(
  value: number,
  axis: NormalizedAxisDefinition | undefined,
  options: KvickChartAxisValueFormatOptions = {},
): string {
  if (!Number.isFinite(value)) {
    return "—";
  }
  if (axis?.type === "category") return categoryLabel(axis, value);
  const locale = resolveLocale(options.locale ?? axis?.format.locale);
  if (axis?.type === "time") {
    try {
      return cachedDateTimeFormat(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: axis.format.timeZone ?? "UTC",
        timeZoneName: "short",
      }).format(value === 0 ? 0 : value);
    } catch {
      return "—";
    }
  }

  const references = options.domain ?? options.ticks ?? [value];
  const scale = resolveNumberScale(axis, references);
  const scaled = value / scale.factor;
  const formatted = formatNumber(scaled, locale, axis, detailFractionDigits(scaled, references, scale.factor));
  const unit = axis?.unit ? `${scale.prefix}${axis.unit}` : undefined;
  return unit ? `${formatted}\u00a0${unit}` : formatted;
}

/** Returns the unit displayed after applying the axis's resolved SI prefix. */
export function formatAxisUnit(
  axis: NormalizedAxisDefinition | undefined,
  options: KvickChartAxisValueFormatOptions = {},
): string | undefined {
  if (!axis?.unit) {
    return undefined;
  }
  const references = options.domain ?? options.ticks ?? [];
  const scale = resolveNumberScale(axis, references);
  return `${scale.prefix}${axis.unit}`;
}

function formatNumber(
  value: number,
  locale: string | string[] | undefined,
  axis: NormalizedAxisDefinition | undefined,
  digits: number,
): string {
  const maximumFractionDigits = axis?.format.maximumFractionDigits ?? digits;
  return cachedNumberFormat(locale, { maximumFractionDigits, ...(axis?.format.notation === "percent" ? { style: "percent" } : {}) }).format(value === 0 ? 0 : value);
}

/** Older engines accept no more. */
const MAXIMUM_FRACTION_DIGITS = 20;

/** The digits that keep neighboring ticks apart, and each label close to the place of its tick. */
function tickFractionDigits(values: readonly number[], axis: NormalizedAxisDefinition): number {
  const factor = axis.format.notation === "percent" ? 100 : 1;
  const finite = values.filter(Number.isFinite);
  const step = tickStep(finite) ?? Math.abs(finite[0] ?? 0);
  let digits = 0;
  for (const value of finite) {
    // The distances between the ticks of a log axis grow with their values.
    const size = axis.scale.type === "log" ? Math.min(step, Math.abs(value)) : step;
    while (digits < MAXIMUM_FRACTION_DIGITS) {
      const scaled = value * factor * 10 ** digits;
      if (Math.abs(scaled - Math.round(scaled)) <= (size * factor * 10 ** digits) / 20) break;
      digits += 1;
    }
  }
  return digits;
}

/** Two digits, and more where a value or the range around it is too small for them. */
function detailFractionDigits(value: number, references: readonly number[], factor: number): number {
  const finite = references.filter(Number.isFinite);
  const span = finite.length ? (Math.max(...finite) - Math.min(...finite)) / factor : 0;
  // Without a range nothing tells a small value from the rounding error of a calculation.
  const [size, most] = span > 0 ? [span, MAXIMUM_FRACTION_DIGITS] : [Math.abs(value), 8];
  return size > 0 ? Math.min(most, Math.max(2, 1 - Math.floor(Math.log10(size)))) : 2;
}

function resolveNumberScale(
  axis: NormalizedAxisDefinition | undefined,
  references: readonly number[],
): { readonly factor: number; readonly prefix: string } {
  if (axis?.type === "time" || axis?.format.notation !== "si") {
    return { factor: 1, prefix: "" };
  }

  const configuredPrefix = axis.format.siPrefix ?? "auto";
  const exponent =
    configuredPrefix === "auto"
      ? automaticSiExponent(references)
      : SI_PREFIX_EXPONENTS[configuredPrefix];
  return {
    factor: 10 ** exponent,
    prefix: SI_EXPONENT_PREFIXES.get(exponent) ?? "",
  };
}

function automaticSiExponent(references: readonly number[]): number {
  let magnitude = 0;
  for (const value of references) {
    if (Number.isFinite(value)) {
      magnitude = Math.max(magnitude, Math.abs(value));
    }
  }
  if (magnitude === 0) {
    return 0;
  }
  const exponent = Math.floor(Math.log10(magnitude) / 3) * 3;
  return Math.max(-24, Math.min(24, exponent));
}

function tickDateTimeOptions(
  step: number | undefined,
  timeZone: string,
): Intl.DateTimeFormatOptions {
  if (step !== undefined && step < SECOND) {
    return {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      fractionalSecondDigits: 3,
      timeZone,
    } as Intl.DateTimeFormatOptions;
  }
  if (step !== undefined && step < MINUTE) {
    return {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZone,
    };
  }
  if (step === undefined || step < DAY) {
    return {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone,
    };
  }
  if (step < MONTH) {
    return {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone,
    };
  }
  if (step < YEAR) {
    return {
      year: "numeric",
      month: "short",
      timeZone,
    };
  }
  return {
    year: "numeric",
    timeZone,
  };
}

function tickStep(ticks: readonly number[]): number | undefined {
  let step = Number.POSITIVE_INFINITY;
  for (let index = 1; index < ticks.length; index += 1) {
    const difference = Math.abs(ticks[index] - ticks[index - 1]);
    if (difference > 0 && Number.isFinite(difference)) {
      step = Math.min(step, difference);
    }
  }
  return Number.isFinite(step) ? step : undefined;
}

function disambiguateWallTimes(
  values: readonly number[],
  labels: string[],
  locale: string | string[] | undefined,
  dateTimeOptions: Intl.DateTimeFormatOptions,
): void {
  const timeZone = dateTimeOptions.timeZone ?? "UTC";
  const wallTimeFormatter = cachedDateTimeFormat("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone,
  });
  const zonedFormatter = cachedDateTimeFormat(locale, {
    ...dateTimeOptions,
    timeZoneName: "short",
  });
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (
      !Number.isFinite(value) ||
      !isAmbiguousWallTime(value, timeZone, wallTimeFormatter)
    ) {
      continue;
    }
    labels[index] = zonedFormatter.format(value);
  }
}

/**
 * Constructing an `Intl.DateTimeFormat` is expensive relative to formatting
 * with one, and a chart re-formats the same axis configuration on every tick
 * response. Instances are immutable, so they are reused by configuration.
 */
const FORMATTER_CACHE_CEILING = 128;
const dateTimeFormatCache = new Map<string, Intl.DateTimeFormat>();
const numberFormatCache = new Map<string, Intl.NumberFormat>();

function cachedDateTimeFormat(
  locale: string | string[] | undefined,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${Array.isArray(locale) ? locale.join(",") : (locale ?? "")}|${JSON.stringify(options)}`;
  const cached = dateTimeFormatCache.get(key);
  if (cached) {
    return cached;
  }
  const formatter = new Intl.DateTimeFormat(locale, options);
  if (dateTimeFormatCache.size >= FORMATTER_CACHE_CEILING) dateTimeFormatCache.clear();
  dateTimeFormatCache.set(key, formatter);
  return formatter;
}

function cachedNumberFormat(
  locale: string | string[] | undefined,
  options: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  const key = `${Array.isArray(locale) ? locale.join(",") : (locale ?? "")}|${JSON.stringify(options)}`;
  const cached = numberFormatCache.get(key);
  if (cached) return cached;
  const formatter = new Intl.NumberFormat(locale, options);
  if (numberFormatCache.size >= FORMATTER_CACHE_CEILING) numberFormatCache.clear();
  numberFormatCache.set(key, formatter);
  return formatter;
}

type WallTimeInfo = {
  readonly localMilliseconds: number;
  readonly offsetMinutes: number;
};

function isAmbiguousWallTime(
  value: number,
  timeZone: string,
  formatter: Intl.DateTimeFormat,
): boolean {
  const current = readCachedWallTimeInfo(value, timeZone, formatter);
  if (!current) {
    return false;
  }

  const nearbyOffsets = new Set<number>();
  for (let hourDelta = -4; hourDelta <= 4; hourDelta += 1) {
    const nearby = readCachedWallTimeInfo(
      value + hourDelta * HOUR,
      timeZone,
      formatter,
    );
    if (nearby) {
      nearbyOffsets.add(nearby.offsetMinutes);
    }
  }
  for (const offsetMinutes of nearbyOffsets) {
    if (offsetMinutes === current.offsetMinutes) {
      continue;
    }
    const candidateValue = current.localMilliseconds - offsetMinutes * MINUTE;
    const candidate = readCachedWallTimeInfo(
      candidateValue,
      timeZone,
      formatter,
    );
    if (
      candidate &&
      candidate.offsetMinutes === offsetMinutes &&
      candidate.localMilliseconds === current.localMilliseconds
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Detecting a daylight-saving repeat probes nine hours around each tick through
 * `formatToParts`, so one axis costs tens of calls and a chart repeats the same
 * ticks on every tick response. The offset of an instant in a zone never
 * changes, so results are memoized on that pair.
 *
 * The map is a cache, not a store: it is dropped wholesale once it exceeds a
 * ceiling that no realistic axis approaches, so a long session cannot retain
 * every instant it has ever formatted.
 */
const WALL_TIME_CACHE_CEILING = 8192;
const wallTimeInfoCache = new Map<string, WallTimeInfo | undefined>();

function readCachedWallTimeInfo(
  value: number,
  timeZone: string,
  formatter: Intl.DateTimeFormat,
): WallTimeInfo | undefined {
  const key = `${timeZone}|${value}`;
  if (wallTimeInfoCache.has(key)) {
    return wallTimeInfoCache.get(key);
  }
  const info = readWallTimeInfo(value, formatter);
  if (wallTimeInfoCache.size >= WALL_TIME_CACHE_CEILING) {
    wallTimeInfoCache.clear();
  }
  wallTimeInfoCache.set(key, info);
  return info;
}

function readWallTimeInfo(
  value: number,
  formatter: Intl.DateTimeFormat,
): WallTimeInfo | undefined {
  const parts = new Map(
    formatter
      .formatToParts(value)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  const year = Number(parts.get("year"));
  const month = Number(parts.get("month"));
  const day = Number(parts.get("day"));
  const hour = Number(parts.get("hour"));
  const minute = Number(parts.get("minute"));
  const second = Number(parts.get("second"));
  if (![year, month, day, hour, minute, second].every(Number.isFinite)) {
    return undefined;
  }

  const localDate = new Date(0);
  localDate.setUTCFullYear(year, month - 1, day);
  localDate.setUTCHours(
    hour,
    minute,
    second,
    positiveModulo(Math.trunc(value), SECOND),
  );
  const localMilliseconds = localDate.getTime();
  return {
    localMilliseconds,
    offsetMinutes: Math.round((localMilliseconds - value) / MINUTE),
  };
}

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function resolveLocale(
  locale: AxisLocale | undefined,
): string | string[] | undefined {
  return typeof locale === "string" || locale === undefined
    ? locale
    : [...locale];
}

function categoryLabel(axis: NormalizedAxisDefinition, value: number): string {
  if (!Number.isInteger(value)) return "—";
  const category = axis.categories?.[value];
  return typeof category === "string" ? category : category?.label ?? category?.id ?? "—";
}
