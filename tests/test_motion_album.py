# Apple's " - EP" / " - Single" suffix must not make an album mismatch (Heavy Serenade had no animated cover because of it).
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from muhae import motion as m

assert m._matches("Heavy Serenade", "NMIXX", "Heavy Serenade - EP", "Heavy Serenade", "NMIXX", "Heavy Serenade")
assert m._matches("Kill Bill", "SZA", "Kill Bill - Single", "Kill Bill", "SZA", "Kill Bill")
assert not m._matches("Kill Bill", "SZA", "SOS Deluxe", "Kill Bill", "SZA", "SOS")

# a network failure is not "this song has no cover": it must not be cached
real, m._catalog = m._catalog, lambda *a, **k: None
try:
    m.find_motion_artwork("X", "Y"); raise SystemExit("expected an error")
except ConnectionError:
    pass
m._catalog = lambda *a, **k: {"results": {}}
assert m.find_motion_artwork("X", "Y") is None
m._catalog = real
print("ok")
