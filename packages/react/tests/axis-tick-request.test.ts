import { expect, test } from "vite-plus/test";
import { normalizeChartDefinition } from "@kvickchart/core";
import { axisTickRequestKey } from "../src/internal/axis-tick-request.ts";

test("stream snapshots with unchanged axes reuse the native tick request", () => {
  const { definition } = normalizeChartDefinition({
    axes: [
      { id: "time", type: "time", dimension: "x" },
      { id: "value", type: "number", dimension: "y" },
    ],
    panes: [{ id: "main", xAxes: ["time"], yAxes: ["value"] }],
    series: [],
  });
  const axis = definition.axes[0]!;
  const rect = { paneId: "main", x: 0, y: 0, width: 500, height: 300 };
  const domain = [0, 100] as const;
  const key = axisTickRequestKey(axis, domain, rect, undefined);
  // React/core can publish fresh objects after every append or resolved-domain update.
  expect(
    axisTickRequestKey({ ...axis }, [...domain], { ...rect }, undefined),
  ).toBe(key);
  expect(axisTickRequestKey(axis, [0, 200], rect, undefined)).not.toBe(key);
  expect(
    axisTickRequestKey(axis, domain, { ...rect, width: 800 }, undefined),
  ).not.toBe(key);
  expect(axisTickRequestKey(axis, domain, rect, 10)).not.toBe(key);
  expect(
    axisTickRequestKey(
      { ...axis, scale: { ...axis.scale, reverse: !axis.scale.reverse } },
      domain,
      rect,
      undefined,
    ),
  ).not.toBe(key);
});


test("polar frame rotation and units invalidate ticks without changing data domains", () => {
 const {definition}=normalizeChartDefinition({axes:[{id:"angle",dimension:"x"}],panes:[],series:[]});
 const axis=definition.axes[0]!;const rect={paneId:"main",x:0,y:0,width:400,height:400};
 expect(axisTickRequestKey(axis,[0,360],rect,undefined,["degrees",0])).not.toBe(axisTickRequestKey(axis,[0,360],rect,undefined,["degrees",Math.PI/2]));
});
