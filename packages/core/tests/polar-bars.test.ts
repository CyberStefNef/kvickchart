import {expect,test} from 'vite-plus/test';
import {validateChartDefinition,type ChartDefinitionInput} from '../src';
const definition=():ChartDefinitionInput=>({axes:[{id:'angle',dimension:'x',type:'number'},{id:'radius',dimension:'y',type:'number'}],panes:[{id:'main',xAxes:['angle'],yAxes:['radius']}],series:[{id:'wind',type:'polar-bar',x:'theta',y:'r',xAxis:'angle',yAxis:'radius',pane:'main',angleUnit:'degrees',angularWidth:15,sectors:[{startAngle:350,endAngle:10,innerRadius:0,outerRadius:20,fill:{color:[0,0,1,1],opacity:.2}}]}]});
const reasons=(d:ChartDefinitionInput)=>validateChartDefinition(d).map(error=>'reason' in error?error.reason:error.code);
test('polar bars accept wrapped sectors, signed radial baselines and shared frames',()=>{
 const d=definition();Object.assign(d.series[0]!,{baseline:-10});expect(reasons(d)).toEqual([]);
 expect(reasons({...d,series:[...d.series,{...d.series[0]!,id:'other'}]})).toEqual([]);
});
test('polar bars that spell out a default share the frame of those that leave it out',()=>{
 const d=definition();
 for(const frame of [{angleUnit:'degrees'},{zeroAngle:-Math.PI/2},{clockwise:true},{outerRadius:.8},{gridLevels:5}])
  expect(reasons({...d,series:[{...d.series[0]!,angleUnit:undefined} as typeof d.series[number],{...d.series[0]!,angleUnit:undefined,...frame,id:'other'} as typeof d.series[number]]})).toEqual([]);
});
test('polar bar invalid widths, radii, units and incompatible panes fail validation',()=>{
 for(const [options,reason] of [
  [{angularWidth:0},'angularWidth must be within one revolution'],
  [{angularWidth:361},'angularWidth must be within one revolution'],
  [{baseline:NaN},'baseline must be finite'],
  [{outerRadius:2},'outerRadius must be in (0,1]'],
  [{angleUnit:'hours'},'invalid angleUnit'],
  [{gridLevels:21},'gridLevels must be an integer in [0,20]'],
  [{sectors:[{startAngle:0,endAngle:400,outerRadius:1}]},'invalid sector angles or radii'],
 ] as const){
  const d=definition();Object.assign(d.series[0]!,options);expect(reasons(d)).toEqual([`series wind ${reason}`]);
 }
 const d=definition();
 for(const frame of [{outerRadius:.5},{gridLevels:3}])expect(reasons({...d,series:[...d.series,{...d.series[0]!,...frame,id:'other'} as typeof d.series[number]]})).toEqual(['wind','other'].map(id=>`${id} polar bars must share axes and frame settings`));
 expect(reasons({...d,axes:[{id:'angle',dimension:'x',type:'category',categories:['N']},d.axes[1]!]})).toEqual(['wind polar bars require linear numeric axes']);
});
