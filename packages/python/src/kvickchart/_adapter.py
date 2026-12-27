"""Versioned, authenticated display bridge owned by the installed VS Code adapter."""
import json
import os
from pathlib import Path
import struct
import sys
import shlex
import shutil
import subprocess
from urllib.request import Request
from urllib.parse import urlsplit
from urllib.error import HTTPError

from ._compat import CONTRACT, compatible
from ._display import _LOCAL_HTTP


_EXTENSION_ID = 'kvickchart.kvickchart-viewer'
_GUIDE = 'https://github.com/CyberStefNef/kvickchart/blob/main/docs/ide-extensions.md'
_setup_suggested = False
_host_health = {}


def _editor_host():
    name = os.environ.get('KVICKCHART_IDE_NAME', '')
    hints = ' '.join((name, os.environ.get('VSCODE_GIT_ASKPASS_MAIN', ''),
                      os.environ.get('VSCODE_CWD', ''), os.environ.get('TERM_PROGRAM', ''))).lower()
    for marker, label, commands in (
        ('cursor', 'Cursor', ('cursor',)), ('codium', 'VSCodium', ('codium',)),
        ('positron', 'Positron', ('positron',)), ('windsurf', 'Windsurf', ('windsurf',)),
        ('devin', 'Devin Desktop', ('devin-desktop',)),
        ('insiders', 'VS Code Insiders', ('code-insiders',)),
    ):
        if marker in hints:
            return label, commands
    if name and name not in ('Visual Studio Code', 'Code - OSS', 'VS Code'):
        return name, ()
    return 'VS Code', ('code', 'code-insiders')


def setup_message(*, upgrade=False):
    """Diagnose first-run setup only when display discovery has failed."""
    host, commands = _editor_host()
    cli = next((path for command in commands if (path := shutil.which(command))), None)
    installed = None
    if cli:
        try:
            result = subprocess.run([cli, '--list-extensions'], capture_output=True,
                                    text=True, timeout=3, check=False)
            if result.returncode == 0:
                installed = _EXTENSION_ID in result.stdout.lower().splitlines()
        except (OSError, subprocess.TimeoutExpired):
            pass
    if installed is True and not upgrade:
        return (
            "KvickChart Viewer is installed, but its display adapter is unavailable in this window. "
            f"Enable it for this workspace, check Workspace Trust, then reload the {host} window "
            "and run the file again."
        )
    # The companion is not on the Marketplace. Suggest the actual local VSIX,
    # never a Marketplace install command for an unpublished extension ID.
    explicit = os.environ.get('KVICKCHART_VSIX')
    vsix = Path(explicit).expanduser().resolve() if explicit else None
    if vsix is None:
        # A source-checkout convenience, never a requirement of the installed wheel.
        # IDE extensions are versioned independently; compatibility is the protocol.
        vsix = next((max(parent.glob('dist/extensions/kvickchart-viewer-*.vsix'), key=lambda path: path.stat().st_mtime, default=None)
                     for parent in Path(__file__).resolve().parents
                     if (parent / 'packages/python/pyproject.toml').is_file()), None)
    if vsix is not None and not vsix.is_file():
        vsix = None
    status = (f"Update KvickChart Viewer to a release supporting display protocol {CONTRACT['protocol']}, then reload the editor." if upgrade else
              f"KvickChart Viewer is not installed in the {host} CLI's extension list."
              if installed is False else
              f"KvickChart's {host} display adapter is unavailable; installation could not be checked.")
    if vsix is not None and commands:
        args = [cli or commands[0], '--install-extension', str(vsix)]
        command = subprocess.list2cmdline(args) if os.name == 'nt' else shlex.join(args)
        setup = (f"Install the companion extension once by running:\n  {command}\n"
                 f"Or use Extensions: Install from VSIX... and select:\n  {vsix}")
    elif vsix is not None:
        setup = f"Use Extensions: Install from VSIX... in {host} and select:\n  {vsix}"
    else:
        # An installed wheel has no VSIX to offer; do not describe steps that cannot be followed.
        return (f"{status}\nThe companion that embeds script charts in {host} is optional and not "
                f"published yet. To build it from source, see {_GUIDE}.")
    return (
        f"{status}\n{setup}\nThen enable it in this workspace, reload the {host} window, "
        "and run the file again. No launch.json changes are needed."
    )


def suggest_setup(*, upgrade=False, fallback=False):
    """Show first-run guidance without interrupting the caller or its debugger."""
    global _setup_suggested
    if not _setup_suggested:
        outcome = 'opening the chart outside the editor. ' if fallback else 'chart not displayed. '
        print('KvickChart: ' + outcome + setup_message(upgrade=upgrade), file=sys.stderr)
        _setup_suggested = True


