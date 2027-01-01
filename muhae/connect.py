"""Shared by the Spotify and ListenBrainz connections: Windows DPAPI for stored secrets, and the same-origin check of their local routes."""
from __future__ import annotations

import ctypes
import ctypes.wintypes
from functools import wraps

from flask import jsonify, request


class _Blob(ctypes.Structure):
    _fields_ = [("n", ctypes.wintypes.DWORD), ("p", ctypes.c_void_p)]


def _dpapi(name: str, data: bytes) -> bytes:
    buf, out = ctypes.create_string_buffer(data, len(data)), _Blob()
    src = _Blob(len(data), ctypes.addressof(buf))
    if not getattr(ctypes.windll.crypt32, name)(ctypes.byref(src), None, None, None, None, 1, ctypes.byref(out)):      # 1: never show a prompt
        raise OSError("Windows could not open this data")
    try:
        return ctypes.string_at(out.p, out.n)
    finally:
        ctypes.windll.kernel32.LocalFree(ctypes.c_void_p(out.p))


def protect(data: bytes) -> bytes:
    """Only this Windows user can read it back."""
    return _dpapi("CryptProtectData", data)


def unprotect(data: bytes) -> bytes:
    return _dpapi("CryptUnprotectData", data)


def own_page(fn):
    """Other websites can reach this port too: they carry a foreign Origin, or a foreign Host when they point their own name at 127.0.0.1."""
    @wraps(fn)
    def run(*a, **kw):
        host = request.host_url.rstrip("/")
        if request.host.split(":")[0] not in ("127.0.0.1", "localhost") or request.headers.get("Origin", host) != host:
            return jsonify({"success": False, "error": "Not allowed"}), 403
        return fn(*a, **kw)
    return run
