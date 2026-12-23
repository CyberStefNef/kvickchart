"""Display lifetime contract and shared loopback HTTP policy."""
import os
import sys
from typing import Protocol, runtime_checkable
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler


@runtime_checkable
class DisplayHandle(Protocol):
    def close(self) -> None:
        """Release this view when the display backend supports closing it."""
        ...


# The native window loads these at run time, trying Wayland before X11.
_WINDOW_LIBRARIES = {
    'WAYLAND_DISPLAY': ('libwayland-client.so.0', 'libwayland-cursor.so.0', 'libxkbcommon.so.0'),
    'DISPLAY': ('libX11.so.6', 'libXcursor.so.1'),
}


def _loadable(libraries):
    import ctypes
    try:
        for name in libraries:
            ctypes.CDLL(name)
    except OSError:
        return False
    return True


def display_available():
    """Whether a native window can open. Linux needs an X11 or Wayland session
    and its client libraries, which containers and minimal systems often lack."""
    return (not sys.platform.startswith('linux')
            or any(os.environ.get(variable) and _loadable(libraries)
                   for variable, libraries in _WINDOW_LIBRARIES.items()))


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


# Display capabilities and loopback control requests never go through a proxy.
_LOCAL_HTTP = build_opener(ProxyHandler({}), _NoRedirect())
