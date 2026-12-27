from datetime import datetime, timezone
import json
import math
import struct
import subprocess
import sys
import unittest

import kvickchart as kc


def expected():
    header = json.dumps({'columns': [{'name': 'time', 'length': 3}, {'name': 'value', 'length': 3}],
                         'metadata': {'unit': 'V'}}).encode()
    return b''.join((
        b'KVICK001', struct.pack('<I', len(header)), header,
        struct.pack('<III2d', 0, 2, 2, 5, 6), struct.pack('<IIIBd', 1, 2, 1, 0b01, 1.5),
        struct.pack('<IIId', 0, 1, 1, 8), struct.pack('<III', 1, 1, 0),
        struct.pack('<IIIQ', 0xFFFFFFFF, 0, 0, 4)))


class StreamTests(unittest.TestCase):
    data = {'time': [5, 6, 8], 'value': [1.5, None, math.nan]}

    def test_sends_the_documented_bytes(self):
        self.assertEqual(b''.join(kc.encode_columns(self.data, metadata={'unit': 'V'}, batch_size=2)), expected())

    def test_sends_the_same_bytes_with_and_without_numpy(self):
        code = ('import sys; sys.modules["numpy"] = None; import kvickchart as kc; sys.stdout.buffer.write(b"".join('
                'kc.encode_columns({"time": [5, 6, 8], "value": [1.5, None, None]}, metadata={"unit": "V"}, batch_size=2)))')
        result = subprocess.run([sys.executable, '-c', code], capture_output=True, check=True)
        self.assertEqual(result.stdout, expected())

    def test_takes_dates_and_ranges(self):
        start = datetime(1970, 1, 1, 0, 0, 1, tzinfo=timezone.utc)
        dates = b''.join(kc.encode_columns({'time': [start, start]}))
        self.assertIn(struct.pack('<2d', 1000, 1000), dates)

    def test_describes_even_steps_instead_of_sending_them(self):
        even = b''.join(kc.encode_columns({'x': kc.range_field(step=2, length=3), 'y': [3, 1, 2]}))
        self.assertIn(b'{"name": "x", "length": 3, "start": 0.0, "step": 2.0}', even)
        self.assertNotIn(struct.pack('<3d', 0, 2, 4), even)
        for column in ([1, 2, None], [4, 4, 4], [7]):
            self.assertNotIn(b'"step"', b''.join(kc.encode_columns({'x': column})))

    def test_reports_mistakes_before_the_first_byte(self):
        with self.assertRaisesRegex(ValueError, 'same length'):
            kc.encode_columns({'time': [1, 2], 'value': [1]})
        with self.assertRaisesRegex(TypeError, "'name' has text"):
            kc.encode_columns({'name': ['a', 'b']})
