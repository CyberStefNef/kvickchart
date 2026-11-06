"""Display capabilities of kernel frontends, separate from chart construction."""
import os


def supports_inline_html(shell):
    if shell is None or getattr(shell, 'kernel', None) is None:
        return False
    # Spyder's kernel shell is a Qt rich-text console, not a JS frontend.
    if type(shell).__module__.startswith('spyder_kernels'):
        return False
    # ipykernel depends on psutil. Keep this optional and lazy for other kernels
    # and for ordinary scripts (which never need notebook dependencies).
    try:
        import psutil
    except ImportError:
        return True
    try:
        for parent in psutil.Process(os.getpid()).parents():
            name = parent.name().lower().removesuffix('.exe')
            command = parent.cmdline()
            # A notebook server started from an editor's terminal is still a
            # browser frontend. The closest owning application wins.
            if any(part in ('jupyter-lab', 'jupyter-notebook', 'jupyterlab', 'notebook')
                   or part.endswith(('/jupyter-lab', '/jupyter-notebook')) for part in command):
                return True
            if name in ('zed', 'zed-editor'):
                return False
    except (psutil.Error, OSError):
        pass
    return True
