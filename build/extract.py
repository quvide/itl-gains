"""Simfiles -> data/work/charts_<year>.jsonl (libparity reading of every dance-single chart, build/extract.ts on Node in parallel shards)
-> data/work/features_<year>.csv, from the "ITL Online <year>..." pack folders in data/songs.
Usage: python build/extract.py [year...]   (default: every season in config.py; SHARDS=n sets the parallelism)"""
import os, subprocess, sys
from config import ROOT, SONGS, WORK, SEASON, TRAIN, charts_jsonl, features_csv
import features

LIBPARITY = ROOT.parent / "libparity/engines/typescript/dist/esm/index.js"
if not LIBPARITY.exists(): sys.exit(f"{LIBPARITY} missing: clone libparity next to this repository and build it (README.md)")
N = int(os.environ.get("SHARDS") or os.cpu_count() or 4)
WORK.mkdir(parents=True, exist_ok=True)
for y in [int(a) for a in sys.argv[1:]] or [*TRAIN, SEASON]:
    packs = sorted(str(p) for p in SONGS.glob(f"ITL Online {y}*") if p.is_dir())
    if not packs: sys.exit(f"no {SONGS}/ITL Online {y}* pack folders")
    parts = [WORK / f"charts_{y}_{i}.jsonl" for i in range(N)]
    procs = [subprocess.Popen(["node", ROOT / "build/extract.ts", parts[i], f"{i}/{N}", *packs], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE) for i in range(N)]
    for p in procs:
        _, err = p.communicate()
        if p.returncode: sys.exit(err.decode())
    with open(charts_jsonl(y), "wb") as out:
        for f in parts: out.write(f.read_bytes()); f.unlink()
    lines = charts_jsonl(y).read_text().splitlines(); errors = sum('"error"' in l for l in lines)
    print(f"{y}: {len(lines)} charts, {errors} errors ({', '.join(os.path.basename(p) for p in packs)})", flush=True)
    features.main(charts_jsonl(y), features_csv(y))
