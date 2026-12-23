"""Open the installed package's native window on a computer with a display.

show() uses this window by default, and exporting an image never opens it.
"""
import subprocess
import sys
import time
from unittest.mock import patch

import kvickchart as kc

chart = kc.plot([1., 4., 2., 5.], title='Native window')

# --smoke closes the window after it has drawn a few frames.
start = subprocess.Popen
with patch('subprocess.Popen', side_effect=lambda command, **options: start([*command, '--smoke'], **options)):
    chart.show(renderer='native', wait=True)

view = chart.show(renderer='native')
try:
    time.sleep(3)
    assert view.process.poll() is None, f'The window closed by itself with status {view.process.returncode}'
finally:
    view.close()
assert view.process.poll() is not None
print(f'PASS: native window opens, draws, stays open and closes on {sys.platform}')
