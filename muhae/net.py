"""One set of kept-alive HTTP connections. A bare requests.get() loads every root certificate again: about 0.12 s of CPU per call."""
import ssl
import threading
from functools import partial
from http.cookiejar import DefaultCookiePolicy

import requests
from urllib3.util.ssl_ import create_urllib3_context

_tls, _tls_lock = None, threading.Lock()


def _context() -> ssl.SSLContext:
    global _tls
    with _tls_lock:
        if _tls is None:
            c = create_urllib3_context()
            c.load_verify_locations(requests.certs.where())
            _tls = c
        return _tls


class _Adapter(requests.adapters.HTTPAdapter):
    """Certificates are checked as always, but the list is read once: requests reads it again for every new connection (0.18 s of CPU each)."""
    def build_connection_pool_key_attributes(self, request, verify, cert=None):
        host, pool = super().build_connection_pool_key_attributes(request, verify, cert)
        if verify is True and host["scheme"] == "https":
            pool.pop("ca_certs", None)
            pool["ssl_context"] = _context()
        return host, pool

    def cert_verify(self, conn, url, verify, cert):
        super().cert_verify(conn, url, verify, cert)
        if verify is True and "ssl_context" in conn.conn_kw:
            conn.ca_certs = None


_s = requests.Session()
_s.cookies.set_policy(DefaultCookiePolicy(allowed_domains=[]))      # no cookies, as with requests.get()
adapter = _Adapter(pool_connections=32, pool_maxsize=16)
_s.mount("https://", adapter)


def session(timeout: float) -> requests.Session:
    """The shared connections as a Session of its own, for libraries that want one."""
    s = requests.Session()
    s.cookies.set_policy(_s.cookies.get_policy())
    s.adapters = _s.adapters
    s.request = partial(s.request, timeout=timeout)
    return s


def request(method: str, url: str, **kw) -> requests.Response:
    try:
        return _s.request(method, url, **kw)
    except requests.exceptions.ConnectionError as e:
        if isinstance(e, requests.exceptions.Timeout):
            raise
        return _s.request(method, url, **kw)      # the server had closed the kept-alive connection


def get(url: str, **kw) -> requests.Response:
    return request("GET", url, **kw)


def post(url: str, **kw) -> requests.Response:
    return request("POST", url, **kw)
