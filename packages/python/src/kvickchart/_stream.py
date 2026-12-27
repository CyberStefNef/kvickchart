"""Sends columns to `useWasmStream` in a web page. See docs/streaming-sources.md for the format."""
from array import array
import json
import math
import struct
import sys

from . import _spec


def encode_columns(data, *, metadata=None, batch_size=50_000):
    """Yield the bytes of columns of numbers or dates that `useWasmStream` loads in React.

    `data` is a dataframe or a mapping of equally long columns. None and NaN are gaps, and
    dates become epoch milliseconds. A column with even steps, such as most times, only sends its
    start and step. `metadata` is anything small that JSON can hold.
    """
    if _spec.integer(batch_size) is None or batch_size < 1:
        raise ValueError('batch_size must be a whole number above 0')
    store = _spec.columns(data)
    columns = {name: _numbers(name, store[name]) for name in store}
    lengths = {name: len(values) for name, values in columns.items()}
    if len(set(lengths.values())) > 1:
        raise ValueError(f'Every column needs the same length: {lengths}')
    steps = {name: _even_steps(values) for name, values in columns.items()}
    header = json.dumps({'columns': [{'name': name, 'length': length, **steps[name]} for name, length in lengths.items()],
                         'metadata': metadata}, allow_nan=False).encode()
    # Mistakes above are raised here, not after the response has started.
    sent = [values for name, values in columns.items() if not steps[name]]
    return _frames(header, sent, next(iter(lengths.values())) if sent else 0, batch_size)


def _frames(header, columns, length, batch_size):
    yield b'KVICK001' + struct.pack('<I', len(header)) + header
    total = 0
    for start in range(0, length, batch_size):
        batch = []
        for index, values in enumerate(columns):
            part = values[start:start + batch_size]
            count, bitmap, body = _pack(part)
            batch.append(struct.pack('<III', index, len(part), count))
            if 0 < count < len(part):
                batch.append(bitmap)
            batch.append(body)
            total += count
        yield b''.join(batch)
    yield struct.pack('<IIIQ', 0xFFFFFFFF, 0, 0, total)


def _numbers(name, column):
    if column.kind == 'text':
        raise TypeError(f'Column {name!r} has text. Only numbers and dates can be streamed; send a number for each category')
    if column.kind == 'range':
        start, step = column.values.start, column.values.step
        return memoryview(array('d', (start + step * index for index in range(column.length))))
    return column.values


def _even_steps(values):
    """The start and step if they give exactly the same values."""
    if len(values) < 2:
        return {}
    start, step = values[0], values[1] - values[0]
    if not step or not math.isfinite(start + step * len(values)):
        return {}
    numpy = sys.modules.get('numpy')
    if numpy is not None:
        even = numpy.array_equal(numpy.frombuffer(values, dtype='float64'), start + step * numpy.arange(len(values), dtype='float64'))
    else:
        even = all(value == start + step * index for index, value in enumerate(values))
    return {'start': start, 'step': step} if even else {}


def _pack(part):
    """The number of values, the bitmap of where they are, and their bytes."""
    numpy = sys.modules.get('numpy')
    if numpy is not None:
        values = numpy.frombuffer(part, dtype='float64')
        present = numpy.isfinite(values)
        return (int(present.sum()), numpy.packbits(present, bitorder='little').tobytes(),
                values[present].astype('<f8').tobytes())
    bitmap = bytearray((len(part) + 7) // 8)
    values = array('d')
    for index, value in enumerate(part):
        if math.isfinite(value):
            bitmap[index >> 3] |= 1 << (index & 7)
            values.append(value)
    if sys.byteorder != 'little':
        values.byteswap()
    return len(values), bytes(bitmap), values.tobytes()
