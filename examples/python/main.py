import math
from array import array

import kvickchart as kc


class Measurements(kc.Schema):
    sample: kc.Column[float]
    signal: kc.Column[float]


values = array('d', (math.sin(i * 0.01) for i in range(1_000)))
chart = kc.Chart(data={'sample': kc.range_field(length=len(values)), 'signal': values},
                 schema=Measurements, title='My typed chart')
chart = chart.add_series(type='line', x=chart.columns.sample, y=chart.columns.signal,
                         label='Signal', color='#2563eb')
chart = chart.add_series(type='scatter', x=chart.columns.sample, y=chart.columns.signal,
                         label='Samples', marker={'radius': 2})
view = chart.show()

print('Python continues after show(). The chart belongs to its viewer.')
# Optional explicit export: saved_path = chart.save('chart.png')
