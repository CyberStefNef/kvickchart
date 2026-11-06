"""Compact fixture creation through the public Chart edit methods."""
import kvickchart as kc


def chart_fixture(data, kind='line', *, x='x', y='y', id='series', theme=None, **options):
    display = {key: options.pop(key) for key in ('title', 'height', 'layout', 'initial_state', 'interaction') if key in options}
    source_options = {key: options.pop(key) for key in ('schema', 'column_names') if key in options}
    definition = kc.define_chart(theme=theme)
    chart = kc.Chart(data=data,definition=definition,**source_options,**display)
    xa,ya,pane=kc.XAxisId('x'),kc.YAxisId('y'),kc.PaneId('main')
    cols=chart.columns
    xref=cols[x] if isinstance(cols,kc.DynamicColumns) else getattr(cols,x)
    yref=cols[y] if isinstance(cols,kc.DynamicColumns) else getattr(cols,y)
    for axis,field,dimension in ((xa,xref.name,'x'),(ya,yref.name,'y')):
        column=chart._columns[field]
        settings={'type':'time'} if column.temporal else {'type':'category','categories':column.categories or list(dict.fromkeys(v for v in column.values if v is not None))} if column.kind=='text' else {}
        chart=chart.add_axis(axis,dimension=dimension,**settings)
    chart=chart.add_pane(pane,x_axes=[xa],y_axes=[ya])
    for field in ('x2','value','color_field','baseline_field','open','high','low','q1','q3'):
        if field in options:
            options[field]=cols[options[field]] if isinstance(cols,kc.DynamicColumns) else getattr(cols,options[field])
    chart=chart.add_series(kc.SeriesId(id),type=kind,x=xref,y=yref,x_axis=xa,y_axis=ya,pane=pane,**options)
    return chart
