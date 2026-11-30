"""Fetches one ITL season from itl<year>.groovestats.com into data/itl/<year>/: leaderboard.json, entrants/<id>.json (entrant + topScores)
and chart_list.json. The API needs a logged-in session: copy the Cookie request header from a logged-in ITL tab into ITL_COOKIE.
Each entrant response lists the charts that entrant can open; their union (merged with any chart_list.json already there, e.g. a
saved /api/chart/list) is the chart list, unlocks included.
Usage: ITL_COOKIE='...' python build/fetch.py <year> [--missing]   (--missing skips entrants already saved)"""
import json, os, sys, threading, time, urllib.request, concurrent.futures as cf
from config import ITL

year = int(sys.argv[1]); only_missing = "--missing" in sys.argv
BASE = f"https://itl{year}.groovestats.com/api"
HEAD = {"Cookie": os.environ.get("ITL_COOKIE", ""), "User-Agent": "itl-gains-fetch"}
RATE = 4.0           # requests per second over all workers
BACKOFF = 30         # seconds every worker waits after a 429 / 503 without Retry-After
out = ITL / str(year); (out / "entrants").mkdir(parents=True, exist_ok=True)

class Fatal(Exception): pass
lock, abort, next_at = threading.Lock(), threading.Event(), 0.0

def slot(delay=0.0):
    """Waits for the next request slot; delay > 0 pushes every worker's next slot back by that much."""
    global next_at
    with lock:
        now = time.monotonic()
        if delay: next_at = max(next_at, now + delay)
        t = max(now, next_at); next_at = t + 1 / RATE
    time.sleep(t - now)

def get(path):
    err = None
    for attempt in range(6):
        if abort.is_set(): raise Fatal("aborted")
        slot()
        try:
            with urllib.request.urlopen(urllib.request.Request(BASE + path, headers=HEAD), timeout=60) as r:
                d = json.load(r)
            if not d.get("success", True): raise RuntimeError(d.get("message"))
            return d["data"]
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                abort.set(); raise Fatal(f"{path}: HTTP {e.code}; set ITL_COOKIE to the Cookie header of a logged-in ITL tab")
            err = e
            if e.code in (429, 503):
                ra = e.headers.get("Retry-After", "")
                wait = int(ra) if ra.isdigit() else BACKOFF
                print(f"HTTP {e.code}, pausing {wait} s", flush=True); slot(wait); continue
        except Exception as e: err = e
        time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"{path}: {err}")

try: lb = get("/entrant/leaderboard")
except Fatal as e: sys.exit(str(e))
(out / "leaderboard.json").write_text(json.dumps({"data": lb}, separators=(",", ":")))
ids = [e["id"] for e in lb["leaderboard"]]
todo = [i for i in ids if not (only_missing and (out / "entrants" / f"{i}.json").exists())]
print(f"{year}: {len(ids)} entrants, fetching {len(todo)}", flush=True)

cl_file = out / "chart_list.json"
charts = {}
if cl_file.exists():
    d = json.load(open(cl_file)); charts = {c["hash"]: c for c in (d["data"] if isinstance(d, dict) else d)}

def entrant(i):
    try: d = get(f"/entrant/{i}")
    except RuntimeError as e: return i, None, str(e)
    (out / "entrants" / f"{i}.json").write_text(json.dumps({"entrant": d["entrant"], "topScores": d["topScores"]}, separators=(",", ":")))
    return i, d.get("charts") or [], None

done = failed = 0; fatal = None
with cf.ThreadPoolExecutor(max_workers=2) as ex:
    futs = [ex.submit(entrant, i) for i in todo]
    for f in cf.as_completed(futs):
        try: i, cs, err = f.result()
        except Fatal as e:
            fatal = fatal or str(e); continue
        done += 1
        if err: failed += 1; print("failed", i, err, flush=True); continue
        for c in cs: charts.setdefault(c["hash"], c)
        if done % 100 == 0: print(done, "of", len(todo), flush=True)
cl_file.write_text(json.dumps({"data": list(charts.values())}, separators=(",", ":"), ensure_ascii=False))
print(f"done: {done - failed} entrants saved, {failed} failed; chart list {len(charts)} charts", flush=True)
if fatal: sys.exit(f"stopped: {fatal} (rerun with --missing to resume)")
