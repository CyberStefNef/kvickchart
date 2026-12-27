/**
 * KvickChart visual identity: the fan chart mark, the icons, and the chart thumbnails.
 *
 * The mark is a fan chart: one measured line that opens into the range of what may come
 * next. It is computed, not drawn, so that small sizes can have fewer and heavier bands.
 */

type Point = readonly [number, number];
type Fan = {
  /** Number of forecast bands. */
  readonly bands: number;
  /** Half the thickness of the measured line. */
  readonly line: number;
  /** Space between two bands at the right edge. */
  readonly gap: number;
  /** Half the height of the fan at the right edge. */
  readonly spread: number;
  /** How far the middle of the fan climbs. */
  readonly rise: number;
  /** Turning points of the measured line. The fan starts at the last one. */
  readonly history: readonly Point[];
  readonly right: number;
};

const round = (value: number) => Number(value.toFixed(2));
const path = (points: readonly Point[]) => points.map(([x, y]) => `${round(x)} ${round(y)}`).join("L");
const outline = (top: readonly Point[], bottom: readonly Point[]) => `M${path(top)}L${path([...bottom].reverse())}Z`;

/** Path data of a fan chart. Bands keep equal widths, and the gaps open evenly from zero. */
function fanPath({ bands, line, gap, spread, rise, history, right }: Fan, steps = 24): string {
  const measured: Point[] = [];
  for (let i = 1; i < history.length; i += 1) {
    const [[x0, y0], [x1, y1]] = [history[i - 1], history[i]];
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      measured.push([x0 + (x1 - x0) * t, y0 + ((y1 - y0) * (1 - Math.cos(Math.PI * t))) / 2]);
    }
  }
  const [startX, startY] = history.at(-1)!;
  const shapes = [outline(measured.map(([x, y]) => [x, y - line]), measured.map(([x, y]) => [x, y + line]))];
  for (let band = 0; band < bands; band += 1) {
    const top: Point[] = [];
    const bottom: Point[] = [];
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const half = line + (spread - line) * (1.5 * t ** 1.25 - 0.5 * t ** 2.5);
      const space = gap * (1 - (1 - t) ** 2);
      const width = (2 * half - (bands - 1) * space) / bands;
      const y = startY - rise * t * t * (3 - 2 * t) - half + band * (width + space);
      // The first point overlaps the line slightly, so no seam shows between the shapes.
      const x = startX + (right - startX) * t - (step ? 0 : right / 200);
      top.push([x, y]);
      bottom.push([x, y + width]);
    }
    shapes.push(outline(top, bottom));
  }
  return shapes.join("");
}

/** The mark on a 64 by 64 grid. Use `large` from 96 pixels, `medium` from 40, and `small` below. */
const marks = {
  large: { bands: 5, line: 4.8, gap: 3.6, spread: 25.5, rise: 12, right: 64, history: [[0, 50], [13, 27.5], [27, 42]] },
  medium: { bands: 4, line: 5.4, gap: 4.8, spread: 25.5, rise: 12, right: 64, history: [[0, 50], [13, 27.5], [27, 42]] },
  small: { bands: 3, line: 6.6, gap: 7.8, spread: 27, rise: 11, right: 64, history: [[0, 50], [12, 26], [25, 41]] },
} as const satisfies Record<string, Fan>;

export const markPath = (size: keyof typeof marks) => fanPath(marks[size]);

/** Inline mark in the text colour. */
export const mark = (size: keyof typeof marks, className: string) =>
  `<svg aria-hidden="true" viewBox="0 0 64 64" fill="currentColor" class="${className}"><path d="${markPath(size)}"/></svg>`;

const navy = "#17324d";
const buff = "#f6e6b9";