def in_vscode():
    return (os.environ.get('TERM_PROGRAM') == 'vscode'
            or bool(os.environ.get('VSCODE_PID'))
            or bool(os.environ.get('KVICKCHART_IDE_ENDPOINT'))
            or bool(os.environ.get('KVICKCHART_IDE_TOKEN')))


def _request(connection, path, *, body=None, method=None, timeout=5):
    endpoint, token = connection
    parsed = urlsplit(endpoint)
    if parsed.scheme != 'http' or parsed.hostname != '127.0.0.1' or not parsed.port or parsed.path not in ('','/') or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise RuntimeError('Invalid KvickChart adapter endpoint')
    request = Request(endpoint.rstrip('/') + path, data=body, method=method,
                      headers={'Authorization':'Bearer ' + token,'Content-Type':'application/octet-stream'})
    try:
        with _LOCAL_HTTP.open(request, timeout=timeout) as response:
            return json.load(response)
    except HTTPError as error:
        # The companion explains a refused chart in the response body.
        with error:
            try:
                reason = json.load(error)['error']
            except (OSError, ValueError, KeyError, TypeError):
                raise error from None
        raise RuntimeError(f'The editor companion refused the request: {reason}') from error


def discover(*, host='vscode'):
    """Prefer the launching runner, then the nearest unambiguous workspace."""
    prefix = 'KVICKCHART_IDE' if host == 'vscode' else 'KVICKCHART_JETBRAINS'
    endpoint, token = (os.environ.get(prefix + suffix) for suffix in ('_ENDPOINT','_TOKEN'))
    explicit = (endpoint, token)
    candidates = [(0, explicit)] if endpoint and token else []
    cwd = Path.cwd().resolve()
    for path in (Path.home()/'.kvickchart'/host).glob('*.json'):
        try:
            record = json.loads(path.read_text(encoding='utf-8'))
            if not isinstance(record, dict) or record.get('protocol') != CONTRACT['protocol'] or not isinstance(record.get('workspaces'), list):
                continue
            matches = [len(Path(folder).parts) for folder in record['workspaces'] if folder and cwd.is_relative_to(Path(folder).resolve())]
            if matches:
                candidates.append((max(matches), (record['endpoint'],record['token'])))
        except (OSError, ValueError, KeyError, TypeError):
            continue
    healthy = []
    for priority, connection in candidates:
        try:
            health = _request(connection,'/health',timeout=5 if host == 'jetbrains' and connection == explicit else .5)
            valid = compatible(health,transport='html') if host == 'jetbrains' else isinstance(health,dict) and health.get('protocol') == CONTRACT['protocol']
            if not valid:
                continue
            if len(_host_health) > 128:
                _host_health.clear()
            _host_health[connection] = health
            if connection == explicit:
                return connection
            healthy.append((priority,connection))
        except (OSError, ValueError, RuntimeError, TypeError):
            continue
    if healthy:
        best = max(priority for priority,_ in healthy)
        connections = {connection for priority,connection in healthy if priority == best}
        if len(connections) > 1:
            label = 'VS Code' if host == 'vscode' else 'PyCharm'
            raise RuntimeError(f'Multiple {label} windows own this folder; run from the target editor terminal or debugger')
        return connections.pop()
    return None


class FigureHandle:
    def __init__(self,connection,identifier):
        self._connection=connection
        self.id=identifier

    def close(self) -> None:
        _request(self._connection,'/figures/'+self.id,method='DELETE')


def show(chart, connection=None, *, wait=False, fallback=False):
    if wait:
        raise ValueError('wait=True is not supported for IDE-owned figures; the editor owns their lifetime')
    connection=connection or discover()
    if connection is None:
        suggest_setup()
        return None
    health = _host_health.get(connection) or _request(connection, '/health')
    if not compatible(health):
        suggest_setup(upgrade=True, fallback=fallback)
        return None
    metadata, blob = chart._snapshot(interactive=True)
    metadata['id'] = chart._figure_id
    encoded = json.dumps(metadata, allow_nan=False).encode()
    if len(encoded) > 1_048_576:
        raise ValueError('Chart definition metadata exceeds 1 MiB')
    body = struct.pack('<I', len(encoded)) + encoded + blob
    result=_request(connection,'/figures',body=body,timeout=30)
    if result.get('id')!=chart._figure_id or not result.get('shown'):
        raise RuntimeError('Unexpected response from the KvickChart adapter')
    return FigureHandle(connection,chart._figure_id)
