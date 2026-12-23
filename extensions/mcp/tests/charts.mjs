const days = Array.from({length: 14}, (_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`);
const names = ['North', 'South', 'East', 'West'];
/** One realistic call per chart type. */
export const charts = {
  line: {title: 'Orders per day', data: {day: days, north: [4, 6, 5, 8, 7, 9, 11, 10, 12, 11, 13, 15, 14, 16], south: [3, 3, 7, 6, 5, 6, null, 9, 7, 8, 10, 9, 11, 12]}, x: 'day', series: [{y: 'north', label: 'North'}, {y: 'south', label: 'South', dash: 'dash'}], y_label: 'Orders'},
  bar: {title: 'Revenue by region', data: {region: names, y2025: [120, 90, 60, 80], y2026: [150, 95, 85, 70]}, x: 'region', series: [{type: 'bar', y: 'y2025', label: '2025'}, {type: 'bar', y: 'y2026', label: '2026'}], y_format: 'si'},
  years: {title: 'Bars over years', data: {year: [2023, 2024, 2025, 2026], total: [10, 14, 13, 19]}, x: 'year', series: [{type: 'bar', y: 'total'}]},
  horizontal: {title: 'Support topics', data: {topic: ['Billing and invoices', 'Login', 'Exports'], count: [42, 31, 12]}, x: 'topic', series: [{type: 'bar', y: 'count'}], horizontal: true},
  stacked: {title: 'Traffic', data: {day: days, web: days.map((_, i) => 10 + i), app: days.map((_, i) => 5 + i % 4)}, x: 'day', series: [{type: 'area', y: 'web', stack: 'all'}, {type: 'area', y: 'app', stack: 'all'}]},
  combined: {title: 'Revenue and margin', data: {month: ['2026-01', '2026-02', '2026-03'], revenue: [100, 130, 125], margin: [.2, .24, .22]}, x: 'month', series: [{type: 'bar', y: 'revenue'}, {type: 'line', y: 'margin', axis: 'right', markers: true}]},
  scatter: {title: 'Height and weight', data: {height: [160, 172, 181, 168], weight: [55, 70, 84, 66]}, x: 'height', series: [{type: 'scatter', y: 'weight'}]},
  pie: {title: 'Share', data: {name: names, share: [40, 30, 20, 10]}, x: 'name', series: [{type: 'pie', y: 'share', inner_radius: .6}]},
  heatmap: {title: 'Activity', data: {day: ['Mon', 'Tue', 'Mon', 'Tue'], hour: ['9', '9', '10', '10'], n: [1, 4, 3, 8]}, x: 'day', series: [{type: 'heatmap', y: 'hour', value: 'n'}]},
  candlestick: {title: 'Price', data: {day: days.slice(0, 3), open: [10, 11, 12], high: [12, 13, 13], low: [9, 10, 10], close: [11, 12, 11]}, x: 'day', series: [{type: 'candlestick', y: 'close', open: 'open', high: 'high', low: 'low'}]},
  ohlc: {title: 'Price', data: {day: days.slice(0, 3), open: [10, 11, 12], high: [12, 13, 13], low: [9, 10, 10], close: [11, 12, 11]}, x: 'day', series: [{type: 'ohlc', y: 'close', open: 'open', high: 'high', low: 'low'}]},
  boxplot: {title: 'Response time', data: {team: ['A', 'B'], low: [1, 2], q1: [2, 3], median: [3, 4], q3: [5, 6], high: [8, 9]}, x: 'team', series: [{type: 'boxplot', y: 'median', low: 'low', q1: 'q1', q3: 'q3', high: 'high'}]},
  errorbar: {title: 'Estimate', data: {n: [1, 2, 3], mean: [5, 6, 7], low: [4, 5, 6], high: [6, 7, 9]}, x: 'n', series: [{type: 'errorbar', y: 'mean', low: 'low', high: 'high'}, {type: 'scatter', y: 'mean'}]},
  interval: {title: 'Plan', data: {task: ['Design', 'Build'], start: ['2026-01-01', '2026-01-10'], end: ['2026-01-12', '2026-02-01']}, x: 'start', series: [{type: 'interval', y: 'task', x2: 'end'}]},
  radar: {title: 'Skills', data: {skill: ['Speed', 'Range', 'Cost', 'Comfort'], a: [3, 4, 2, 5]}, x: 'skill', series: [{type: 'radar', y: 'a'}]},
  radial: {title: 'Progress', data: {goal: ['Sales', 'Support'], done: [70, 45]}, x: 'goal', series: [{type: 'radial', y: 'done'}]},
  manyBars: {title: 'Sixty days', data: {day: Array.from({length: 60}, (_, i) => new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10)), n: Array.from({length: 60}, (_, i) => 5 + i % 9)}, x: 'day', series: [{type: 'bar', y: 'n'}]},
  radarTwo: {title: 'Two teams', data: {skill: ['Speed', 'Range & reach', 'Cost', 'Comfort', 'Support'], a: [3, 4, 2, 5, 4], b: [4, 2, 5, 3, 3]}, x: 'skill', series: [{type: 'radar', y: 'a', label: 'Team A'}, {type: 'radar', y: 'b', label: 'Team B'}]},
  polar: {title: 'Wind', data: {angle: [0, 90, 180, 270], speed: [4, 7, 3, 5]}, x: 'angle', series: [{type: 'polar-bar', y: 'speed'}]},
};
