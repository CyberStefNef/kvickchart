import type {
  AxisLocale,
  NormalizedAxisDefinition,
} from "@kvickchart/core";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 28 * DAY;
const YEAR = 365 * DAY;

export type KvickChartAxisValueFormatOptions = {
  readonly locale?: AxisLocale;
  readonly ticks?: readonly number[];
};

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
  return formatAxisTickValues([...values, value], axis, options)[values.length] ?? "—";
}

export function formatAxisTickValues(
  values: readonly number[],
  axis: NormalizedAxisDefinition,
  options: Omit<KvickChartAxisValueFormatOptions, "ticks"> = {},
): readonly string[] {
  const locale = resolveLocale(options.locale ?? axis.format.locale);
  try {
    if (axis.type !== "time") {
      const smallFormatter = new Intl.NumberFormat(locale, {
        maximumFractionDigits: 2,
      });
      const largeFormatter = new Intl.NumberFormat(locale, {
        maximumFractionDigits: 1,
      });
      return values.map((value) =>
        Number.isFinite(value)
          ? (Math.abs(value) >= 10 ? largeFormatter : smallFormatter).format(value)
          : "—",
      );
    }

    const dateTimeOptions = tickDateTimeOptions(
      tickStep(values),
      axis.format.timeZone ?? "UTC",
    );
    const formatter = new Intl.DateTimeFormat(locale, dateTimeOptions);
    const labels = values.map((value) =>
      Number.isFinite(value) ? formatter.format(value) : "—",
    );
    disambiguateWallTimes(values, labels, locale, dateTimeOptions);
    return labels;
  } catch {
    return values.map(() => "—");
  }
}

export function formatAxisDetailValue(
  value: number,
  axis: NormalizedAxisDefinition | undefined,
  options: KvickChartAxisValueFormatOptions = {},
): string {
  if (!Number.isFinite(value)) {
    return "—";
  }
  const locale = resolveLocale(options.locale ?? axis?.format.locale);
  if (axis?.type === "time") {
    try {
      return new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: axis.format.timeZone ?? "UTC",
        timeZoneName: "short",
      }).format(value);
    } catch {
      return "—";
    }
  }

  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2,
  }).format(value);
  return axis?.unit ? `${formatted}\u00a0${axis.unit}` : formatted;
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

function tickStep(ticks: readonly number[] | undefined): number | undefined {
  if (!ticks || ticks.length < 2) {
    return undefined;
  }
  let step = Number.POSITIVE_INFINITY;
  for (let index = 1; index < ticks.length; index += 1) {
    const previous = ticks[index - 1];
    const current = ticks[index];
    if (previous === undefined || current === undefined) {
      continue;
    }
    const difference = Math.abs(current - previous);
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
  const wallTimeFormatter = new Intl.DateTimeFormat("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone,
  });
  const zonedFormatter = new Intl.DateTimeFormat(locale, {
    ...dateTimeOptions,
    timeZoneName: "short",
  });
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (
      value === undefined ||
      !Number.isFinite(value) ||
      !isAmbiguousWallTime(value, wallTimeFormatter)
    ) {
      continue;
    }
    labels[index] = zonedFormatter.format(value);
  }
}

type WallTimeInfo = {
  readonly localMilliseconds: number;
  readonly offsetMinutes: number;
};

function isAmbiguousWallTime(
  value: number,
  formatter: Intl.DateTimeFormat,
): boolean {
  const current = readWallTimeInfo(value, formatter);
  if (!current) {
    return false;
  }

  const nearbyOffsets = new Set<number>();
  for (let hourDelta = -4; hourDelta <= 4; hourDelta += 1) {
    const nearby = readWallTimeInfo(value + hourDelta * HOUR, formatter);
    if (nearby) {
      nearbyOffsets.add(nearby.offsetMinutes);
    }
  }
  for (const offsetMinutes of nearbyOffsets) {
    if (offsetMinutes === current.offsetMinutes) {
      continue;
    }
    const candidateValue =
      current.localMilliseconds - offsetMinutes * MINUTE;
    const candidate = readWallTimeInfo(candidateValue, formatter);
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
  if (
    ![year, month, day, hour, minute, second].every(Number.isFinite)
  ) {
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
