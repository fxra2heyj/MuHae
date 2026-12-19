"""Satu sumber jalur berkas. Dev: semuanya di folder repo (perilaku lama). Terpasang (frozen): data pengguna di %LOCALAPPDATA%\\MuHae.
MUHAE_DATA menimpa lokasi data."""
import os
import sys

FROZEN = bool(getattr(sys, "frozen", False))
RES_DIR = getattr(sys, "_MEIPASS", None) or os.path.dirname(os.path.abspath(__file__))   # templates/ dan static/
if os.environ.get("MUHAE_DATA"):
    DATA_DIR = os.path.abspath(os.environ["MUHAE_DATA"])
elif FROZEN:
    DATA_DIR = os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "MuHae")
else:
    DATA_DIR = os.path.dirname(os.path.abspath(__file__))
LOG_DIR = os.path.join(DATA_DIR, "logs") if (FROZEN or os.environ.get("MUHAE_DATA")) else DATA_DIR
os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(LOG_DIR, exist_ok=True)
