/** Turns the tool arguments a model writes into a KvickChart snapshot. */
import {normalizeChartDefinition, colorFromHex, kvickTheme,
  type ChartDefinitionInput, type Color} from '@kvickchart/core';
import type {Payload} from '../../../packages/python/viewer/data';
import {legendWidth, paletteColor, shorten, type Names} from './legend';

type Cell = string | number | boolean | null;
type SeriesInput = {
  type?: string; y: string; x?: string; label?: string; color?: string; colors?: string[]; axis?: 'left' | 'right';
  stack?: string; width?: number; dash?: string; markers?: boolean; opacity?: number; inner_radius?: number;
  x2?: string; value?: string; open?: string; high?: string; low?: string; q1?: string; q3?: string;
};
export type ChartInput = {
  title?: string; data: Record<string, Cell[]>; x: string; series: SeriesInput[]; horizontal?: boolean;
  x_label?: string; y_label?: string; y2_label?: string; y_format?: 'number' | 'percent' | 'si'; y_scale?: 'linear' | 'log';
  y_min?: number; y_max?: number; height?: number;
};

const MAX_ROWS = 100_000;
const EXTRA_COLUMNS: Record<string, readonly (keyof SeriesInput)[]> = {
  interval: ['x2'], heatmap: ['value'], candlestick: ['open', 'high', 'low'], ohlc: ['open', 'high', 'low'],
  boxplot: ['low', 'q1', 'q3', 'high'], errorbar: ['low', 'high'],
};
export const SERIES_TYPES = ['line', 'area', 'bar', 'scatter', 'pie', 'heatmap', 'candlestick', 'ohlc', 'boxplot',
  'errorbar', 'interval', 'radar', 'radial', 'polar-bar'] as const;
/** These identify marks by name, so their x values are labels even when they look like numbers or dates. */
const NAMED_X = new Set(['bar', 'pie', 'heatmap', 'radar', 'radial', 'boxplot']);
const POLAR = new Set(['pie', 'radar', 'radial', 'polar-bar']);
const CHART_KEYS = new Set(['title', 'data', 'x', 'series', 'horizontal', 'x_label', 'y_label', 'y2_label',
  'y_format', 'y_scale', 'y_min', 'y_max', 'height']);
const SERIES_KEYS = new Set(['type', 'y', 'x', 'label', 'color', 'colors', 'axis', 'stack', 'width', 'dash', 'markers',
  'opacity', 'inner_radius', 'x2', 'value', 'open', 'high', 'low', 'q1', 'q3']);
const ISO_DATE = /^\d{4}-\d{2}(?:-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?)?$/;

