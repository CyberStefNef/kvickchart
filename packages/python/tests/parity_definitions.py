"""Apply the web parity fixture using the real Python API."""
import json
import re
import sys
import kvickchart as kc

fixture=json.load(sys.stdin)
source=kc.define_source({'x':[0.,1.], 'y':[1.,2.], 'other':[2.,3.]})
definition=kc.define_chart(**fixture['definition'])
outputs=[]
for step in fixture['steps']:
    op,args=step['op'],step['args']
    snake=re.sub(r'(?<!^)([A-Z])',r'_\1',op).lower()
    if op=='addAxis':
        key,options=args
        axis=kc.XAxisId(key) if options['dimension']=='x' else kc.YAxisId(key)
        definition=kc.add_axis(definition,axis,**options)
    elif op=='addPane':
        key,options=args
        definition=kc.add_pane(definition,kc.PaneId(key),x_axes=[kc.XAxisId(v) for v in options['xAxes']],y_axes=[kc.YAxisId(v) for v in options['yAxes']])
    elif op=='addSeries':
        key,options=args
        options={re.sub(r'(?<!^)([A-Z])',r'_\1',k).lower():v for k,v in options.items()}
        options.update(x=source.columns[options['x']], y=source.columns[options['y']], x_axis=kc.XAxisId(options['x_axis']),y_axis=kc.YAxisId(options['y_axis']),pane=kc.PaneId(options['pane']))
        definition=kc.add_series(definition,kc.SeriesId(key),**options)
    else:
        args=list(args)
        if op=='removeAxis':
            args[0]=kc.XAxisId(args[0])
        elif op in ('removePane','setPaneXAxes','setPaneYAxes'):
            args[0]=kc.PaneId(args[0])
            if len(args)>1:
                cls=kc.XAxisId if op=='setPaneXAxes' else kc.YAxisId
                args[1]=[cls(v) for v in args[1]]
        else:
            args[0]=kc.SeriesId(args[0])
            if len(args)>1:
                cls=kc.PaneId if op=='setSeriesPane' else kc.XAxisId if op=='setSeriesXAxis' else kc.YAxisId if op=='setSeriesYAxis' else kc.SeriesId
                args[1]=source.columns[args[1]] if op in ('setSeriesX','setSeriesY') else cls(args[1])
        definition=getattr(kc,snake)(definition,*args)
    outputs.append(json.loads(json.dumps(definition)))
print(json.dumps(outputs))
