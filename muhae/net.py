"""One set of kept-alive HTTP connections. A bare requests.get() loads every root certificate again: about 0.12 s of CPU per call."""
from functools import partial
from http.cookiejar import DefaultCookiePolicy

import requests

_s = requests.Session()
_s.cookies.set_policy(DefaultCookiePolicy(allowed_domains=[]))      # no cookies, as with requests.get()
_s.mount("https://", requests.adapters.HTTPAdapter(pool_connections=32, pool_maxsize=16))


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
