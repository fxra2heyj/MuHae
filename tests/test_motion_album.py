# Apple's " - EP" / " - Single" suffix must not make an album mismatch (Heavy Serenade had no animated cover because of it).
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from muhae import motion as m

assert m._matches("Heavy Serenade", "NMIXX", "Heavy Serenade - EP", "Heavy Serenade", "NMIXX", "Heavy Serenade")
assert m._matches("Kill Bill", "SZA", "Kill Bill - Single", "Kill Bill", "SZA", "Kill Bill")
assert not m._matches("Kill Bill", "SZA", "SOS Deluxe", "Kill Bill", "SZA", "SOS")
print("ok")
