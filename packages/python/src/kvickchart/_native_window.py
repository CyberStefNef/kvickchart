"""Transport a snapshot once; the native event loop and chart interactions are Rust."""
import json
import struct
import sys
from ._native import extension


def main():
    header = sys.stdin.buffer.read(8)
    if len(header) != 8:
        raise ValueError('Truncated native window snapshot')
    length, = struct.unpack('>Q', header)
    if length > 16_777_216:
        raise ValueError('Native window metadata exceeds 16 MiB')
    metadata = sys.stdin.buffer.read(length)
    if len(metadata) != length:
        raise ValueError('Truncated native window metadata')
    data = sys.stdin.buffer.read(160_000_001)
    if len(data) > 160_000_000:
        raise ValueError('Native window source exceeds 160 MB')
    metadata = json.loads(metadata)
    css = metadata.pop("nativeCss", "")
    extension().show_css(json.dumps(metadata), data, css, int(sys.argv[1]), int(sys.argv[2]), '--smoke' in sys.argv[3:])


if __name__ == '__main__':
    main()
