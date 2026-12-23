"""Optional PyCharm companion; no JetBrains dependency in Python or the web build."""
import json
import os
from pathlib import Path
import sys
from ._adapter import FigureHandle, _GUIDE, _request, discover as _discover

_suggested = False


def in_jetbrains():
    return (os.environ.get('PYCHARM_HOSTED') == '1'
            or os.environ.get('TERMINAL_EMULATOR', '').startswith('JetBrains')
            or bool(os.environ.get('KVICKCHART_JETBRAINS_ENDPOINT')))


def discover():
    return _discover(host='jetbrains')


def suggest_setup(*, fallback=True):
    global _suggested
    if _suggested:
        return
    _suggested = True
    # Source-checkout convenience; the plugin is versioned independently.
    artifact = next((max(parent.glob('dist/extensions/kvickchart-jetbrains-*.zip'), default=None)
                     for parent in Path(__file__).resolve().parents
                     if (parent / 'packages/python/pyproject.toml').is_file()), None)
    setup = (f'For embedded charts, install {artifact} through Settings > Plugins > Install Plugin from Disk, '
             'then restart PyCharm. No Python run configuration changes are needed.' if artifact else
             'The companion that embeds script charts in PyCharm is optional and not published yet. '
             f'To build it from source, see {_GUIDE}.')
    print('KvickChart: ' + ('opening the chart outside the editor. ' if fallback else 'chart not displayed. ') +
          'The JetBrains display adapter is unavailable. ' + setup, file=sys.stderr)


def show(chart, connection, *, wait=False):
    if wait:
        raise ValueError('wait=True is not supported for IDE-owned figures; the editor owns their lifetime')
    # The same offline renderer used by notebooks, including workers and WASM.
    content = ('<!doctype html><html><head><meta charset="utf-8">'
               '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
               'script-src \'unsafe-inline\' blob: \'wasm-unsafe-eval\'; worker-src blob:; '
               'style-src \'unsafe-inline\'; connect-src data: blob:; img-src data: blob:; font-src data:;">'
               '<style>html,body{margin:0;padding:0;background:var(--kvickchart-preview-background,Canvas);color:var(--kvickchart-preview-foreground,CanvasText);color-scheme:light dark;min-width:200px;}</style>'
               '</head><body data-kvickchart-figure="' + chart._figure_id + '">' + chart._repr_html_() + '</body></html>')
    body = json.dumps({'id': chart._figure_id, 'title': chart.title or 'KvickChart', 'html': content}, allow_nan=False).encode()
    if len(body) > 224_000_000:
        raise ValueError('Chart exceeds the JetBrains display upload limit')
    result = _request(connection, '/figures', body=body, timeout=60)
    if result.get('id') != chart._figure_id or result.get('shown') is not True:
        raise RuntimeError('Unexpected response from the PyCharm display adapter')
    return FigureHandle(connection, chart._figure_id)
