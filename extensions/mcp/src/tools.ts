import {SERIES_TYPES} from './chart';

export const APP_URI = 'ui://kvickchart/chart.html';
export const APP_MIME = 'text/html;profile=mcp-app';
export const UI_EXTENSION = 'io.modelcontextprotocol/ui';

const column = (description: string) => ({type: 'string', description});
const chartProperties = {
  title: {type: 'string', description: 'Short title that says what the chart shows'},
  data: {
    type: 'object',
    description: 'Columns of equal length, one array per name. Numbers, text labels, ISO dates (2026-01-31 or 2026-01-31T09:00Z), or null for a missing value. One column per line or bar group.',
    additionalProperties: {type: 'array', items: {type: ['number', 'string', 'null']}},
  },
  x: column('Column for the horizontal position, category or slice name'),
  series: {
    type: 'array', minItems: 1, description: 'What to draw. Several entries share the chart.',
    items: {
      type: 'object', required: ['y'], additionalProperties: false,
      properties: {
        type: {type: 'string', enum: SERIES_TYPES, description: 'Default: line'},
        y: column('Value column. candlestick and ohlc: close. boxplot: median. heatmap and interval: row label.'),
        label: {type: 'string', description: 'Legend name. Default: the y column name'},
        color: {type: 'string', description: 'Hex color. Omit it unless the user asked for one'},
        colors: {type: 'array', items: {type: 'string'}, description: 'pie, radial, interval: hex color per item. heatmap: color scale from low to high'},
        axis: {type: 'string', enum: ['left', 'right'], description: 'right adds a second scale for a different unit'},
        stack: {type: 'string', description: 'bar and area: series with the same name are stacked'},
        width: {type: 'number', description: 'Line width in pixels'},
        dash: {type: 'string', enum: ['solid', 'dot', 'dash', 'long-dash', 'dash-dot', 'long-dash-dot']},
        markers: {type: 'boolean', description: 'line: mark each point'},
        opacity: {type: 'number', minimum: 0, maximum: 1},
        inner_radius: {type: 'number', description: 'pie: 0.6 makes a donut'},
        x: column('Overrides the chart x column for this series'),
        x2: column('interval: end column. x is the start'),
        value: column('heatmap: numeric column that sets the color'),
        open: column('candlestick, ohlc'), high: column('candlestick, ohlc, boxplot, errorbar'), low: column('candlestick, ohlc, boxplot, errorbar'),
        q1: column('boxplot: lower quartile'), q3: column('boxplot: upper quartile'),
      },
    },
  },
  horizontal: {type: 'boolean', description: 'Bars run left to right. Good for long labels'},
  x_label: {type: 'string'}, y_label: {type: 'string'}, y2_label: {type: 'string', description: 'Label of the right axis'},
  y_format: {type: 'string', enum: ['number', 'percent', 'si'], description: 'percent prints 0.25 as 25%. si prints 1500 as 1.5k'},
  y_scale: {type: 'string', enum: ['linear', 'log']},
  y_min: {type: 'number', description: 'Use together with y_max'}, y_max: {type: 'number'},
  height: {type: 'integer', minimum: 160, maximum: 2000, description: 'Pixels. Default: 400'},
};
const required = ['data', 'x', 'series'];

export const TOOLS = [
  {
    name: 'show_chart',
    title: 'Show a chart',
    description: 'Draw an interactive chart in the conversation: line, area, bar, scatter, pie, heatmap, candlestick, box plot and more. Use it when a trend, comparison or distribution is easier to see than to read. Pass the numbers themselves; the tool does not read files.',
    inputSchema: {type: 'object', properties: chartProperties, required, additionalProperties: false},
    annotations: {title: 'Show a chart', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false},
    _meta: {ui: {resourceUri: APP_URI}, 'ui/resourceUri': APP_URI},
  },
  {
    name: 'save_chart',
    title: 'Save a chart as a file',
    description: 'Save the same kind of chart as a new file and return its path. html is an interactive page that works offline, png and svg are images. Use it when the user wants a file, or when this app can open an HTML page but does not display show_chart.',
    inputSchema: {type: 'object', properties: {...chartProperties, format: {type: 'string', enum: ['html', 'png', 'svg'], description: 'Default: html'}}, required, additionalProperties: false},
    annotations: {title: 'Save a chart as a file', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
  },
  {
    // The chart page calls this where the app blocks WebAssembly. Models never see it.
    name: 'draw_chart_svg',
    title: 'Draw a chart image',
    description: 'Draw a chart for the chart page.',
    inputSchema: {
      type: 'object', required: ['chart', 'width', 'height', 'background'], additionalProperties: false,
      properties: {chart: {type: 'object'}, width: {type: 'integer'}, height: {type: 'integer'}, background: {type: 'string'}},
    },
    annotations: {title: 'Draw a chart image', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false},
    _meta: {ui: {visibility: ['app']}},
  },
];
