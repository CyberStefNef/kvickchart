import { expect, test } from "vite-plus/test";
import { defineChart, normalizeChartData, normalizeChartDefinition, validateChartDefinition, validateChartData } from "../src/index.ts";
const definition = defineChart<{start: number; end: number; lane: string; color: number}>()({
  axes: [{id:"time",dimension:"x",type:"time"},{id:"lane",dimension:"y",type:"category",categories:["A","B"]}],
  panes:[{id:"main",xAxes:["time"],yAxes:["lane"]}],
  series:[{id:"events",type:"interval",x:"start",x2:"end",y:"lane",colorField:"color",colors:[[1,0,0,1],[0,1,0,1]],xAxis:"time",yAxis:"lane",pane:"main"}],
});
test("intervals preserve independent boundaries, duplicate lanes, palette indices and missing endpoints", () => {
  const data = [{start:1,end:10,lane:"A",color:0},{start:3,end:4,lane:"A",color:1},{start:5,end:NaN,lane:"B",color:0}];
  expect(validateChartDefinition(definition)).toEqual([]);
  expect(validateChartData({definition,data})).toEqual([]);
  const model=normalizeChartDefinition(definition);
  expect(model.definition.series[0]!.type).toBe("interval");
  const normalized=normalizeChartData({definition,data});
  expect(normalized.fields.get("end")!.length).toBe(3);
  expect(normalized.fields.get("lane")!.length).toBe(3);
});
test("interval bindings reject missing fields, incompatible axes, invalid height and missing palette", () => {
  const series=definition.series[0]!;
  for(const extra of [{x2:""},{cellHeight:0},{colorField:"color",colors:[]}]) {
    expect(validateChartDefinition<Record<string,unknown>>({...definition,series:[{...series,...extra}]})).not.toEqual([]);
  }
  expect(validateChartDefinition({...definition,axes:[{id:"time",dimension:"x",type:"category",categories:["x"]},definition.axes[1]!]})).not.toEqual([]);
  expect(validateChartData({definition,data:{start:[1,2],end:[3],lane:["A","A"],color:[0,0]}})).not.toEqual([]);
});
