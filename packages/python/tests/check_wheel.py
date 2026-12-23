"""Install the actual wheel offline and exercise resources outside the checkout."""
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import venv
from zipfile import ZipFile

root = Path(__file__).resolve().parents[3]
wheel = Path(sys.argv[1]).resolve()
with ZipFile(wheel) as archive:
    names = archive.namelist()
    assert 'kvickchart/viewer.js' in names
    assert 'kvickchart/_compatibility.json' in names
    notices=archive.read(next(name for name in names if name.endswith('/licenses/THIRD_PARTY_NOTICES.txt'))).decode()
    assert all(name in notices for name in ('@tanstack/store ', 'html-to-image '))
    assert 'kvickchart/py.typed' in names
    assert 'kvickchart/__init__.pyi' in names
    assert 'kvickchart/_fields.pyi' in names
    entrypoints = archive.read(next(name for name in names if name.endswith('.dist-info/entry_points.txt'))).decode()
    assert 'kvickchart-viewer=kvickchart._browser:main' in entrypoints.replace(' ', '')
    metadata = archive.read(next(name for name in names if name.endswith('.dist-info/METADATA'))).decode()
    assert all('extra ==' in line or ('typing-extensions' in line and "< '3.13'" in line) for line in metadata.splitlines() if line.startswith('Requires-Dist:'))

with TemporaryDirectory(prefix='kvickchart-wheel-') as directory:
    temporary = Path(directory)
    environment = temporary / 'venv'
    venv.EnvBuilder(with_pip=False, symlinks=sys.platform != 'win32').create(environment)
    python = environment / ('Scripts/python.exe' if sys.platform == 'win32' else 'bin/python')
    # Prefetch the declared small typing backport, then install offline. It is
    # needed by the 3.10 runtime and by the public stubs before 3.13.
    wheelhouse = temporary / 'dependencies'
    wheelhouse.mkdir()
    if sys.version_info < (3, 13):
        subprocess.run([sys.executable, '-m', 'pip', 'download', '--only-binary=:all:', '--no-deps', '--dest', str(wheelhouse), 'typing-extensions>=4.12'], check=True)
    subprocess.run([sys.executable, '-I', '-m', 'pip', '--python', str(python), 'install', '--no-index', '--find-links', str(wheelhouse), str(wheel)], cwd=temporary, check=True)
    output = root / 'output/python-native/wheel-output.html'
    output.parent.mkdir(parents=True, exist_ok=True)
    code = '''
from array import array
import math
from pathlib import Path
import sys
import kvickchart as kc
assert Path(kc.__file__).resolve().is_relative_to(Path(sys.prefix).resolve())
assert 'IPython' not in sys.modules
assert 'playwright' not in sys.modules
assert not any(name in sys.modules for name in ('numpy','pandas','polars','pyarrow','xarray'))
values = array('d', (math.sin(i*.001) for i in range(1000000)))
chart = kc.Chart(data={'x':kc.range_field(length=len(values)),'y':values},title='Installed wheel')
chart = chart.add_series(type='line',x=chart.columns.x,y=chart.columns.y)
import webbrowser
webbrowser.open = lambda url: True
view = chart.show(renderer='browser')
from urllib.request import urlopen
assert urlopen(view.url,timeout=5).status == 200
view.close()
html = chart._repr_html_()
assert 'KvickChartViewer.mount' in html
Path(sys.argv[1]).write_text(html)
assert 'IPython' not in sys.modules
assert 'playwright' not in sys.modules
assert not any(name in sys.modules for name in ('numpy','pandas','polars','pyarrow','xarray'))
print('PASS: isolated wheel import, packaged renderer/stubs, no dataframe or notebook imports')
'''
    subprocess.run([str(python), '-I', '-c', code, str(output)], cwd=temporary, check=True)
    # Check the installed stubs, with no checkout paths or editable import.
    fixture = temporary / 'main.py'
    fixture.write_text("""import kvickchart as kc
class Measurements(kc.Schema):
    time: kc.Column[float]
    value: kc.Column[float]
chart = kc.Chart(data={'time':[0.0],'value':[1.0]},schema=Measurements)
x, y = kc.XAxisId('x'), kc.YAxisId('y')
series = kc.SeriesId('s')
chart = chart.add_series(type='line',x=chart.columns.time,y=chart.columns.value)
view = chart.show()
""")
    (temporary / 'pyrightconfig.json').write_text('{"typeCheckingMode":"strict","reportUnusedCallResult":"error"}')
    result = subprocess.run([sys.executable, '-m', 'pyright', '--pythonpath', str(python), str(fixture)], cwd=temporary, capture_output=True, text=True, check=False)
    assert result.returncode == 0, result.stdout + result.stderr
    fixture.write_text(fixture.read_text() + 'chart.add_series(type="line",x=chart.columns.time,y=chart.columns.value)\nunknown = chart.columns.missing\nbad_axis = chart.add_axis("x")\nbad_direction = chart.set_series_x_axis(series,y)\n')
    result = subprocess.run([sys.executable, '-m', 'pyright', '--pythonpath', str(python), str(fixture)], cwd=temporary, capture_output=True, text=True, check=False)
    assert result.returncode != 0 and 'reportUnusedCallResult' in result.stdout and 'missing' in result.stdout and 'XAxisId' in result.stdout, result.stdout + result.stderr
    print('PASS: installed-wheel strict typing, unknown column and discarded builder diagnostics')
print('Packaged viewer output:', output)
