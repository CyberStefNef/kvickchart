export function summarize(rows, group, value) {
  const groups = new Map();
  for (const row of rows) {
    const key = group ? row[group] : "all";
    if (!groups.has(key)) groups.set(key, []);
    if (Number.isFinite(row[value])) groups.get(key).push(row[value]);
  }
  if (!group && !groups.size) groups.set("all", []);
  return Object.fromEntries(
    [...groups].map(([key, samples]) => {
      samples.sort((a, b) => a - b);
      const q = (p) =>
        samples[Math.min(samples.length - 1, Math.floor(samples.length * p))] ??
        0;
      return [
        key,
        {
          count: samples.length,
          p50: q(0.5),
          p95: q(0.95),
          max: q(1),
          over50: samples.filter((x) => x > 50).length,
        },
      ];
    }),
  );
}
export function mouseCommand(event, box) {
  if (event.type.startsWith("key"))
    return {
      method: "Input.dispatchKeyEvent",
      params: {
        type: event.type,
        key: event.key,
        code: event.code,
        modifiers: event.modifiers ?? 0,
        autoRepeat: event.repeat ?? false,
      },
    };
  const types = {
    move: "mouseMoved",
    leave: "mouseMoved",
    down: "mousePressed",
    up: "mouseReleased",
    wheel: "mouseWheel",
  };
  return {
    method: "Input.dispatchMouseEvent",
    params: {
      type: types[event.type],
      x: box.x + event.x * box.width,
      y: box.y + event.y * box.height,
      modifiers: event.modifiers ?? 0,
      buttons: event.buttons ?? 0,
      button:
        event.type === "move" ||
        event.type === "leave" ||
        event.type === "wheel"
          ? "none"
          : ["left", "middle", "right", "back", "forward"][event.button ?? 0],
      ...(event.type === "down" || event.type === "up"
        ? { clickCount: event.clickCount || 1 }
        : {}),
      ...(event.type === "wheel"
        ? { deltaX: event.deltaX, deltaY: event.deltaY }
        : {}),
    },
  };
}
export function countLiveRenders(requests, events, performanceRun, lastInputAt, browserEnd) {
  const heldButtons = events.findLast(event => event.buttons !== undefined)?.buttons;
  // Correctness may wait for refinement while the gesture remains held.
  // Performance still requires completion during the authored input window.
  const end = !performanceRun && heldButtons ? browserEnd : lastInputAt;
  return requests.filter(request => {
    const presented = request.type === "render"
      ? request.stats?.renderer?.presented !== false
      : request.type === "axisDomainProposal" && request.previewPresented === true;
    return presented && request.end <= end && !request.error;
  }).length;
}

export function checkBudgets(budget, metrics, performanceRun) {
  const failures = [];
  if (!performanceRun) return failures;
  if (metrics.dispatch.p95 > budget.dispatchP95Ms)
    failures.push(
      `dispatch p95 ${metrics.dispatch.p95.toFixed(1)} ms > ${budget.dispatchP95Ms} ms; input cadence invalid`,
    );
  for (const [metric, limit] of [
    ["p95", budget.inputFrameP95Ms],
    ["max", budget.inputFrameMaxMs],
  ]) {
    if (limit === undefined) continue;
    const actual = metrics.inputFrameIntervals;
    if (!actual?.count || !Number.isFinite(actual[metric]))
      failures.push(`missing input frame ${metric} measurements`);
    else if (actual[metric] > limit)
      failures.push(
        `input frame ${metric}: ${actual[metric].toFixed(1)} ms > ${limit} ms`,
      );
  }
  for (const [metric, limit] of [
    ["p95", budget.chartFrameP95Ms],
    ["max", budget.chartFrameMaxMs],
  ]) {
    if (limit === undefined) continue;
    const actual = metrics.chartFrameIntervals;
    if (!actual?.completedFrames || !Number.isFinite(actual[metric]))
      failures.push(`missing chart GPU frame ${metric} measurements`);
    else if (actual[metric] > limit)
      failures.push(
        `chart GPU frame ${metric}: ${actual[metric].toFixed(1)} ms > ${limit} ms`,
      );
  }
  for (const [type, limits] of Object.entries(budget.requests ?? {})) {
    const actual = metrics.requests[type];
    if (!actual?.count) {
      failures.push(`missing metric for required ${type} requests`);
      continue;
    }
    for (const [metric, max] of [
      ["p95", limits.p95Ms],
      ["max", limits.maxMs],
    ])
      if (max !== undefined && actual[metric] > max)
        failures.push(
          `${type} ${metric}: ${actual[metric].toFixed(1)} ms > ${max} ms`,
        );
  }
  for (const [name, regex, max] of [
    ["worker", /worker/i, budget.workerTaskMaxMs],
    ["main", /^CrRendererMain$/, budget.mainTaskMaxMs],
  ]) {
    if (max === undefined) continue;
    const rows = Object.entries(metrics.tasks ?? {}).filter(([thread]) =>
      regex.test(thread),
    );
    if (!rows.length) {
      failures.push(`missing ${name} task measurements`);
      continue;
    }
    const actual = Math.max(...rows.map(([, stats]) => stats.max));
    if (actual > max)
      failures.push(`${name} task max: ${actual.toFixed(1)} ms > ${max} ms`);
  }
  return failures;
}

export function chartFrameIntervals(events, start, end) {
  const times = events
    .filter(
      (e) =>
        e.name === "kvickchart:frame-completed" && e.ts >= start && e.ts <= end,
    )
    .map((e) => e.ts)
    .sort((a, b) => a - b);
  const boundaries = [start, ...times, end];
  const intervals = boundaries
    .slice(1)
    .map((t, i) => ({ ms: (t - boundaries[i]) / 1000 }));
  return {
    ...summarize(intervals, null, "ms").all,
    completedFrames: times.length,
  };
}
