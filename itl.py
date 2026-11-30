#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pandas", "scipy", "scikit-learn", "lightgbm", "statsmodels"]
# ///
"""ITL Gains data pipeline. Needs uv, which installs the Python dependencies (pinned in itl.py.lock) on first use."""
import argparse, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BUILD = ROOT / "build"

def py(script, *args): subprocess.run([sys.executable, BUILD / script, *map(str, args)], cwd=BUILD, check=True)
def check(): subprocess.run(["node", BUILD / "check.mjs"], check=True)

def data():
    for s in ("exclusions.py", "psd.py", "export.py"): py(s)
    check()

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("fetch", help="ITL API -> data/itl/<year>; needs ITL_COOKIE, the Cookie header of a logged-in ITL tab")
    p.add_argument("year", type=int)
    p.add_argument("--missing", action="store_true", help="skip entrants already saved")
    p = sub.add_parser("extract", help="data/songs -> data/work: libparity reading and chart features (Node 22.18+)")
    p.add_argument("years", type=int, nargs="*", help="default: every season in build/config.py")
    sub.add_parser("data", help="data/work + data/itl -> public/data, then check")
    sub.add_parser("check", help="public/model.js (Node) against the Python fit, every entrant")
    p = sub.add_parser("serve", help="the site at http://localhost:<port>")
    p.add_argument("--port", type=int, default=8765)
    a = ap.parse_args()
    if a.cmd == "fetch": py("fetch.py", a.year, *(["--missing"] if a.missing else []))
    elif a.cmd == "extract": py("extract.py", *a.years)
    elif a.cmd == "data": data()
    elif a.cmd == "check": check()
    elif a.cmd == "serve": subprocess.run([sys.executable, "-m", "http.server", str(a.port), "-d", ROOT / "public"])

if __name__ == "__main__":
    try: main()
    except subprocess.CalledProcessError as e: sys.exit(e.returncode)
    except KeyboardInterrupt: pass
