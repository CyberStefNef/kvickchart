import { expect, test } from "vite-plus/test";
import { defineChart, normalizeChartData, validateChartDefinition, validateChartData } from "../src/index.ts";
const definition = defineChart<{start: number; end: number; lane: string; color: number}>()({
  axes: [{id:"time",dimension:"x",type:"time"},{id:"lane",dimension:"y",type:"category",categories:["A","B"]}],
  panes:[{id:"main",xAxes:["time"],yAxes:["lane"]}],
  series:[{id:"events",type:"interval",x:"start",x2:"end",y:"lane",colorField:"color",colors:[[1,0,0,1],[0,1,0,1]],xAxis:"time",yAxis:"lane",pane:"main"}],
});
test("intervals preserve independent boundaries, duplicate lanes, palette indices and missing endpoints", () => {
  const data = [{start:1,end:10,lane:"A",color:0},{start:3,end:4,lane:"A",color:1},{start:5,end:NaN,lane:"B",color:0}];
  expect(validateChartDefinition(definition)).toEqual([]);
  expect(validateChartData({definition,data})).toEqual([]);
  const { fields } = normalizeChartData({definition,data});
  expect(fields.get("start")).toMatchObject({ values: Float64Array.of(1, 3, 5) });
  expect(fields.get("end")).toMatchObject({ values: Float64Array.of(10, 4, NaN) });
  expect(fields.get("lane")).toMatchObject({ values: Float64Array.of(0, 0, 1) });
  expect(fields.get("color")).toMatchObject({ values: Float64Array.of(0, 1, 0) });
});
test("interval bindings reject missing fields, incompatible axes, invalid height and missing palette", () => {
  const series=definition.series[0]!;
  for(const extra of [{x2:""},{cellHeight:0},{colorField:"color",colors:[]}]) {
    expect(validateChartDefinition<Record<string,unknown>>({...definition,series:[{...series,...extra}]})).not.toEqual([]);
  }
  expect(validateChartDefinition({...definition,axes:[{id:"time",dimension:"x",type:"category",categories:["x"]},definition.axes[1]!]})).not.toEqual([]);
  expect(validateChartData({definition,data:{start:[1,2],end:[3],lane:["A","A"],color:[0,0]}})).not.toEqual([]);
});