/** Dates without an offset are read as UTC, which is also how the axis prints them. */
function epoch(value: string): number {
  const text = value.replace(' ', 'T');
  return Date.parse(/T/.test(text) && !/(?:Z|[+-]\d{2}:?\d{2})$/.test(text) ? `${text}Z` : text);
}
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function unknownKeys(value: object, known: ReadonlySet<string>, where: string) {
  const extra = Object.keys(value).filter(key => !known.has(key));
  if (extra.length) throw new Error(`Unknown ${where} option ${extra.join(', ')}. Use: ${[...known].join(', ')}`);
}
function hex(value: unknown, where: string): Color {
  if (typeof value !== 'string' || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) throw new Error(`${where} must be a hex color such as #2563eb`);
  return colorFromHex(value);
}
function finite(value: unknown, where: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${where} must be a finite number`);
  return value;
}
function timeSpan(columns: Cell[][]): number {
  let first = Infinity, last = -Infinity;
  for (const cell of columns.flat()) if (cell !== null) {const time = epoch(String(cell)); first = Math.min(first, time); last = Math.max(last, time);}
  return last - first;
}
const mix = (from: Color, to: Color, amount: number): Color =>
  [0, 1, 2].map(i => from[i] + (to[i] - from[i]) * amount).concat(1) as unknown as Color;

export type BuiltChart = {
  payload: Payload; metadata: Omit<Payload, 'data'>; bytes: Uint8Array; rows: number;
  /** Set for round charts, which need names drawn around or beside them. */
  names?: Names;
};
const percent = new Intl.NumberFormat('en-US', {style: 'percent', maximumFractionDigits: 1});
const plain = new Intl.NumberFormat('en-US', {maximumFractionDigits: 2});

/** `background` fixes the theme for exported images. Without it, the page's own colors apply. */
export function buildChart(input: unknown, options: {background?: string; height?: number; width?: number} = {}): BuiltChart {
  if (!object(input)) throw new Error('Expected a chart object');
  unknownKeys(input, CHART_KEYS, 'chart');
  const chart = input as unknown as ChartInput;
  if (!object(chart.data) || !Object.keys(chart.data).length) throw new Error('data must map column names to arrays of values');
  if (!Array.isArray(chart.series) || !chart.series.length) throw new Error('series must list at least one series');
  if (chart.series.length > 64) throw new Error('A chart can have at most 64 series');
  const source = new Map(Object.entries(chart.data));
  for (const [name, values] of source) {
    if (!name || ['__proto__', 'constructor', 'prototype'].includes(name)) throw new Error('Column names must be nonempty and safe');
    if (!Array.isArray(values)) throw new Error(`Column "${name}" must be an array`);
    if (values.length > MAX_ROWS) throw new Error(`Column "${name}" has more than ${MAX_ROWS} rows; aggregate the data first`);
  }
  const column = (name: unknown, where: string): Cell[] => {
    const values = typeof name === 'string' ? source.get(name) : undefined;
    if (!values) throw new Error(`${where} names the missing column ${JSON.stringify(name)}. Available: ${[...source.keys()].join(', ')}`);
    return values;
  };

  const columns: Payload['columns'] = [], blobs: Uint8Array[] = [], stored = new Set<string>();
  let offset = 0;
  function store(name: string, kind: 'numeric' | 'text', values: (string | number | null)[]) {
    if (stored.has(name)) return name;
    stored.add(name);
    let bytes: Uint8Array;
    if (kind === 'text') bytes = new TextEncoder().encode(JSON.stringify(values));
    else {
      const view = new DataView(new ArrayBuffer(values.length * 8));
      values.forEach((value, i) => view.setFloat64(i * 8, value === null ? NaN : value as number, true));
      bytes = new Uint8Array(view.buffer);
    }
    columns.push({name, kind, length: values.length, offset, byteLength: bytes.length});
    blobs.push(bytes);
    offset += bytes.length;
    return name;
  }
  const numeric = (name: unknown, where: string) => store(`${name}`, 'numeric', column(name, where).map((value, row) => {
    if (value === null || typeof value === 'number' && Number.isFinite(value)) return value;
    throw new Error(`${where} needs numbers, but "${name}" has ${JSON.stringify(value)} in row ${row + 1}. Use null for a missing value`);
  }));

  type Axis = {kind: 'number' | 'time' | 'category'; categories: Set<string>};
  const position = (names: string[], where: string, named: boolean): Axis => {
    const values = names.flatMap(name => column(name, where)).filter(value => value !== null);
    const text = values.some(value => typeof value !== 'number');
    if (!named && !text) return {kind: 'number', categories: new Set()};
    if (!named && values.every(value => typeof value === 'string' && ISO_DATE.test(value) && Number.isFinite(epoch(value)))) return {kind: 'time', categories: new Set()};
    const categories = new Set(values.map(String));
    if (categories.size > 5_000) throw new Error(`${where} has ${categories.size} different labels; use numbers, ISO dates or fewer labels`);
    return {kind: 'category', categories};
  };
  const place = (name: string, axis: Axis, where: string) => {
    const values = column(name, where);
    // One source column can be a label here and a number in another series.
    if (axis.kind === 'category') return store(`${name} (label)`, 'text', values.map(value => value === null ? null : String(value)));
    if (axis.kind === 'time') return store(`${name} (time)`, 'numeric', values.map(value => value === null ? null : epoch(String(value))));
    return numeric(name, where);
  };

  const series = chart.series.map((item, index) => {
    if (!object(item)) throw new Error(`Series ${index + 1} must be an object`);
    unknownKeys(item, SERIES_KEYS, 'series');
    const type = item.type ?? 'line';
    if (!(SERIES_TYPES as readonly string[]).includes(type)) throw new Error(`Unknown series type ${JSON.stringify(type)}. Use: ${SERIES_TYPES.join(', ')}`);
    for (const key of EXTRA_COLUMNS[type] ?? []) if (item[key] === undefined) throw new Error(`A ${type} series needs a "${key}" column`);
    return {...item, type, x: item.x ?? chart.x};
  });
  const polar = series.some(item => POLAR.has(item.type));
  if (polar && new Set(series.map(item => item.type)).size > 1) throw new Error(`${series.find(item => POLAR.has(item.type))!.type} charts cannot be combined with other series types`);
  if (series.length > 1 && ['pie', 'radial'].includes(series[0].type)) throw new Error(`A ${series[0].type} chart has one series; put each part in its own row`);
  const horizontal = chart.horizontal === true;
  if (horizontal && series.some(item => item.type !== 'bar')) throw new Error('horizontal works only when every series is a bar');

  // Bars over a long time range stay on a time axis; otherwise each bar gets its own label.
  const longest = Math.max(...series.map(item => column(item.x, 'x').length));
  const xAxis = position(series.map(item => item.x), 'x', series.some(item => NAMED_X.has(item.type) && !(item.type === 'bar' && longest > 100)));
  const spans = series.filter(item => item.type === 'interval');
  if (spans.some(item => column(item.x2, 'x2').some(value => value !== null))
    && position(spans.map(item => item.x2!), 'x2', false).kind !== position(spans.map(item => item.x), 'x', false).kind)
    throw new Error('x2 must hold the same kind of values as x: numbers or ISO dates');
  const lanes = series.some(item => ['heatmap', 'interval'].includes(item.type));
  const yAxis: Axis = lanes ? position(series.map(item => item.y), 'y', true) : {kind: 'number', categories: new Set()};
  const right = series.some(item => item.axis === 'right');
  const width = options.width ?? 700;
  if (right && (horizontal || polar || lanes)) throw new Error('axis: "right" needs a chart with vertical y values');

  const definitionSeries = series.map((item, index) => {
    const color = item.color === undefined ? undefined : hex(item.color, 'color');
    const result: Record<string, unknown> = {
      id: `series-${index + 1}`, type: item.type, label: item.label ?? item.y, pane: 'main',
      x: place(item.x, xAxis, 'x'), y: lanes ? place(item.y, yAxis, 'y') : numeric(item.y, 'y'),
      xAxis: 'x', yAxis: item.axis === 'right' ? 'y2' : 'y',
      ...(color && {color}), ...(item.opacity !== undefined && {opacity: finite(item.opacity, 'opacity')}),
      ...(item.stack !== undefined && {stack: String(item.stack)}),
      ...(item.colors !== undefined && (item.type === 'heatmap'
        ? {colorScale: {colors: item.colors.map(value => hex(value, 'colors'))}} : {colors: item.colors.map(value => hex(value, 'colors'))})),
      ...(item.inner_radius !== undefined && {innerRadius: finite(item.inner_radius, 'inner_radius')}),
      ...(item.markers === true && {markers: {radius: 3}}),
    };
    if (item.width !== undefined || item.dash !== undefined) result.stroke = {
      ...(item.width !== undefined && {width: finite(item.width, 'width')}), ...(item.dash !== undefined && {dash: item.dash})};
    for (const key of EXTRA_COLUMNS[item.type] ?? []) {
      result[key] = key === 'x2' ? place(item.x2!, xAxis, 'x2') : numeric(item[key], key);
    }
    // These marks have a pixel width. Leave a gap between neighbours.
    if (item.type === 'boxplot') result.width = Math.round(Math.min(60, Math.max(6, (width - 100) / longest * .5)));
    if (item.type === 'candlestick' || item.type === 'ohlc') result.width = Math.round(Math.min(24, Math.max(2, (width - 100) / longest * .6)));
    if (horizontal) Object.assign(result, {orientation: 'horizontal', x: result.y, y: result.x});
    return result;
  });
  for (const item of definitionSeries) {
    const lengths = new Set(['x', 'y', 'x2', 'value', 'open', 'high', 'low', 'q1', 'q3'].filter(key => item[key] !== undefined)
      .map(key => columns.find(entry => entry.name === item[key])!.length));
    if (lengths.size > 1) throw new Error(`The columns of "${item.label}" have different lengths: ${[...lengths].join(', ')}`);
  }

  // The first category belongs at the top of a vertical list, but the axis starts at the bottom.
  const labels = (axis: Axis, vertical: boolean) => {
    const list = [...axis.categories].map(id => ({id, label: shorten(id)}));
    return {categories: vertical ? list.reverse() : list};
  };
  const positionAxis = {type: xAxis.kind, label: chart.x_label ?? (horizontal || polar ? '' : chart.x), ...(xAxis.kind === 'category' && labels(xAxis, horizontal))};
  const days = xAxis.kind === 'time' ? timeSpan([...series.map(item => column(item.x, 'x')), ...spans.map(item => column(item.x2, 'x2'))]) / 86_400_000 : 0;
  // Fewer days than ticks would print the same date twice.
  if (days >= 1 && days < 6) Object.assign(positionAxis, {tickCount: Math.floor(days) + 1});
  const onlyLeft = series.filter(item => item.axis !== 'right');
  const valueAxis = {
    type: yAxis.kind, label: chart.y_label ?? (!polar && !lanes && onlyLeft.length === 1 ? onlyLeft[0].label ?? onlyLeft[0].y : ''),
    ...(yAxis.kind === 'category' && labels(yAxis, true)),
    ...(chart.y_format && chart.y_format !== 'number' && {format: {notation: chart.y_format}}),
    ...(chart.y_scale === 'log' && {scale: {type: 'log'}}),
  };
  const definition = {
    axes: [
      {id: 'x', dimension: 'x', ...(horizontal ? valueAxis : positionAxis)},
      {id: 'y', dimension: 'y', ...(horizontal ? positionAxis : valueAxis)},
      ...(right ? [{id: 'y2', dimension: 'y', side: 'right', label: chart.y2_label ?? series.find(item => item.axis === 'right')!.label ?? ''}] : []),
    ],
    panes: [{id: 'main', xAxes: ['x'], yAxes: right ? ['y', 'y2'] : ['y']}],
    series: definitionSeries,
  } as unknown as ChartDefinitionInput;
  try {
    normalizeChartDefinition(definition);
  } catch (error) {
    const reasons = (error as {errors?: {reason?: string}[]}).errors?.map(item => item.reason).filter(Boolean);
    throw new Error(reasons?.length ? reasons.join('; ') : error instanceof Error ? error.message : String(error));
  }

  let theme: ChartDefinitionInput['theme'], palette: readonly Color[] | undefined;
  if (options.background) {
    const background = hex(options.background, 'background');
    const dark = background[0] * .2126 + background[1] * .7152 + background[2] * .0722 < .2;
    const look = kvickTheme[dark ? 'dark' : 'light'];
    palette = look.palette;
    const ink = colorFromHex(dark ? '#eeeeee' : '#222222');
    // Blend in linear light: a dark page needs far less ink for the same contrast.
    theme = {...look, background, grid: {...look.grid, color: mix(background, ink, dark ? .04 : .2)},
      axisLine: {color: mix(background, ink, dark ? .25 : .65)}};
  }
  const height = options.height ?? chart.height ?? 400;
  if (!Number.isInteger(height) || height < 160 || height > 2000) throw new Error('height must be a whole number from 160 to 2000');
  const title = chart.title == null ? '' : String(chart.title).slice(0, 1000);
  let names: Names | undefined, margin: Record<string, number> | undefined;
  if (polar && series[0].type !== 'polar-bar') {
    const {type} = series[0], ids = [...xAxis.categories], values = column(series[0].y, 'y').map(Number);
    const total = values.reduce((sum, value) => sum + value, 0);
    const colors = series[0].colors?.map(value => hex(value, 'colors')) ?? palette;
    names = {
      spokes: type === 'radar' ? ids.map(shorten) : [],
      entries: type !== 'radar' ? ids.map((id, i) => {
        const value = values[column(series[0].x, 'x').findIndex(cell => String(cell) === id)];
        return {name: shorten(id), color: paletteColor(i, colors),
          value: type === 'pie' ? total ? percent.format(value / total) : '' : chart.y_format === 'percent' ? percent.format(value) : plain.format(value)};
      }) : series.length > 1 ? series.map((item, i) => ({name: shorten(item.label ?? item.y), value: '', color: item.color ?? paletteColor(i, palette)})) : [],
    };
    // Names replace the axes, which mean nothing here.
    for (const axis of definition.axes) Object.assign(axis, {tickValues: []});
    margin = {left: 16, right: 16 + legendWidth(names, width), top: 8, bottom: 12};
  } else {
    margin = {};
    const list = horizontal ? xAxis : yAxis;
    if (list.kind === 'category') margin.left = Math.round(Math.min(width * .4, 20 + 7.4 * Math.max(4, ...[...list.categories].map(id => shorten(id).length)))) + ((horizontal ? chart.x_label : chart.y_label) ? 24 : 0);
    if (xAxis.kind === 'time' && !right) margin.right = 44; // Room for half a date at the edge.
  }
  const fixed = chart.y_min !== undefined || chart.y_max !== undefined;
  if (fixed && (chart.y_min === undefined || chart.y_max === undefined || !(finite(chart.y_min, 'y_min') < finite(chart.y_max, 'y_max')))) {
    throw new Error('Give both y_min and y_max, with y_min below y_max');
  }
  const metadata: BuiltChart['metadata'] = {
    version: 2, definition: theme ? {...definition, theme} : definition, columns, title, height,
    interaction: {wheelZoom: 'focused'}, layout: {margin, ...(names && {legend: false})},
    ...(fixed && {initialState: {axisDomains: {[horizontal ? 'x' : 'y']: {source: 'fixed', domain: [chart.y_min!, chart.y_max!]}}} as Payload['initialState']}),
  };
  const bytes = new Uint8Array(offset);
  columns.forEach((entry, i) => bytes.set(blobs[i], entry.offset!));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32_768) binary += String.fromCharCode(...bytes.subarray(i, i + 32_768));
  return {metadata, bytes, payload: {...metadata, data: btoa(binary)}, rows: longest, names};
}