/** Tile for browser tabs and app icons. */
export const iconSvg = (size: "medium" | "small") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
<rect width="64" height="64" rx="12" fill="${navy}"/>
<path transform="translate(9.5 9) scale(.7)" fill="${buff}" d="${markPath(size)}"/>
</svg>
`;

/** "KvickChart" in Familjen Grotesk Bold, as outlines, because images cannot load web fonts. */
const wordmark = "M1.65 0V-16.9H5.2V-10.4H6.5L11.35 -16.9H15.38V-16.77L9.53 -9.14L16.34 -0.13V0H12L6.5 -7.54H5.2V0ZM19.57 0 15.82 -12.87V-13H19.37L22.17 -2.86H22.69L25.5 -13H28.73V-12.87L24.98 0ZM29.68 0V-13H33.19V0ZM31.44 -14.5Q30.51 -14.5 30.03 -14.98Q29.55 -15.47 29.55 -16.25Q29.55 -17.03 30.03 -17.52Q30.51 -18 31.44 -18Q32.37 -18 32.85 -17.52Q33.32 -17.03 33.32 -16.25Q33.32 -15.47 32.85 -14.98Q32.37 -14.5 31.44 -14.5ZM40.8 0.33Q37.79 0.33 36.2 -1.52Q34.62 -3.36 34.62 -6.5Q34.62 -9.81 36.3 -11.57Q37.98 -13.33 40.84 -13.33Q43.42 -13.33 44.89 -11.96Q46.37 -10.6 46.65 -8.23H43.18Q43.03 -9.51 42.42 -10.18Q41.82 -10.86 40.86 -10.86Q39.61 -10.86 38.94 -9.73Q38.26 -8.6 38.26 -6.5Q38.26 -4.4 38.92 -3.27Q39.59 -2.15 40.84 -2.15Q41.82 -2.15 42.42 -2.83Q43.03 -3.51 43.18 -4.77H46.65Q46.35 -2.45 44.86 -1.06Q43.38 0.33 40.8 0.33ZM48.01 0V-17.33H51.52V-8.02H52.56L56.2 -13H59.93V-12.87L55.49 -6.93L60.45 -0.13V0H56.36L52.56 -5.42H51.52V0ZM68.19 0.33Q64.5 0.33 62.48 -1.99Q60.45 -4.31 60.45 -8.45Q60.45 -12.54 62.44 -14.89Q64.44 -17.23 68.16 -17.23Q70.4 -17.23 71.98 -16.39Q73.56 -15.56 74.45 -14.08Q75.34 -12.61 75.49 -10.7H71.87Q71.7 -12.48 70.72 -13.49Q69.75 -14.5 68.19 -14.5Q66.21 -14.5 65.22 -12.91Q64.22 -11.33 64.22 -8.43Q64.22 -5.42 65.25 -3.91Q66.28 -2.41 68.16 -2.41Q69.79 -2.41 70.75 -3.45Q71.72 -4.49 71.87 -6.2H75.49Q75.34 -4.29 74.45 -2.82Q73.56 -1.34 71.99 -0.51Q70.42 0.33 68.19 0.33ZM76.74 0V-17.33H80.25V-11.44H80.77Q81.21 -12.26 81.98 -12.79Q82.75 -13.33 84.11 -13.33Q86.28 -13.33 87.36 -11.96Q88.44 -10.6 88.44 -8.26V0H84.93V-7.67Q84.93 -9.01 84.46 -9.74Q83.98 -10.46 82.9 -10.46Q81.64 -10.46 80.95 -9.48Q80.25 -8.49 80.25 -7.02V0ZM94.99 0.26Q93.17 0.26 92 -0.62Q90.83 -1.5 90.26 -3.03Q89.7 -4.57 89.7 -6.52Q89.7 -8.54 90.27 -10.05Q90.85 -11.57 92.02 -12.41Q93.19 -13.26 94.97 -13.26Q96.33 -13.26 97.21 -12.73Q98.09 -12.2 98.54 -11.31H99.06V-13H102.31V0H99.06V-1.69H98.54Q98.09 -0.87 97.22 -0.3Q96.35 0.26 94.99 0.26ZM95.9 -2.21Q97.22 -2.21 98.01 -3.37Q98.8 -4.53 98.8 -6.5Q98.8 -8.49 98.01 -9.64Q97.22 -10.79 95.9 -10.79Q94.71 -10.79 94.02 -9.72Q93.34 -8.64 93.34 -6.5Q93.34 -4.36 94.02 -3.28Q94.71 -2.21 95.9 -2.21ZM104.56 0V-13H107.77V-10.62H108.29Q108.42 -11.27 108.78 -11.84Q109.14 -12.42 109.87 -12.77Q110.61 -13.13 111.84 -13.13H112.54V-9.97H111.58Q109.74 -9.97 108.91 -9.04Q108.07 -8.1 108.07 -6.24V0ZM115.79 0Q115.29 -0.58 115 -1.41Q114.7 -2.23 114.7 -3.88V-10.53H112.93V-13H114.75V-16.25H118.19V-13H120.29V-10.53H118.19V-4.25Q118.19 -2.54 118.58 -1.62Q118.97 -0.72 119.51 -0.13V0Z";

export const logoSvg = (theme: "light" | "dark") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 176 44" fill="${theme === "light" ? navy : buff}">
<title>KvickChart</title>
<path transform="translate(2 1) scale(.65)" d="${markPath("medium")}"/>
<path transform="translate(54 32)" d="${wordmark}"/>
</svg>
`;

