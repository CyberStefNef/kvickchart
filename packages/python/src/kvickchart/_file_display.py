"""Image-file display for coding agents, which can open a file but not a window."""
import os
from pathlib import Path
import re
import sys
import tempfile

# AI_AGENT is the shared convention. The others are set by individual agents in
# the commands they run, and not in terminals that a person opens.
_AGENT_VARIABLES = ('AI_AGENT', 'CLAUDECODE', 'CODEX_THREAD_ID', 'CODEX_CI', 'CODEX_SANDBOX',
                    'CURSOR_AGENT', 'GEMINI_CLI', 'OPENCODE', 'COPILOT_CLI',
                    'AUGMENT_AGENT', 'ANTIGRAVITY_AGENT')
_directory = None


def in_agent():
    return any(os.environ.get(name) for name in _AGENT_VARIABLES)


class FileDisplay:
    """A chart image on disk. It outlives Python and is never removed by close()."""

    def __init__(self, path):
        self.path = path

    def close(self) -> None:
        """Nothing to release: the file belongs to whoever opens it."""


def show(chart, *, css=None):
    global _directory
    if _directory is None:
        _directory = Path(tempfile.mkdtemp(prefix='kvickchart-'))
    name = re.sub(r'[^a-z0-9]+', '-', chart.title.lower()).strip('-')[:60] or 'chart'
    path, index = _directory / f'{name}.png', 2
    while path.exists():
        path, index = _directory / f'{name}-{index}.png', index + 1
    chart.save(path, scale=2, css=css)
    print(f"KvickChart: saved the chart image to {path}\n"
          "Open or embed that file to show it. For an interactive page, use chart.save('chart.html').",
          file=sys.stderr)
    return FileDisplay(path)
