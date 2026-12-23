from datetime import datetime, timezone
from pathlib import Path
from typing_extensions import assert_type
import kvickchart as kc

class Measurements(kc.Schema):
    time: kc.Column[datetime]
    actual: kc.Column[float]
    estimate: kc.Column[float | None]
    category: kc.Column[str]
    gross_profit: kc.Column[float] = kc.column('gross profit', float)

frame = {'time':[datetime(2025,1,1,tzinfo=timezone.utc)], 'actual':[1.0], 'estimate':[2.0], 'category':['A'], 'gross profit':[3.0]}
source = kc.define_source(frame,schema=Measurements)
_checked_source = assert_type(source,kc.Source[Measurements])
_checked_column = assert_type(source.columns.time,kc.Column[datetime])
time = kc.XAxisId('time')
value = kc.YAxisId('value')
main = kc.PaneId('main')
trend = kc.SeriesId('trend')
candle = kc.SeriesId('candle')
definition = source.define_chart()
definition = kc.add_axis(definition,time,label='Time',format={'time_zone':'UTC'},scale={'type':'time'})
definition = kc.add_axis(definition,value)
definition = kc.add_pane(definition,main,x_axes=[time],y_axes=[value])
definition = kc.add_series(definition,trend,type='line',x=source.columns.time,y=source.columns.estimate,x_axis=time,y_axis=value,pane=main,curve='step-after',stroke={'width':2})
definition = kc.add_series(definition,candle,type='candlestick',x=source.columns.time,y=source.columns.actual,x_axis=time,y_axis=value,pane=main,open=source.columns.gross_profit,high=source.columns.actual,low=source.columns.estimate)
definition = kc.set_series_y(definition,trend,source.columns.actual)
definition = kc.move_series_before(definition,candle,trend)
definition = kc.remove_series(definition,candle)
_checked_definition = assert_type(definition,kc.ChartDefinitionInput)
chart = kc.Chart(data=source,definition=definition,title='Typed chart')
_checked_chart = assert_type(chart,kc.Chart[Measurements])
view = chart.show()
if view is not None:
    view.close()
saved_path = chart.save(Path('chart.png'))
_checked_path = assert_type(saved_path,Path)
chart = chart.set_data(frame)
raw = kc.plot([1.0,2.0],kind='scatter',marker={'radius':3})

simple = source.define_chart()
simple = kc.add_series(simple,type='line',x=source.columns.time,y=source.columns.actual)
simple = kc.add_series(simple,type='scatter',x=source.columns.time,y=source.columns.actual,marker={'radius':2})
simple_chart = kc.Chart(data=source,definition=simple)

owned = kc.Chart(data=frame,schema=Measurements,title='One chart')
_checked_owned = assert_type(owned,kc.Chart[Measurements])
_checked_owned_column = assert_type(owned.columns.actual,kc.Column[float])
owned = owned.add_series(trend,type='line',x=owned.columns.time,y=owned.columns.actual,curve='linear')
owned = owned.add_series(type='scatter',x=owned.columns.time,y=owned.columns.estimate,marker={'radius':2})
owned = owned.set_series_y(trend,owned.columns.estimate)
owned = owned.remove_series(trend)
_checked_owned_result = assert_type(owned,kc.Chart[Measurements])
custom = kc.Chart(data=source)
custom = custom.add_axis(time,type='time')
custom = custom.add_axis(value)
custom = custom.add_pane(main,x_axes=[time],y_axes=[value])
custom = custom.add_series(trend,type='line',x=custom.columns.time,y=custom.columns.actual,x_axis=time,y_axis=value,pane=main)
custom = custom.move_series_before(trend,trend)

owned = owned.with_options(theme={'background':'#fff','grid':{'horizontal':True}},height=600)

# Browser-free export and the explicit native window preserve the public types.
native_path = chart.save(Path('chart.svg'), width=1920, backend='native')
_checked_native_path = assert_type(native_path, Path)
png_bytes = chart.to_bytes(format='png', width=1920, height=600, scale=2)
_checked_png_bytes = assert_type(png_bytes, bytes)
native_view = chart.show(renderer='native')
if native_view is not None:
    native_view.close()

# Frozen export jobs retain the public native result type.
frozen_export: kc.NativeFigure = chart.freeze(width=640, css=".kvick-chart{--kvick-background:white}")
by_name = kc.plot({'time':[0.],'a':[1.],'b':[2.]},x='time',y=['a','b'])
by_name = by_name.add_series(type='line',x='time',y='a',stroke={'width':2})
by_name = by_name.with_options(initial_state={'axis_domains':{'x':{'source':'fixed','domain':(0.,1.)}},'series_visibility':{'line-1':True}})
polar: kc.PolarBarOptions = {'angular_width':30.}
