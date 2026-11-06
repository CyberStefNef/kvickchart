import kvickchart as kc

class Measurements(kc.Schema):
    time: kc.Column[float]
    value: kc.Column[float]
    label: kc.Column[str]

source = kc.define_source({'time':[0.], 'value':[1.], 'label':['A']},schema=Measurements)
definition = source.define_chart()
x = kc.XAxisId('x')
y = kc.YAxisId('y')
pane = kc.PaneId('main')
series = kc.SeriesId('s')
unknown = source.columns.misspelled  # expect: unknown-column
bad_y = kc.add_series(definition,series,type='line',x=source.columns.time,y=source.columns.label,x_axis=x,y_axis=y,pane=pane)  # expect: wrong-column-kind
bad_key = kc.add_series(definition,series,type='line',x='time',y=source.columns.value,x_axis=x,y_axis=y,pane=pane)  # expect: untyped-field-key
bad_option = kc.add_axis(definition,x,storke={'width':2})  # expect: unknown-option
bad_curve = kc.add_series(definition,series,type='line',x=source.columns.time,y=source.columns.value,x_axis=x,y_axis=y,pane=pane,curve='smooth-ish')  # expect: invalid-enum
bad_scale = kc.add_axis(definition,x,scale={'type':'exponential'})  # expect: invalid-scale
bad_candle = kc.add_series(definition,series,type='candlestick',x=source.columns.time,y=source.columns.value,x_axis=x,y_axis=y,pane=pane)  # expect: required-financial-fields
kc.add_axis(definition,x,label='Time')  # expect: unused-builder
kc.define_chart()  # expect: unused-factory
source.columns.value = source.columns.value  # expect: readonly-column
bad_axis = kc.add_axis(definition,'x')  # expect: untyped-axis-id
bad_direction = kc.add_axis(definition,x,dimension='y')  # expect: wrong-axis-dimension
bad_binding = kc.add_series(definition,series,type='line',x=source.columns.time,y=source.columns.value,x_axis=y,y_axis=y,pane=pane)  # expect: wrong-axis-binding
bad_pane = kc.add_pane(definition,pane,x_axes=[y],y_axes=[y])  # expect: wrong-pane-axis
bad_pane_id = kc.add_pane(definition,'main',x_axes=[x],y_axes=[y])  # expect: untyped-pane-id
bad_series_id = kc.remove_series(definition,'s')  # expect: untyped-series-id
old_factory = kc.chart({})  # expect: removed-chart-factory
kc.show()  # expect: removed-global-show

bad_default_field = kc.add_series(definition,type='line',x=source.columns.time,y=source.columns.label)  # expect: default-wrong-column-kind
bad_default_key = kc.add_series(definition,type='line',x='time',y=source.columns.value)  # expect: default-untyped-field
bad_default_option = kc.add_series(definition,type='line',x=source.columns.time,y=source.columns.value,storke={'width':2})  # expect: default-unknown-option
kc.add_series(definition,type='line',x=source.columns.time,y=source.columns.value)  # expect: unused-default-builder

chart = kc.Chart(data={'time':[0.], 'value':[1.], 'label':['A']},schema=Measurements)
unknown_chart_column = chart.columns.typo  # expect: chart-unknown-column
bad_chart_y = chart.add_series(type='line',x=chart.columns.time,y=chart.columns.label)  # expect: chart-wrong-kind
bad_chart_key = chart.add_series(type='line',x='time',y=chart.columns.value)  # expect: chart-untyped-key
bad_chart_option = chart.add_series(type='line',x=chart.columns.time,y=chart.columns.value,storke={'width':2})  # expect: chart-unknown-option
bad_chart_direction = chart.add_series(type='line',x=chart.columns.time,y=chart.columns.value,x_axis=y)  # expect: chart-wrong-axis
bad_chart_candle = chart.add_series(type='candlestick',x=chart.columns.time,y=chart.columns.value)  # expect: chart-required-financial-fields
bad_chart_axis = chart.add_axis('x')  # expect: chart-untyped-axis
chart.add_series(type='line',x=chart.columns.time,y=chart.columns.value)  # expect: unused-chart-builder
kc.Chart(data={'x':[0.],'y':[1.]})  # expect: unused-chart-factory
chart.columns.value = chart.columns.value  # expect: chart-readonly-column
chart.height = 600  # expect: chart-readonly-config