const c1 = "var(--c-1)";
const c2 = "var(--c-2)";
const c3 = "var(--c-3)";
const c4 = "var(--c-4)";
const c5 = "var(--c-5)";
const grid = "var(--chart-grid)";

const wrap = (inner: string) =>
  `<svg aria-hidden="true" viewBox="0 0 120 64" fill="none" class="w-full"><line x1="6" y1="56" x2="114" y2="56" stroke="${grid}" stroke-width="1"/>${inner}</svg>`;

const polarWrap = (inner: string) =>
  `<svg aria-hidden="true" viewBox="0 0 120 64" fill="none" class="w-full">${inner}</svg>`;

/** Minimal geometric preview for each section of `docs/guide/charts.md`. */
export const chartThumbnails: Readonly<Record<string, string>> = {
  line: wrap(
    `<path d="M10 42L28 34L46 39L64 20L82 27L100 14L112 18" stroke="${c1}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
     <path d="M10 49L28 45L46 47L64 36L82 40L100 31L112 34" stroke="${c2}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity=".75"/>`,
  ),
  area: wrap(
    `<path d="M10 44L30 33L52 38L74 18L94 26L112 15V56H10Z" fill="${c1}" fill-opacity=".16"/>
     <path d="M10 44L30 33L52 38L74 18L94 26L112 15" stroke="${c1}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  ),
  "fan-chart": wrap(
    `<path d="M50 33L112 8V44Z" fill="${c1}" fill-opacity=".18"/><path d="M50 33L112 16V35Z" fill="${c1}" fill-opacity=".3"/>
     <path d="M10 44L22 32L36 38L50 33" stroke="${c1}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
     <path d="M50 33L112 25" stroke="${c1}" stroke-width="1.6" stroke-dasharray="3 3"/>`,
  ),
  scatter: wrap(
    `<circle cx="18" cy="45" r="2.6" fill="${c1}"/><circle cx="28" cy="39" r="2.6" fill="${c1}"/><circle cx="37" cy="42" r="2.6" fill="${c2}"/>
     <circle cx="48" cy="31" r="2.6" fill="${c1}"/><circle cx="57" cy="34" r="2.6" fill="${c3}"/><circle cx="67" cy="24" r="2.6" fill="${c1}"/>
     <circle cx="76" cy="28" r="2.6" fill="${c2}"/><circle cx="88" cy="18" r="2.6" fill="${c1}"/><circle cx="96" cy="23" r="2.6" fill="${c3}"/>
     <circle cx="106" cy="14" r="2.6" fill="${c2}"/>`,
  ),
  bar: wrap(
    `<rect x="14" y="34" width="14" height="22" rx="2" fill="${c1}"/><rect x="34" y="20" width="14" height="36" rx="2" fill="${c1}"/>
     <rect x="54" y="28" width="14" height="28" rx="2" fill="${c1}"/><rect x="74" y="12" width="14" height="44" rx="2" fill="${c1}"/>
     <rect x="94" y="24" width="14" height="32" rx="2" fill="${c1}"/>`,
  ),
  "grouped-bars": wrap(
    `<rect x="14" y="32" width="9" height="24" rx="1.5" fill="${c1}"/><rect x="25" y="40" width="9" height="16" rx="1.5" fill="${c2}"/>
     <rect x="46" y="18" width="9" height="38" rx="1.5" fill="${c1}"/><rect x="57" y="26" width="9" height="30" rx="1.5" fill="${c2}"/>
     <rect x="78" y="24" width="9" height="32" rx="1.5" fill="${c1}"/><rect x="89" y="14" width="9" height="42" rx="1.5" fill="${c2}"/>`,
  ),
  "stacked-bars": wrap(
    `<rect x="16" y="40" width="14" height="16" rx="1.5" fill="${c1}"/><rect x="16" y="29" width="14" height="10" rx="1.5" fill="${c2}"/>
     <rect x="40" y="34" width="14" height="22" rx="1.5" fill="${c1}"/><rect x="40" y="20" width="14" height="13" rx="1.5" fill="${c2}"/><rect x="40" y="13" width="14" height="6" rx="1.5" fill="${c3}"/>
     <rect x="64" y="38" width="14" height="18" rx="1.5" fill="${c1}"/><rect x="64" y="24" width="14" height="13" rx="1.5" fill="${c2}"/>
     <rect x="88" y="30" width="14" height="26" rx="1.5" fill="${c1}"/><rect x="88" y="17" width="14" height="12" rx="1.5" fill="${c2}"/><rect x="88" y="10" width="14" height="6" rx="1.5" fill="${c3}"/>`,
  ),
  "percent-stacked-bars": wrap(
    `<rect x="16" y="34" width="14" height="22" rx="1.5" fill="${c1}"/><rect x="16" y="21" width="14" height="12" rx="1.5" fill="${c2}"/><rect x="16" y="12" width="14" height="8" rx="1.5" fill="${c3}"/>
     <rect x="40" y="39" width="14" height="17" rx="1.5" fill="${c1}"/><rect x="40" y="24" width="14" height="14" rx="1.5" fill="${c2}"/><rect x="40" y="12" width="14" height="11" rx="1.5" fill="${c3}"/>
     <rect x="64" y="29" width="14" height="27" rx="1.5" fill="${c1}"/><rect x="64" y="19" width="14" height="9" rx="1.5" fill="${c2}"/><rect x="64" y="12" width="14" height="6" rx="1.5" fill="${c3}"/>
     <rect x="88" y="36" width="14" height="20" rx="1.5" fill="${c1}"/><rect x="88" y="22" width="14" height="13" rx="1.5" fill="${c2}"/><rect x="88" y="12" width="14" height="9" rx="1.5" fill="${c3}"/>`,
  ),
  "horizontal-bars": `<svg aria-hidden="true" viewBox="0 0 120 64" fill="none" class="w-full">
     <line x1="12" y1="8" x2="12" y2="56" stroke="${grid}" stroke-width="1"/>
     <rect x="13" y="10" width="88" height="8" rx="2" fill="${c1}"/><rect x="13" y="22" width="64" height="8" rx="2" fill="${c1}" opacity=".85"/>
     <rect x="13" y="34" width="76" height="8" rx="2" fill="${c1}" opacity=".7"/><rect x="13" y="46" width="44" height="8" rx="2" fill="${c1}" opacity=".55"/>
   </svg>`,
  "interval-timeline": wrap(
    `<rect x="14" y="12" width="38" height="8" rx="2" fill="${c1}"/><rect x="60" y="12" width="28" height="8" rx="2" fill="${c2}"/>
     <rect x="28" y="26" width="48" height="8" rx="2" fill="${c2}"/><rect x="82" y="26" width="24" height="8" rx="2" fill="${c3}"/>
     <rect x="16" y="40" width="26" height="8" rx="2" fill="${c4}"/><rect x="48" y="40" width="52" height="8" rx="2" fill="${c1}"/>`,
  ),
  heatmap: `<svg aria-hidden="true" viewBox="0 0 120 64" fill="none" class="w-full">
     <rect x="16" y="10" width="16" height="13" rx="2" fill="${c1}" opacity=".16"/><rect x="34" y="10" width="16" height="13" rx="2" fill="${c1}" opacity=".4"/><rect x="52" y="10" width="16" height="13" rx="2" fill="${c1}" opacity=".75"/><rect x="70" y="10" width="16" height="13" rx="2" fill="${c1}" opacity=".95"/><rect x="88" y="10" width="16" height="13" rx="2" fill="${c1}" opacity=".55"/>
     <rect x="16" y="25" width="16" height="13" rx="2" fill="${c1}" opacity=".35"/><rect x="34" y="25" width="16" height="13" rx="2" fill="${c1}" opacity=".85"/><rect x="52" y="25" width="16" height="13" rx="2" fill="${c1}" opacity=".6"/><rect x="70" y="25" width="16" height="13" rx="2" fill="${c1}" opacity=".3"/><rect x="88" y="25" width="16" height="13" rx="2" fill="${c1}" opacity=".7"/>
     <rect x="16" y="40" width="16" height="13" rx="2" fill="${c1}" opacity=".65"/><rect x="34" y="40" width="16" height="13" rx="2" fill="${c1}" opacity=".25"/><rect x="52" y="40" width="16" height="13" rx="2" fill="${c1}" opacity=".9"/><rect x="70" y="40" width="16" height="13" rx="2" fill="${c1}" opacity=".5"/><rect x="88" y="40" width="16" height="13" rx="2" fill="${c1}" opacity=".2"/>
   </svg>`,
  pie: polarWrap(
    `<path d="M60 32V9A23 23 0 0 1 82 39Z" fill="${c1}"/>
     <path d="M60 32L82 39A23 23 0 0 1 42 46Z" fill="${c2}"/>
     <path d="M60 32L42 46A23 23 0 0 1 45 14Z" fill="${c3}"/>
     <path d="M60 32L45 14A23 23 0 0 1 60 9Z" fill="${c4}"/>`,
  ),
  donut: polarWrap(
    `<circle cx="60" cy="32" r="19" stroke="${c1}" stroke-width="8" stroke-dasharray="48 72" stroke-dashoffset="30"/>
     <circle cx="60" cy="32" r="19" stroke="${c2}" stroke-width="8" stroke-dasharray="34 86" stroke-dashoffset="-18"/>
     <circle cx="60" cy="32" r="19" stroke="${c3}" stroke-width="8" stroke-dasharray="22 98" stroke-dashoffset="-52"/>
     <circle cx="60" cy="32" r="19" stroke="${c4}" stroke-width="8" stroke-dasharray="14 106" stroke-dashoffset="-74"/>`,
  ),
  radar: polarWrap(
    `<polygon points="60,10 81,25 73,50 47,50 39,25" stroke="${grid}" stroke-width="1"/>
     <polygon points="60,19 72,28 67,42 53,42 48,28" stroke="${grid}" stroke-width="1"/>
     <polygon points="60,14 78,27 69,46 49,44 43,26" fill="${c1}" fill-opacity=".2" stroke="${c1}" stroke-width="1.8"/>
     <polygon points="60,21 71,30 72,44 51,48 48,29" fill="${c2}" fill-opacity=".18" stroke="${c2}" stroke-width="1.5"/>`,
  ),
  "radial-bars": polarWrap(
    `<circle cx="60" cy="32" r="22" stroke="${grid}" stroke-width="4" opacity=".5"/>
     <circle cx="60" cy="32" r="15" stroke="${grid}" stroke-width="4" opacity=".5"/>
     <circle cx="60" cy="32" r="8" stroke="${grid}" stroke-width="4" opacity=".5"/>
     <circle cx="60" cy="32" r="22" stroke="${c1}" stroke-width="4" stroke-linecap="round" stroke-dasharray="94 48" transform="rotate(-90 60 32)"/>
     <circle cx="60" cy="32" r="15" stroke="${c2}" stroke-width="4" stroke-linecap="round" stroke-dasharray="58 40" transform="rotate(-90 60 32)"/>
     <circle cx="60" cy="32" r="8" stroke="${c3}" stroke-width="4" stroke-linecap="round" stroke-dasharray="30 24" transform="rotate(-90 60 32)"/>`,
  ),
  candlestick: wrap(
    `<line x1="22" y1="18" x2="22" y2="48" stroke="${c2}" stroke-width="1.5"/><rect x="17" y="25" width="10" height="15" rx="1" fill="${c2}"/>
     <line x1="46" y1="14" x2="46" y2="42" stroke="${c1}" stroke-width="1.5"/><rect x="41" y="20" width="10" height="14" rx="1" fill="${c1}"/>
     <line x1="70" y1="22" x2="70" y2="50" stroke="${c2}" stroke-width="1.5"/><rect x="65" y="28" width="10" height="14" rx="1" fill="${c2}"/>
     <line x1="94" y1="10" x2="94" y2="38" stroke="${c2}" stroke-width="1.5"/><rect x="89" y="16" width="10" height="15" rx="1" fill="${c2}"/>`,
  ),
  ohlc: wrap(
    `<path d="M22 18V48M16 38H22M22 25H28" stroke="${c2}" stroke-width="2" stroke-linecap="round"/>
     <path d="M46 14V44M40 22H46M46 34H52" stroke="${c1}" stroke-width="2" stroke-linecap="round"/>
     <path d="M70 20V50M64 42H70M70 28H76" stroke="${c2}" stroke-width="2" stroke-linecap="round"/>
     <path d="M94 11V40M88 31H94M94 17H100" stroke="${c2}" stroke-width="2" stroke-linecap="round"/>`,
  ),
  "box-plot": wrap(
    `<line x1="26" y1="16" x2="26" y2="50" stroke="${c1}" stroke-width="1.5"/><rect x="18" y="24" width="16" height="17" rx="1.5" fill="${c1}" fill-opacity=".22" stroke="${c1}" stroke-width="1.6"/><line x1="18" y1="33" x2="34" y2="33" stroke="${c1}" stroke-width="2"/>
     <line x1="60" y1="12" x2="60" y2="46" stroke="${c2}" stroke-width="1.5"/><rect x="52" y="19" width="16" height="18" rx="1.5" fill="${c2}" fill-opacity=".22" stroke="${c2}" stroke-width="1.6"/><line x1="52" y1="27" x2="68" y2="27" stroke="${c2}" stroke-width="2"/>
     <line x1="94" y1="20" x2="94" y2="52" stroke="${c1}" stroke-width="1.5"/><rect x="86" y="27" width="16" height="16" rx="1.5" fill="${c1}" fill-opacity=".22" stroke="${c1}" stroke-width="1.6"/><line x1="86" y1="35" x2="102" y2="35" stroke="${c1}" stroke-width="2"/>`,
  ),
  "error-bars": wrap(
    `<line x1="24" y1="22" x2="24" y2="46" stroke="${c1}" stroke-width="1.5"/><line x1="19" y1="22" x2="29" y2="22" stroke="${c1}" stroke-width="1.5"/><line x1="19" y1="46" x2="29" y2="46" stroke="${c1}" stroke-width="1.5"/><circle cx="24" cy="34" r="3" fill="${c1}"/>
     <line x1="60" y1="14" x2="60" y2="38" stroke="${c1}" stroke-width="1.5"/><line x1="55" y1="14" x2="65" y2="14" stroke="${c1}" stroke-width="1.5"/><line x1="55" y1="38" x2="65" y2="38" stroke="${c1}" stroke-width="1.5"/><circle cx="60" cy="26" r="3" fill="${c1}"/>
     <line x1="96" y1="18" x2="96" y2="42" stroke="${c1}" stroke-width="1.5"/><line x1="91" y1="18" x2="101" y2="18" stroke="${c1}" stroke-width="1.5"/><line x1="91" y1="42" x2="101" y2="42" stroke="${c1}" stroke-width="1.5"/><circle cx="96" cy="30" r="3" fill="${c1}"/>`,
  ),
  "many-signals": wrap(
    `<path d="M10 38Q35 28 60 34T112 24" stroke="${c1}" stroke-width="1.4"/>
     <path d="M10 42Q35 35 60 28T112 32" stroke="${c2}" stroke-width="1.3" opacity=".85"/>
     <path d="M10 32Q35 22 60 39T112 18" stroke="${c3}" stroke-width="1.2" opacity=".75"/>
     <path d="M10 47Q35 42 60 44T112 38" stroke="${c4}" stroke-width="1.1" opacity=".7"/>
     <path d="M10 26Q35 30 60 20T112 28" stroke="${c5}" stroke-width="1.1" opacity=".65"/>`,
  ),
  "remote-signal": wrap(
    `<path d="M10 42L24 34L36 39L50 22L64 30L76 18L90 25" stroke="${c1}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
     <path d="M90 25L102 20L112 22" stroke="${c2}" stroke-width="2" stroke-dasharray="3 3" stroke-linecap="round"/>
     <circle cx="90" cy="25" r="2.8" fill="${c2}"/>`,
  ),
  "polar-bars": polarWrap(
    `<circle cx="60" cy="32" r="22" stroke="${grid}" stroke-width="1"/>
     <circle cx="60" cy="32" r="12" stroke="${grid}" stroke-width="1"/>
     <path d="M60 32L55 13A20 20 0 0 1 65 13Z" fill="${c1}" opacity=".85"/>
     <path d="M60 32L73 19A19 19 0 0 1 78 27Z" fill="${c1}" opacity=".65"/>
     <path d="M60 32L81 30A21 21 0 0 1 78 42Z" fill="${c1}"/>
     <path d="M60 32L66 47A16 16 0 0 1 56 47Z" fill="${c2}" opacity=".8"/>
     <path d="M60 32L46 39A16 16 0 0 1 44 29Z" fill="${c2}" opacity=".6"/>`,
  ),
};

export function chartThumbnail(id: string): string {
  return chartThumbnails[id] ?? chartThumbnails.line;
}
