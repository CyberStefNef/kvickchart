"""Representative real engine charts, shared by browser and kernel checks."""
from datetime import datetime, timezone, timedelta
import json
from pathlib import Path
import kvickchart as kc


from chart_fixture import chart_fixture


def cases():
    numeric = {'x':[0,1,2,3],'y':[2,4,3,5]}
    for kind in ('line','scatter','bar','area'):
        yield kind, chart_fixture(numeric,kind,title=kind,layout={'legend':True})
    yield 'interval', chart_fixture({'x':[0,2,4],'end':[1,3,5],'lane':['A','B','A']},'interval',x='x',y='lane',x2='end',layout={'legend':True})
    yield 'heatmap', chart_fixture({'x':['A','B','A','B'],'y':['U','U','V','V'],'v':[1,2,3,4]},'heatmap',value='v',layout={'legend':True})
    for kind in ('pie','radar','radial'):
        yield kind, chart_fixture({'category':['A','B','C'],'value':[2,4,3]},kind,x='category',y='value',layout={'legend':True})
    yield 'polar-bar', chart_fixture({'x':[0,90,180,270],'y':[2,4,3,5]},'polar-bar',angle_unit='degrees',angular_width=60,sectors=[{'start_angle':350,'end_angle':10,'outer_radius':5,'fill':{'color':'#dc2626','opacity':.2}}],layout={'legend':True})
    financial={'time':[datetime(2025,1,1,tzinfo=timezone.utc)+timedelta(days=i) for i in range(3)],'close':[4,3,5],'open':[3,4,3],'high':[5,5,6],'low':[2,2,2]}
    for kind in ('candlestick','ohlc'):
        yield kind, chart_fixture(financial,kind,x='time',y='close',open='open',high='high',low='low',layout={'legend':True})
    yield 'dark', chart_fixture(numeric,'line',theme={'background':'#111827'})
    yield 'boxplot', chart_fixture({'x':[0,1],'median':[3,4],'low':[1,2],'q1':[2,3],'q3':[4,5],'high':[5,6]},'boxplot',y='median',low='low',q1='q1',q3='q3',high='high',layout={'legend':True})
    yield 'errorbar', chart_fixture({'x':[0,1],'y':[3,4],'low':[2,3],'high':[4,5]},'errorbar',low='low',high='high',layout={'legend':True})
    chart=kc.Chart(data=numeric)
    chart=chart.add_series(type='line',x=chart.columns.x,y=chart.columns.y,label='Trend')
    chart=chart.add_series(type='scatter',x=chart.columns.x,y=chart.columns.y,label='Samples')
    yield 'default-composition',chart
    source=kc.define_source({'x':[0,1,2,3],'a':[1,4,2,5],'b':[3,2,5,4],'volume':[2,4,3,5]})
    time,price,volume=kc.XAxisId('time'),kc.YAxisId('price'),kc.YAxisId('volume')
    price_pane,volume_pane=kc.PaneId('price'),kc.PaneId('volume')
    chart=kc.Chart(data=source,title='Composed chart',height=640,layout={'pane_weights':{'price':2,'volume':1}},interaction={'wheel_zoom_mode':'xy'})
    chart=chart.add_axis(time,label='Time')
    chart=chart.add_axis(price,label='Price')
    chart=chart.add_axis(volume,side='right',label='Volume')
    chart=chart.add_pane(price_pane,x_axes=[time],y_axes=[price])
    chart=chart.add_pane(volume_pane,x_axes=[time],y_axes=[volume])
    chart=chart.add_series(kc.SeriesId('trend'),type='line',x=chart.columns.x,y=chart.columns.a,x_axis=time,y_axis=price,pane=price_pane,color='#2563eb',transforms=[{'type':'window','field':'y','operation':'mean','size':2}])
    chart=chart.add_series(kc.SeriesId('observations'),type='scatter',x=chart.columns.x,y=chart.columns.b,x_axis=time,y_axis=price,pane=price_pane,color='#dc2626')
    chart=chart.add_series(kc.SeriesId('volume-bars'),type='bar',x=chart.columns.x,y=chart.columns.volume,x_axis=time,y_axis=volume,pane=volume_pane)
    yield 'mixed-panes',chart
    source=kc.define_source({'category':['A','B','C'],'a':[1,2,3],'b':[2,3,1]})
    x,y,p=kc.XAxisId('x'),kc.YAxisId('y'),kc.PaneId('main')
    definition=source.define_chart(theme={'background':kc.color('#fff'),'palette':[kc.color('#2563eb'),kc.color('#dc2626')]})
    definition=kc.add_axis(definition,x,type='category',categories=['A','B','C'])
    definition=kc.add_axis(definition,y)
    definition=kc.add_pane(definition,p,x_axes=[x],y_axes=[y])
    for name in ('a','b'):
        definition=kc.add_series(definition,kc.SeriesId(name),type='bar',x=source.columns.category,y=source.columns[name],x_axis=x,y_axis=y,pane=p,stack='total',stack_mode='percent')
    yield 'stacked-category',kc.Chart(data=source,definition=definition)
    source=kc.define_source(numeric)
    left,right=kc.PaneId('left'),kc.PaneId('right')
    definition=source.define_chart()
    definition=kc.add_axis(definition,x)
    definition=kc.add_axis(definition,y)
    definition=kc.add_pane(definition,left,x_axes=[x],y_axes=[y])
    definition=kc.add_pane(definition,right,x_axes=[x],y_axes=[y])
    for pane,kind in ((left,'scatter'),(right,'area')):
        definition=kc.add_series(definition,kc.SeriesId(kind),type=kind,x=source.columns.x,y=source.columns.y,x_axis=x,y_axis=y,pane=pane)
    yield 'horizontal-panes',kc.Chart(data=source,definition=definition,layout={'direction':'horizontal'},height=400)

    from importlib.util import find_spec
    if find_spec('numpy'):
        import numpy as np
        data = np.array([(1., 3.), (2., 2.), (3., 4.)], dtype=[('x', 'f8'), ('y', 'f8')])
        yield 'numpy', kc.plot(data, x='x', y='y', kind='scatter')
    if find_spec('pandas'):
        import pandas as pd
        data = pd.DataFrame({'label': pd.Categorical(['A', 'B', 'C']), 'value': pd.Series([1, None, 3], dtype='Int64')})
        yield 'pandas', kc.plot(data, x='label', y='value', kind='bar')
    if find_spec('polars'):
        import polars as pl
        data = pl.DataFrame({'time': [datetime(2025, 1, 1, tzinfo=timezone.utc) + timedelta(days=i) for i in range(3)], 'value': [2., 3., 1.]})
        yield 'polars', kc.plot(data, x='time', y='value', kind='area')
    if find_spec('polars'):
        import polars as pl
        class TypedPolars(kc.Schema):
            time: kc.Column[float]
            value: kc.Column[float]
        typed = kc.Chart(data=pl.DataFrame({'time':[0.,1.,2.],'value':[2.,4.,3.]}),schema=TypedPolars)
        typed = typed.add_series(type='line',x=typed.columns.time,y=typed.columns.value)
        yield 'typed-polars', typed
    if find_spec('pandas'):
        import pandas as pd
        class TypedPandas(kc.Schema):
            time: kc.Column[datetime]
            value: kc.Column[float]
        typed = kc.Chart(data=pd.DataFrame({'time':pd.date_range('2025-01-01',periods=3,tz='UTC'),'value':[1.,3.,2.]}),schema=TypedPandas)
        typed = typed.add_series(type='scatter',x=typed.columns.time,y=typed.columns.value)
        yield 'typed-pandas', typed
    if find_spec('pyarrow'):
        import pyarrow as pa
        data = pa.table({'x': [0, 2, 4], 'end': [1, 3, 5], 'lane': pa.array(['A', 'B', 'A']).dictionary_encode()})
        yield 'arrow', chart_fixture(data,'interval',x='x',y='lane',x2='end')
    if find_spec('xarray'):
        import xarray as xr
        data = xr.Dataset({'value': ('time', [1., 3., 2.])}, coords={'time': [0, 1, 2]})
        yield 'xarray', kc.plot(data, x='time', y='value', kind='scatter')


def write_cases(destination):
    destination.mkdir(parents=True, exist_ok=True)
    manifest = []
    for name, chart in cases():
        spec, _ = chart._snapshot()
        (destination / (name + '.html')).write_text(chart._repr_html_())
        manifest.append({'name': name, 'types': [s['type'] for s in spec['definition']['series']], 'panes': [p['id'] for p in spec['definition']['panes']], 'columns': [c['name'] for c in spec['columns']]})
    (destination / 'manifest.json').write_text(json.dumps(manifest, indent=2))
    print(f'Prepared {len(manifest)} real chart cases: {destination}')


if __name__ == '__main__':
    write_cases(Path(__file__).resolve().parents[3] / 'output/python-native/composition')
