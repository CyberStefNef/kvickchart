// Drives the built server over stdio, then opens its chart page in sandboxed frames
// with the content policies that real apps use. Needs `node build.mjs` first.
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium, expect} from '@playwright/test';
import {charts} from './charts.mjs';
import {connect, UI} from './client.mjs';

const folder = await mkdtemp(join(tmpdir(), 'kvickchart-mcp-test-'));
const shots = resolve(import.meta.dirname, '../../../output/mcp');
await mkdir(shots, {recursive: true});
const env = {KVICKCHART_OUTPUT_DIR: folder};
const text = result => result.content.find(item => item.type === 'text').text;

// Protocol and tools.
const plain = await connect({env}), app = await connect({env, capabilities: UI});
let browser;
try {
  assert.equal(app.info.protocolVersion, '2025-06-18');
  assert.equal((await app.request('initialize', {protocolVersion: '1999-01-01', capabilities: UI})).protocolVersion, '2025-11-25');
  assert.deepEqual(await app.request('ping'), {});
  assert.equal((await app.raw('no/such/method')).error.code, -32601);
  assert.equal((await app.raw('tools/call', {name: 'nope'})).error.code, -32602);
  const {tools} = await app.request('tools/list');
  assert.deepEqual(tools.map(tool => tool.name), ['show_chart', 'save_chart', 'draw_chart_svg']);
  assert.deepEqual(tools[2]._meta.ui.visibility, ['app']);
  const {contents: [page]} = await app.request('resources/read', {uri: tools[0]._meta.ui.resourceUri});
  assert.equal(page.mimeType, 'text/html;profile=mcp-app');

  for (const [name, chart] of Object.entries(charts)) {
    const result = await plain.call('show_chart', chart);
    assert(!result.isError, `${name}: ${text(result)}`);
    assert.equal(Buffer.from(result.content[1].data, 'base64').subarray(1, 4).toString(), 'PNG', name);
    assert(JSON.stringify(result).length < 100_000, `${name}: Claude cuts off long results`);
  }
  const shown = await app.call('show_chart', charts.line);
  assert.equal(shown.content.length, 1);
  assert.match(text(shown), /2 series, 14 rows/);

  const t3 = await connect({env: {T3CODE_THREAD_ID: 'thread'}});
  assert.equal((await t3.call('show_chart', charts.line)).content.length, 1, 'T3 Code shows the page, so an image would be a duplicate');
  t3.close();

  const mistakes = [
    [{...charts.line, x: 'date'}, /missing column "date"\. Available: day, north, south/],
    [{...charts.line, kind: 'bar'}, /Unknown chart option kind/],
    [{...charts.line, series: [{y: 'north', colour: '#fff'}]}, /Unknown series option colour/],
    [{...charts.line, series: [{y: 'north', type: 'lines'}]}, /Unknown series type "lines"/],
    [{...charts.line, series: [{y: 'day'}]}, /needs numbers, but "day" has "2026-01-01" in row 1/],
    [{...charts.line, data: {day: ['2026-01-01'], north: [1, 2]}, series: [{y: 'north'}]}, /different lengths/],
    [{...charts.candlestick, series: [{type: 'candlestick', y: 'close'}]}, /needs a "open" column/],
    [{...charts.pie, series: [{type: 'pie', y: 'share'}, {type: 'bar', y: 'share'}]}, /cannot be combined/],
    [{...charts.interval, data: {...charts.interval.data, end: [3, 22]}}, /x2 must hold the same kind of values as x/],
    [{...charts.line, y_min: 3}, /both y_min and y_max/], [undefined, /data must map/],
  ];
  for (const [chart, message] of mistakes) {
    const result = await app.call('show_chart', chart);
    assert.equal(result.isError, true);
    assert.match(text(result), message);
  }

  // The schema that models see and the options that the chart accepts are two lists.
  const {properties} = tools[0].inputSchema;
  for (const [chart, options] of [[{...charts.line, wrong: 1}, properties], [{...charts.line, series: [{y: 'north', wrong: 1}]}, properties.series.items.properties]]) {
    const accepted = text(await app.call('show_chart', chart)).split('Use: ')[1].split(', ');
    assert.deepEqual(accepted.sort(), Object.keys(options).sort());
  }

  // Text in the data must stay text in every output.
  const hostile = {title: '</script><img src=x onerror=alert(1)>', data: {name: ['<b>&"', '</script><script>alert(1)</script>'], n: [1, 2]}, x: 'name', series: [{type: 'pie', y: 'n'}]};
  const files = {};
  for (const format of ['html', 'png', 'svg']) files[format] = text(await app.call('save_chart', {...hostile, format})).replace('Saved the chart to ', '');
  const again = text(await app.call('save_chart', {...hostile, format: 'png'}));
  assert(again.endsWith('-2.png'), 'An existing file must not be replaced');
  assert.equal((await readdir(folder)).length, 4);
  assert(!/<(?:b|img|script)\b/.test(await readFile(files.svg, 'utf8')));

  browser = await chromium.launch({channel: 'chromium', args: ['--enable-gpu'],
    ignoreDefaultArgs: ['--hide-scrollbars']}) /* A scrollbar inside a chart is a bug that users see. */;
  const saved = await browser.newPage();
  saved.on('dialog', () => assert.fail('Chart text ran as code'));
  await saved.goto(pathToFileURL(files.html).href);
  await saved.locator('[data-status="rendered"]').waitFor({timeout: 30_000});
  assert.equal(await saved.title(), hostile.title);
  assert.match(await saved.locator('.names').textContent(), /<b>&"33\.3%/);

  // T3 Code's policy, which is the strict default of the MCP Apps specification...
  const strict = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  // ...and that of the reference host.
  const open = "default-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data:; style-src 'self' 'unsafe-inline' blob: data:; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'";
  async function host(policy, {width = 700, theme = 'light', serverTools = true} = {}) {
    const tab = await browser.newPage({viewport: {width: width + 40, height: 620}, colorScheme: theme});
    tab.on('dialog', () => assert.fail('Chart text ran as code'));
    await tab.route('http://host.localhost/**', route => route.request().url().endsWith('/app')
      ? route.fulfill({contentType: 'text/html', body: page.text, headers: {'content-security-policy': policy}})
      : route.fulfill({contentType: 'text/html', body: `<!doctype html><body style="margin:20px"><iframe sandbox="allow-scripts" style="border:0;width:${width}px;height:10px"></iframe>`}));
    await tab.exposeFunction('callServer', (name, args) => app.call(name, args));
    await tab.goto('http://host.localhost/');
    await tab.evaluate(({theme, serverTools}) => {
      const frame = document.querySelector('iframe');
      window.calls = [];
      window.tell = message => frame.contentWindow.postMessage({jsonrpc: '2.0', ...message}, '*');
      window.ready = new Promise(ready => addEventListener('message', async ({source, data}) => {
        if (source !== frame.contentWindow) return;
        window.calls.push(data.method);
        if (data.method === 'ui/initialize') window.tell({id: data.id, result: {protocolVersion: '2026-01-26', hostInfo: {name: 'test', version: '1'},
          hostCapabilities: serverTools ? {serverTools: {}} : {}, hostContext: {theme, displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'],
            styles: {variables: {'--color-background-primary': theme === 'dark' ? '#1b1b1f' : '#fdfcf8',
              '--color-text-secondary': theme === 'dark' ? '#a1a1aa' : '#71717a'}}}}});
        else if (data.method === 'ui/notifications/initialized') ready();
        else if (data.method === 'ui/notifications/size-changed') frame.style.height = `${data.params.height}px`;
        else if (data.method === 'ui/request-display-mode') {
          Object.assign(frame.style, {position: 'fixed', inset: '0', width: '100vw', height: '100vh'});
          window.tell({id: data.id, result: {mode: data.params.mode}});
        } else if (data.method === 'tools/call') window.tell({id: data.id, ...window.broken ? {error: {code: -32000, message: 'Busy'}} : {result: await window.callServer(data.params.name, data.params.arguments)}});
      }));
      frame.src = '/app';
    }, {theme, serverTools});
    await tab.evaluate(() => window.ready);
    const frame = tab.frameLocator('iframe');
    return {tab, frame, show: async chart => {
      await tab.evaluate(chart => window.tell({method: 'ui/notifications/tool-input', params: {arguments: chart}}), chart);
      await frame.locator('[data-status="rendered"], [data-status="picture"]').first().waitFor({timeout: 30_000})
        .catch(async error => {throw new Error(`${error.message}\n${await frame.locator('body').innerText()}`);});
    }};
  }
  // Width of the frame's vertical scrollbar, after the frame has settled.
  const scrollbar = async ({tab, frame}) => {
    await tab.waitForTimeout(500);
    return frame.locator('html').evaluate(html => innerWidth - html.clientWidth);
  };
  const overlap = (frame, first, second) => frame.locator('body').evaluate((_, [first, second]) => {
    const [a, b] = [first, second].map(selector => document.querySelector(selector).getBoundingClientRect());
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  }, [first, second]);
  const height = tab => tab.locator('iframe').evaluate(frame => frame.clientHeight);

  const live = await host(open, {theme: 'dark'});
  await live.show(charts.line);
  assert.equal(await live.frame.locator('[data-status="rendered"]').count(), 1, 'A permissive app gets the live chart');
  assert(await height(live.tab) > 400);
  await live.frame.locator('canvas').hover({position: {x: 300, y: 200}});
  await live.frame.locator('[role="tooltip"]:visible').waitFor();
  assert.match(await live.frame.locator('[role="tooltip"]').innerText(), /North/);
  assert.equal(await scrollbar(live), 0, 'The live chart must not scroll');
  assert(!await overlap(live.frame, '#expand', '.kvick-chart'), 'The full-screen button must not cover the live chart');
  assert(!await overlap(live.frame, '#expand', '#chart button'), 'The full-screen button must not cover Copy PNG');
  await live.tab.screenshot({path: join(shots, 'live-dark.png')});
  // The ends count too: starts one day apart do not make a short axis.
  await live.show({...charts.interval, data: {...charts.interval.data, start: ['2026-01-01', '2026-01-02'], end: ['2026-02-01', '2026-03-01']}});
  await expect(live.frame.locator('.kvick-axis-tick-label', {hasText: 'Design'})).toBeVisible();
  assert(await live.frame.locator('.kvick-axis-tick-label[data-axis-id="x"]').count() > 3, 'The date axis needs enough ticks');
  await live.show(charts.pie);
  await live.frame.locator('.names text').first().waitFor();
  assert.match(await live.frame.locator('.names').textContent(), /North40%/);
  await live.tab.screenshot({path: join(shots, 'live-pie.png')});
  assert(!(await live.tab.evaluate(() => window.calls)).includes('tools/call'));

  for (const theme of ['light', 'dark']) {
    const picture = await host(strict, {theme});
    await picture.show(theme === 'light' ? charts.line : charts.pie);
    assert.equal(await picture.frame.locator('[data-status="picture"] > svg').count(), 1, 'A strict app gets a picture');
    assert.equal(await picture.frame.locator('svg > rect').first().getAttribute('fill'), theme === 'dark' ? '#1b1b1f' : '#fdfcf8');
    assert(await height(picture.tab) > 380);
    await picture.tab.screenshot({path: join(shots, `picture-${theme}.png`)});
    assert.equal(await scrollbar(picture), 0, 'The picture must not scroll');
    assert.equal(await picture.frame.locator('#chart > svg').getAttribute('width'), '692', 'The picture must fill the frame');
    assert(!await overlap(picture.frame, '#expand', '#chart > svg text'), 'The full-screen button must not cover the title');
    if (theme === 'light') {
      const background = color => picture.tab.evaluate(color => window.tell({method: 'ui/notifications/host-context-changed', params: {styles: {variables: {'--color-background-primary': color}}}}), color);
      await picture.tab.evaluate(() => {window.broken = true;});
      await background('#ffffff');
      await picture.frame.getByText('could not be drawn: Busy').waitFor();
      await picture.tab.evaluate(() => {window.broken = false;});
      await background('#fdfcf8');
      await picture.frame.locator('svg > rect[fill="#fdfcf8"]').waitFor({timeout: 10_000});
      // Narrower and dark: the picture is drawn again to fit.
      await picture.tab.evaluate(() => {document.querySelector('iframe').style.width = '420px'; window.tell({method: 'ui/notifications/host-context-changed', params: {theme: 'dark', styles: {variables: {'--color-background-primary': '#101010'}}}});});
      await picture.frame.locator('svg[width="412"] > rect[fill="#101010"]').waitFor({timeout: 10_000});
    }
  }
  const full = await host(strict);
  await full.show(charts.bar);
  const button = full.frame.getByRole('button', {name: 'Open full screen'});
  const expand = full.frame.locator('#expand');
  await full.tab.mouse.move(0, 0);
  await expect(expand, 'The full-screen button is hidden until hover').toHaveCSS('opacity', '0');
  await full.tab.keyboard.press('Tab');
  await expect(expand, 'Keyboard focus shows the full-screen button').toHaveCSS('opacity', '1');
  await full.tab.evaluate(() => document.querySelector('iframe').blur());
  await full.frame.locator('#chart').hover();
  await expect(expand, 'Hover shows the full-screen button').toHaveCSS('opacity', '1');
  await full.tab.screenshot({path: join(shots, 'picture-hover.png')});
  await button.click();
  await full.frame.locator('#chart > svg[height="572"]').waitFor({timeout: 10_000});
  assert.equal(await scrollbar(full), 0, 'The expanded picture must not scroll');
  await full.tab.screenshot({path: join(shots, 'picture-expanded.png')});
  const dark = await host(strict, {theme: 'dark'});
  await dark.show(charts.bar);
  await dark.frame.locator('#chart').hover();
  await dark.tab.waitForTimeout(300);
  await dark.tab.screenshot({path: join(shots, 'picture-hover-dark.png')});
  const alone = await host(strict, {serverTools: false});
  await alone.tab.evaluate(chart => window.tell({method: 'ui/notifications/tool-input', params: {arguments: chart}}), charts.line);
  await alone.frame.getByText('cannot draw interactive charts').waitFor();
  const wrong = await host(open);
  await wrong.tab.evaluate(chart => window.tell({method: 'ui/notifications/tool-input', params: {arguments: chart}}), {...charts.line, x: 'date'});
  await wrong.frame.getByText('missing column "date"').waitFor();
  console.log(`PASS: MCP protocol, ${Object.keys(charts).length} charts, files, live chart and strict-policy picture`);
} finally {
  await browser?.close();
  plain.close();
  app.close();
  await rm(folder, {recursive: true, force: true});
}
