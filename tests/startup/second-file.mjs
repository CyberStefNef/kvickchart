// The second file of the engine may come late or not at all. Uses the same charts with the whole
// engine in one file and in two, and compares pictures and tooltips.
// KVICKCHART_WASM_PROFILE=wasm pnpm run build && node tests/startup/second-file.mjs
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { assets, buildFixture, compress, launch, server } from "./harness.mjs";

const whole = readFileSync(resolve(import.meta.dirname, "../../packages/wasm-renderer/src/generated/kvickchart_bg.wasm"));
await Promise.all(["one", "two"].map((name) => buildFixture(name, "record")));
for (const url of [...assets.keys()].filter((url) => url.startsWith("/one/") && url.endsWith(".wasm"))) {
  assets.set(url, compress(url.includes("first") ? whole : whole.subarray(0, 8)));
}
server.listen(0, "127.0.0.1");
await once(server, "listening");
const browser = await launch();

async function open(name, chart, second = (route) => route.continue()) {
  const page = await (await browser.newContext({ viewport: { width: 900, height: 500 } })).newPage();
  page.errors = [];
  page.on("pageerror", (error) => page.errors.push(String(error)));
  page.requests = 0;
  await page.context().route("**/kvickchart_rest-*.wasm", (route) => (page.requests++, second(route)));
  await page.goto(`http://127.0.0.1:${server.address().port}/${name}/index.html`);
  await page.evaluate((chart) => { window.testChart = chart; }, chart);
  await page.evaluate(() => window.measure(100));
  page.box = await page.locator("canvas").first().boundingBox();
  return page;
}
const point = (page, x, y) => [page.box.x + page.box.width * x, page.box.y + page.box.height * y];
const tooltip = async (page) => {
  await page.mouse.move(...point(page, 0.3, 0.4));
  await page.mouse.move(...point(page, 0.5, 0.5), { steps: 4 });
  const start = performance.now();
  const box = page.locator('[role="tooltip"]').first();
  await box.waitFor({ timeout: 5000 });
  return { text: await box.innerText(), ms: performance.now() - start };
};
async function gestures(page) {
  const seen = [];
  const look = async () => {
    await page.waitForTimeout(350);
    seen.push((await page.locator("#root").screenshot()).toString("base64"));
  };
  await page.mouse.move(5, 490);
  await look();
  seen.push((await tooltip(page)).text);
  await page.locator("canvas").first().focus();
  await page.mouse.wheel(0, -240);
  await look();
  await page.mouse.down();
  await page.mouse.move(...point(page, 0.4, 0.5), { steps: 4 });
  await page.mouse.up();
  await look();
  for (const key of ["Enter", "ArrowRight", "ArrowRight"]) await page.keyboard.press(key);
  await look();
  return seen;
}

let failed = 0;
let next = 0;
async function check(name, run) {
  try {
    console.log("ok ", name, (await run()) ?? "");
  } catch (error) {
    failed++;
    console.log("BAD", name, String(error).split("\n").slice(0, 3).join(" "));
  }
}
const never = () => {};
const page = await open("two", "line");
const charts = await page.evaluate(() => window.charts);
await page.context().close();

const tests = [
  ...charts.map((chart) => [`${chart}: same as from one file`, async (again) => {
    const [one, two] = await Promise.all([open("one", chart), open("two", chart)]);
    const [a, b] = await Promise.all([gestures(one), gestures(two)]);
    assert.deepEqual(two.errors, []);
    const steps = ["picture", "tooltip", "zoom", "drag", "keyboard"];
    const different = steps.filter((_, i) => a[i] !== b[i]);
    // Two runs with the same engine can differ in a few pixels too, when a zoom comes to rest.
    if (different.length && !again) {
      await Promise.all([one, two].map((page) => page.context().close()));
      return tests.find(([name]) => name === `${chart}: same as from one file`)[1](true);
    }
    assert.deepEqual(different, []);
    assert.equal(new Set(a).size, a.length, "a gesture changed nothing");
    await one.context().close();
    await two.context().close();
  }]),
  ...charts.map((chart) => [`${chart}: picture and hover before the second file`, async () => {
    const page = await open("two", chart, never);
    const { ms } = await tooltip(page);
    assert.equal(page.requests, 1, "the engine waited for the second file");
    await page.context().close();
    return `${Math.round(ms)} ms`;
  }]),
  ["a zoom before the second file waits for it and is not lost", async () => {
    const late = (route) => setTimeout(() => route.continue(), 1200);
    const [one, two] = await Promise.all([open("one", "line"), open("two", "line", late)]);
    const [a, b] = await Promise.all([one, two].map(async (page) => {
      await page.mouse.move(...point(page, 0.5, 0.5));
      await page.locator("canvas").first().focus();
      await page.mouse.wheel(0, -240);
      await page.waitForTimeout(2500);
      return (await page.locator("#root").screenshot()).toString("base64");
    }));
    assert.equal(a, b);
    await one.context().close();
    await two.context().close();
  }],
  ["without a connection the chart stays, and a zoom works when it is back", async () => {
    let online = false;
    const [one, two] = await Promise.all([
      open("one", "line"),
      open("two", "line", (route) => (online ? route.continue() : route.abort())),
    ]);
    await two.waitForTimeout(300);
    const { ms } = await tooltip(two);
    for (const page of [one, two]) {
      await page.mouse.move(...point(page, 0.5, 0.5));
      await page.locator("canvas").first().focus();
      await page.mouse.wheel(0, -240);
    }
    await two.waitForTimeout(1500);
    assert.equal(await two.locator('[data-render-status="rendered"]').count(), 1);
    assert.doesNotMatch(await two.locator("#root").innerText(), /couldn.t/);
    online = true;
    await two.waitForTimeout(5000);
    const [a, b] = await Promise.all([one, two].map(async (page) => (await page.locator("#root").screenshot()).toString("base64")));
    assert.equal(a, b);
    assert.deepEqual(two.errors, []);
    await one.context().close();
    await two.context().close();
    return `tooltip in ${Math.round(ms)} ms`;
  }],
];
try {
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < tests.length) await check(...tests[next++]);
  }));
} finally {
  await browser.close();
  server.close();
}
if (failed) throw new Error(`${failed} checks failed`);
