"""Display lifetime contract and shared loopback HTTP policy."""
from typing import Protocol, runtime_checkable
from urllib.request import build_opener, ProxyHandler, HTTPRedirectHandler


@runtime_checkable
class DisplayHandle(Protocol):
    def close(self) -> None:
        """Release this view when the display backend supports closing it."""
        ...


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


# Display capabilities and loopback control requests never go through a proxy.
_LOCAL_HTTP = build_opener(ProxyHandler({}), _NoRedirect())
