"""Aware times are shown in their own zone; naive times remain UTC."""
from datetime import date, datetime, timedelta, timezone
from importlib.util import find_spec
import unittest
import warnings
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import kvickchart as kc

try:
    STOCKHOLM, TOKYO = ZoneInfo('Europe/Stockholm'), ZoneInfo('Asia/Tokyo')
except ZoneInfoNotFoundError:
    STOCKHOLM = TOKYO = None
VALUES = [1., 2., 3.]


def hours(zone):
    return [datetime(2025, 7, 1, hour, tzinfo=zone) for hour in (6, 7, 8)]


def zone_of(chart):
    axis = chart._snapshot()[0]['definition']['axes'][0]
    return axis.get('format', {}).get('timeZone')


@unittest.skipUnless(STOCKHOLM, 'no time zone database')
class TimeZoneTests(unittest.TestCase):
    def test_python_datetimes_and_rows(self):
        times = hours(STOCKHOLM)
        for data in ({'t': times, 'y': VALUES}, {'t': [times[0], None, times[2]], 'y': VALUES},
                     [{'t': time, 'y': 1.} for time in times]):
            self.assertEqual(zone_of(kc.plot(data, x='t', y='y')), 'Europe/Stockholm')
        self.assertEqual(zone_of(kc.plot(kc.range_field(start=times[0], step=timedelta(hours=1), length=3), VALUES)), 'Europe/Stockholm')

    def test_naive_utc_and_dates_stay_unchanged(self):
        for times in (hours(None), hours(timezone.utc), hours(ZoneInfo('UTC')), [date(2025, 7, day) for day in (1, 2, 3)]):
            axis = kc.plot(times, VALUES)._snapshot()[0]['definition']['axes'][0]
            self.assertEqual(axis, {'id': 'x', 'dimension': 'x', 'type': 'time'})

    def test_fixed_offsets_use_whole_hour_zones(self):
        for offset, zone in ((timedelta(hours=2), 'Etc/GMT-2'), (timedelta(hours=-5), 'Etc/GMT+5')):
            self.assertEqual(zone_of(kc.plot(hours(timezone(offset)), VALUES)), zone)

    def test_unclear_zones_warn_and_show_utc(self):
        for times, names in ((hours(timezone(timedelta(hours=5, minutes=30))), r'\+05:30'),
                             ([hours(STOCKHOLM)[0], hours(TOKYO)[1]], 'Asia/Tokyo, Europe/Stockholm'),
                             ([hours(STOCKHOLM)[0], hours(None)[1]], 'Europe/Stockholm, UTC')):
            with self.assertWarnsRegex(UserWarning, f"Axis 'x' shows UTC: its times use {names}"):
                self.assertIsNone(zone_of(kc.plot(times, VALUES[:len(times)])))

    def test_every_series_on_the_axis_counts(self):
        chart = kc.plot({'a': hours(STOCKHOLM), 'b': hours(TOKYO), 'y': VALUES}, x='a', y='y')
        self.assertEqual(zone_of(chart.add_series(type='line', x='a', y='y')), 'Europe/Stockholm')
        with self.assertWarnsRegex(UserWarning, 'shows UTC'):
            self.assertIsNone(zone_of(chart.add_series(type='line', x='b', y='y')))

    def test_explicit_format_wins_and_replaced_data_brings_its_zone(self):
        chart = kc.plot({'t': hours(STOCKHOLM), 'y': VALUES}, x='t', y='y')
        self.assertNotIn('format', chart.definition['axes'][0])
        self.assertEqual(zone_of(chart.set_data({'t': hours(TOKYO), 'y': VALUES})), 'Asia/Tokyo')
        definition = chart.definition
        definition['axes'][0]['format'] = {'timeZone': 'UTC'}
        with warnings.catch_warnings():
            warnings.simplefilter('error')
            self.assertEqual(zone_of(chart.with_definition(definition)), 'UTC')
            definition['axes'][0]['format'] = {'locale': 'en-GB'}
            axis = chart.with_definition(definition)._snapshot()[0]['definition']['axes'][0]
        self.assertEqual(axis['format'], {'locale': 'en-GB', 'timeZone': 'Europe/Stockholm'})

    @unittest.skipUnless(find_spec('pandas'), 'optional pandas integration')
    def test_pandas(self):
        import pandas as pd
        index = pd.DatetimeIndex(hours(STOCKHOLM))
        columns = [index, pd.Series(index), pd.Series(hours(STOCKHOLM), dtype=object)]
        if find_spec('pyarrow'):
            columns.append(pd.Series(index).astype('timestamp[ns, tz=Europe/Stockholm][pyarrow]'))
        for column in columns:
            self.assertEqual(zone_of(kc.plot(pd.DataFrame({'t': column, 'y': VALUES}), x='t', y='y')), 'Europe/Stockholm')
        self.assertEqual(zone_of(kc.plot(pd.Series(VALUES, index=index))), 'Europe/Stockholm')
        self.assertEqual(zone_of(kc.plot(index.tz_convert(timezone(timedelta(hours=1))), VALUES)), 'Etc/GMT-1')
        self.assertIsNone(zone_of(kc.plot(index.tz_localize(None), VALUES)))

    @unittest.skipUnless(find_spec('polars'), 'optional Polars integration')
    def test_polars(self):
        import polars as pl
        frame = pl.DataFrame({'t': hours(STOCKHOLM), 'y': VALUES})
        self.assertEqual(zone_of(kc.plot(frame, x='t', y='y')), 'Europe/Stockholm')

    @unittest.skipUnless(find_spec('pyarrow'), 'optional Arrow integration')
    def test_arrow(self):
        import pyarrow as pa
        for name, zone in (('Europe/Stockholm', 'Europe/Stockholm'), ('+02:00', 'Etc/GMT-2'), ('UTC', None)):
            table = pa.table({'t': pa.array(hours(STOCKHOLM), pa.timestamp('us', tz=name)), 'y': VALUES})
            self.assertEqual(zone_of(kc.plot(table, x='t', y='y')), zone)

    @unittest.skipUnless(find_spec('kvickchart._kvickchart_native'), 'native wheel is not installed')
    def test_native_export_shows_local_time(self):
        text = kc.plot(hours(STOCKHOLM), VALUES).to_bytes(format='svg').decode()
        self.assertIn('06:00', text)
        self.assertNotIn('04:00', text)


if __name__ == '__main__':
    unittest.main()
