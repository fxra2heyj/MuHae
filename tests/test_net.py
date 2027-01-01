"""The shared connections check certificates against one list that is read once; a custom CA file and verify=False stay as requests does them.
Run: python tests/test_net.py"""
import os
import ssl
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import requests

from muhae import motion, net

req = requests.Request("GET", "https://example.com/").prepare()
keys = lambda v: net.adapter.build_connection_pool_key_attributes(req, v)[1]


def pool(v):
    p = net.adapter.get_connection_with_tls_context(req, v)
    net.adapter.cert_verify(p, req.url, v, None)
    return p


ctx = keys(True)["ssl_context"]
assert ctx.verify_mode == ssl.CERT_REQUIRED and ctx.check_hostname and ctx.cert_store_stats()["x509_ca"] > 50, ctx.cert_store_stats()
assert keys(True)["ssl_context"] is ctx
p = pool(True)
assert p.ca_certs is None and p.cert_reqs == "CERT_REQUIRED", "the list is not read again per connection"
own = requests.certs.where()
assert pool(own).ca_certs == own and "ssl_context" not in keys(own)
assert keys(False)["cert_reqs"] == "CERT_NONE" and "ssl_context" not in keys(False)
assert motion._session.get_adapter(req.url) is net.adapter
print("PASS")
