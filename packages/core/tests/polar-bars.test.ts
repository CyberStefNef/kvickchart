import {expect,test} from 'vite-plus/test';
import {validateChartDefinition,type ChartDefinitionInput} from '../src';
const definition=():ChartDefinitionInput=>({axes:[{id:'angle',dimension:'x',type:'number'},{id:'radius',dimension:'y',type:'number'}],panes:[{id:'main',xAxes:['angle'],yAxes:['radius']}],series:[{id:'wind',type:'polar-bar',x:'theta',y:'r',xAxis:'angle',yAxis:'radius',pane:'main',angleUnit:'degrees',angularWidth:15,sectors:[{startAngle:350,endAngle:10,innerRadius:0,outerRadius:20,fill:{color:[0,0,1,1],opacity:.2}}]}]});
test('polar bars accept wrapped sectors, signed radial baselines and shared frames',()=>{
 const d=definition();expect(validateChartDefinition(d)).toEqual([]);
 expect(validateChartDefinition({...d,series:[...d.series,{...d.series[0]!,id:'other'}]})).toEqual([]);
});
test('polar bar invalid widths, radii, units and incompatible panes fail validation',()=>{
 for(const options of [{angularWidth:0},{angularWidth:361},{outerRadius:2},{angleUnit:'hours'},{gridLevels:21},{sectors:[{startAngle:0,endAngle:400,outerRadius:1}]}]){
  const d=definition();Object.assign(d.series[0]!,options);expect(validateChartDefinition(d).length).toBeGreaterThan(0);
 }
 const d=definition();expect(validateChartDefinition({...d,axes:[{id:'angle',dimension:'x',type:'category',categories:['N']},d.axes[1]!]}).length).toBeGreaterThan(0);
});
