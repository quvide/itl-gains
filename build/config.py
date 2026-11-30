"""Seasons and paths shared by the pipeline scripts. Inputs live under data/ (git-ignored), see README.md."""
import re
from pathlib import Path

SEASON = 2026                   # the season the site shows
TRAIN = (2023, 2024, 2025)      # earlier seasons that train the chart-content rating (pPSD)
REF = 2025                      # the PSD scale is the REF season's ITL meter fit

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
SONGS = DATA / "songs"          # pack folders: "ITL Online 2026", "ITL Online 2026 Unlocks", ...
ITL = DATA / "itl"              # <year>/leaderboard.json, <year>/chart_list.json, <year>/entrants/<id>.json
WORK = DATA / "work"            # intermediate files
SITE = ROOT / "public" / "data"

def season_of(pack):
    m = re.match(r"ITL Online (\d{4})", pack); return int(m.group(1)) if m else None
def charts_jsonl(year): return WORK / f"charts_{year}.jsonl"
def features_csv(year): return WORK / f"features_{year}.csv"
EXCLUDED = WORK / "excluded_charts.csv"
PSD = WORK / f"psd_{SEASON}.csv"
