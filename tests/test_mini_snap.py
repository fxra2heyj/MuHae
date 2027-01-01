"""Mini player: lining up with the screen edge it was dropped near.  python tests/test_mini_snap.py"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _rt as rt

os.environ["MUHAE_DATA"] = rt.tmpdir("snap")
sys.path.insert(0, rt.ROOT)
from webview_app import _mini_snap_by as by

two = [(0, 0, 1920, 1040), (1920, 0, 4480, 1400)]                       # a second, larger screen on the right
assert by((800, 400, 372, 126), two, 32, 12) == (0, 0)                  # middle: stays where it was dropped
assert by((1530, 890, 372, 126), two, 32, 12) == (6, 12)                # bottom right corner of the first screen
assert by((1930, 30, 372, 126), two, 32, 12) == (2, -18)                # left edge of the second one, not pulled back to the first
assert by((-40, 400, 372, 126), two, 32, 12) == (52, 0)                 # partly off the screen: comes back
assert by((4400, 1380, 372, 126), two, 32, 12)[0] < 0                   # mostly outside: nearest screen
print("test_mini_snap ok")
