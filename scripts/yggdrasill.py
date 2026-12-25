"""Yggdrasill（日本株の自動売買ソフト）が読むJSONと、「日本テーマ×米国ETF」ページのデータを作る。

使い方（update_data.py のあとに実行する）:
  python scripts/yggdrasill.py

入力:
  web/public/data/{jp,us}.json        update_data.py の結果
  config/yggdrasill/themes.yaml       テーマの固定IDと、当てる米国ETF
  config/yggdrasill/candidates.csv    買い候補だけに足す銘柄（指数・ランキングには入れない）
  data/yggdrasill/*.json              前回の内容（リポジトリに保存し、履歴はここに足していく）

出力:
  web/public/yggdrasill/v1/jp_themes.json, membership_history.json
  web/public/data/jp_etf.json         ページ用
  data/yggdrasill/*.json              中身が変わったときだけ更新

確かめで1つでも外れたら新しい内容は使わず、前の版をそのまま公開する。このときサイトの公開は止めずに、
GitHub Actions の出力 ok=false で知らせる（最後のジョブが失敗になる）。
"""

from __future__ import annotations

import csv
import json
import os
import re
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = ROOT / "config" / "yggdrasill"
SITE_DATA = ROOT / "web" / "public" / "data"
OUT_DIR = ROOT / "web" / "public" / "yggdrasill" / "v1"
KEEP_DIR = ROOT / "data" / "yggdrasill"

THEMES_SCHEMA = "yggdrasill-jp-themes/1"
HISTORY_SCHEMA = "yggdrasill-membership/2"
JST = timezone(timedelta(hours=9))
MAX_THEMES = 2      # 1銘柄が入れるテーマの数
MAX_SHRINK = 0.10   # 買い候補が前の版からこの割合以上減ったら止めて、人が見る


# ---------------------------------------------------------------- 設定の読み込み

def load_themes() -> dict:
    with open(CONFIG_DIR / "themes.yaml", encoding="utf-8") as f:
        return yaml.safe_load(f)


def theme_etfs() -> list[str]:
    """テーマに当てた米国ETFの記号（重複なし）。"""
    return list(dict.fromkeys(t["etf"] for t in load_themes()["themes"] if t.get("etf") and t.get("site")))


def load_candidates() -> list[dict]:
    with open(CONFIG_DIR / "candidates.csv", encoding="utf-8") as f:
        return list(csv.DictReader(f))


# ---------------------------------------------------------------- jp_themes.json

def build_themes(jp: dict, cfg: dict, added: list[dict], now: datetime) -> dict:
    """サイトのテーマに、固定ID・買い候補・米国ETFを付ける（版の日付は履歴から後で入れる）。"""
    ledger = {t["site"]: t for t in cfg["themes"] if t.get("site")}
    groups = [g for g in jp["groups"] if g["level"] == "theme"]
    site_ids = {g["id"] for g in groups}
    if unknown := site_ids - set(ledger):
        raise ValueError(f"themes.yaml に固定IDがないテーマ: {', '.join(sorted(unknown))}")
    if gone := set(ledger) - site_ids:
        raise ValueError(f"themes.yaml の site に当たるテーマがサイトにない: {', '.join(sorted(gone))}")

    extra: dict[str, list[str]] = {}
    for r in added:
        extra.setdefault(r["theme_id"], []).append(r["ticker"])
    active = {t["id"] for t in ledger.values()}
    if stray := set(extra) - active:
        raise ValueError(f"candidates.csv に、使っていないテーマのIDがある: {', '.join(sorted(stray))}")

    themes = []
    for g in groups:
        t = ledger[g["id"]]
        themes.append({
            "id": t["id"],
            "name": g["name"],
            "path": g["path"][:-1],  # テーマ名は入れない
            "tickers": g["tickers"],
            "candidates": list(dict.fromkeys(g["tickers"] + extra.get(t["id"], []))),
            "us_etf": t.get("etf"),
            "etf_status": t["status"],
            "note": t.get("note"),
        })

    indexed = {x for t in themes for x in t["tickers"]}
    member: dict[str, list[str]] = {}
    for t in themes:
        for x in t["candidates"]:
            member.setdefault(x, []).append(t["id"])
    # 日経225の入れ替えで、買い候補だけの銘柄がサイトの一覧にも載ることがある。
    # テーマの指数に入らないうちは in_index は false のまま
    stocks = {x: {"name": s["name"], "themes": member.get(x, []),
                  "in_index": x in indexed or x not in member, "source": "site"}
              for x, s in jp["stocks"].items()}
    for r in added:
        stocks.setdefault(r["ticker"], {"name": r["name"], "themes": member[r["ticker"]],
                                        "in_index": False, "source": f"added_{r['added']}"})
    return {
        "schema": THEMES_SCHEMA,
        "generated_at": now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "jp_as_of": jp["asOf"],
        "map_version": None,
        "candidates_version": None,
        "themes": themes,
        "stocks": stocks,
    }


def check_themes(doc: dict, jp: dict, prev: dict | None) -> list[str]:
    errors = []

    def need(ok, message):
        if not ok:
            errors.append(message)

    themes, stocks = doc["themes"], doc["stocks"]
    need(doc["schema"] == THEMES_SCHEMA, "schema が違う")
    for key in ("jp_as_of", "map_version", "candidates_version"):
        need(re.fullmatch(r"\d{4}-\d\d-\d\d", doc[key] or ""), f"{key} が日付でない: {doc[key]}")
    ids = [t["id"] for t in themes]
    need(len(ids) == len(set(ids)), "テーマのIDが重複している")
    need(all(i.startswith("jp:") for i in ids), "jp: で始まらないIDがある")

    member: dict[str, list[str]] = {}
    for t in themes:
        name = t["name"]
        need(t["candidates"], f"{name}: 銘柄がない")
        need(all(re.fullmatch(r"[0-9A-Z]{4}\.T", x) for x in t["tickers"] + t["candidates"]), f"{name}: 記号の形が違う銘柄がある")
        need(set(t["tickers"]) <= set(t["candidates"]), f"{name}: tickers が candidates に入っていない")
        need(set(t["candidates"]) <= set(stocks), f"{name}: stocks にない銘柄がある")
        need(t["etf_status"] in ("ok", "check", "none"), f"{name}: 状態が違う: {t['etf_status']}")
        if t["etf_status"] == "none":
            need(t["us_etf"] is None, f"{name}: 対応なしなのに米国ETFがある")
        else:
            need(re.fullmatch(r"[A-Z]{1,5}", t["us_etf"] or ""), f"{name}: 米国ETFの記号が違う: {t['us_etf']}")
        for x in t["candidates"]:
            member.setdefault(x, []).append(t["id"])
    indexed = {x for t in themes for x in t["tickers"]}
    for x, s in stocks.items():
        need(s["themes"] == member.get(x, []), f"{x}: themes が逆引きと違う")
        need(len(s["themes"]) <= MAX_THEMES, f"{x}: テーマが{MAX_THEMES}つを超えている")
        need(s["in_index"] == (x in indexed or not s["themes"]), f"{x}: in_index が違う")
    # 指数の計算に使った銘柄と同じか（買い候補が混ざっていないか）
    site = [g["tickers"] for g in jp["groups"] if g["level"] == "theme"]
    need([t["tickers"] for t in themes] == site, "tickers がサイトの指数の銘柄と違う")

    if prev:
        def count(d, only_ok):
            return len({x for t in d["themes"] if not only_ok or t["etf_status"] == "ok" for x in t["candidates"]})
        for only_ok, label in ((False, "買い候補"), (True, "対応ありの買い候補")):
            old, new = count(prev, only_ok), count(doc, only_ok)
            need(new > old * (1 - MAX_SHRINK), f"{label}が急に減った: {old} → {new}")
    return errors


# ---------------------------------------------------------------- membership_history.json

def update_history(prev: dict | None, doc: dict, cfg: dict, today: str) -> dict:
    """前回との違いだけを足す。過去の行は、to を入れる以外は変えない。

    期間は「from 以上、to 未満」。to は、いなくなった（変わった）最初の日。
    """
    h = json.loads(json.dumps(prev)) if prev else {
        "schema": HISTORY_SCHEMA, "start_date": today, "themes": [], "records": [], "etf": []}
    current = {t["id"]: t for t in doc["themes"]}
    replaced = {t["id"]: t.get("replaced_by") for t in cfg["themes"]}

    seen = set()
    for row in h["themes"]:
        if row["to"] is not None:
            continue
        t = current.get(row["id"])
        if t is None:
            row["to"], row["replaced_by"] = today, replaced.get(row["id"])
            continue
        seen.add(row["id"])
        if row["names"][-1]["name"] != t["name"]:
            row["names"].append({"name": t["name"], "from": today})
    for i, t in current.items():
        if i not in seen:
            h["themes"].append({"id": i, "names": [{"name": t["name"], "from": today}], "path": t["path"],
                                "from": today, "to": None, "replaced_by": None})

    def diff(rows, keys, now):
        """rows のうち今も続いている行と now を比べ、終わった行に to を入れて、新しい行を足す。"""
        alive = set()
        for row in rows:
            if row["to"] is None:
                key = tuple(row[k] for k in keys)
                if key in now:
                    alive.add(key)
                else:
                    row["to"] = today
        rows += [{**dict(zip(keys, key)), "from": today, "to": None} for key in now if key not in alive]

    diff(h["records"], ("theme", "ticker"), dict.fromkeys((t["id"], x) for t in doc["themes"] for x in t["candidates"]))
    diff(h["etf"], ("theme", "us_etf", "etf_status"), dict.fromkeys((t["id"], t["us_etf"], t["etf_status"]) for t in doc["themes"]))
    return h


def last_change(rows: list[dict]) -> str:
    return max(d for r in rows for d in (r["from"], r["to"]) if d)


def check_history(new: dict, prev: dict | None, doc: dict) -> list[str]:
    errors = []
    if new["schema"] != HISTORY_SCHEMA:
        errors.append("履歴の schema が違う")
    if prev:
        if new["start_date"] != prev["start_date"]:
            errors.append("履歴の start_date が変わった")
        for part in ("themes", "records", "etf"):
            if len(new[part]) < len(prev[part]):
                errors.append(f"履歴の {part} の行が減った")
            for a, b in zip(prev[part], new[part]):
                same = {k: b[k] for k in a}
                if a["to"] is None:  # 続いている行だけ、終わりの日・引き継ぎ先・名前の追加を認める
                    same["to"] = None
                    if part == "themes":
                        same["replaced_by"] = a["replaced_by"]
                        same["names"] = b["names"][:len(a["names"])]
                if a != same:
                    errors.append(f"履歴の {part} の過去の行が変わった: {a}")
    alive = Counter((r["theme"], r["ticker"]) for r in new["records"] if r["to"] is None)
    if alive != Counter((t["id"], x) for t in doc["themes"] for x in t["candidates"]):
        errors.append("履歴の今の銘柄が jp_themes.json と違う")
    return errors


# ---------------------------------------------------------------- ページ用のデータ

def build_page(doc: dict, cfg: dict, us: dict | None) -> dict:
    ledger = {t["id"]: t for t in cfg["themes"]}
    etfs = (us or {}).get("jpThemeEtfs") or {}
    bench, returns = etfs.get("bench"), etfs.get("returns", {})

    def strength(sym):
        r = returns.get(sym)
        return None if r is None or bench is None else round(r - bench, 2)

    return {
        "jpAsOf": doc["jp_as_of"],
        "usAsOf": etfs.get("asOf"),
        "spy": bench,
        "sample": bool((us or {}).get("sample")),
        "themes": [{
            "id": t["id"],
            "groupId": ledger.get(t["id"], {}).get("site"),
            "name": t["name"],
            "path": t["path"],
            "tickers": t["tickers"],
            "added": [x for x in t["candidates"] if x not in t["tickers"]],
            "etf": t["us_etf"],
            "etfName": cfg["etf_names"].get(t["us_etf"]),
            "status": t["etf_status"],
            "note": t["note"],
            "corr": ledger.get(t["id"], {}).get("corr"),
            "strength": strength(t["us_etf"]),
        } for t in doc["themes"]],
        "names": {x: s["name"] for x, s in doc["stocks"].items()},
    }


# ---------------------------------------------------------------- 実行

def read(path: Path) -> dict | None:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def write(path: Path, data: dict, indent: int | None = None) -> None:
    """一時ファイルに書いて読み直せることを確かめてから置き換える。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=indent,
                              separators=None if indent else (",", ":")) + "\n", encoding="utf-8")
    json.loads(tmp.read_text(encoding="utf-8"))
    tmp.replace(path)


def content(doc: dict | None) -> dict | None:
    """毎回変わる時刻を除いた中身。"""
    return doc and {k: v for k, v in doc.items() if k not in ("generated_at", "jp_as_of")}


def main() -> None:
    now = datetime.now(timezone.utc)
    today = now.astimezone(JST).strftime("%Y-%m-%d")
    cfg = load_themes()
    jp, us = read(SITE_DATA / "jp.json"), read(SITE_DATA / "us.json")
    prev_doc, prev_hist = read(KEEP_DIR / "jp_themes.json"), read(KEEP_DIR / "membership_history.json")

    try:
        doc = build_themes(jp, cfg, load_candidates(), now)
        hist = update_history(prev_hist, doc, cfg, today)
        doc["map_version"] = last_change(hist["etf"])
        doc["candidates_version"] = last_change(hist["records"])
        errors = check_themes(doc, jp, prev_doc) + check_history(hist, prev_hist, doc)
    except Exception as e:  # 設定の書き間違いなどでも、サイトの更新は続ける
        errors = [f"{type(e).__name__}: {e}"]

    ok = not errors
    if ok:
        if not jp.get("sample"):  # サンプルデータでは保存しない
            if content(doc) != content(prev_doc):
                write(KEEP_DIR / "jp_themes.json", doc, indent=1)
            if hist != prev_hist:
                write(KEEP_DIR / "membership_history.json", hist, indent=1)
        print(f"[yggdrasill] {len(doc['themes'])} テーマ・{len(doc['stocks'])} 銘柄・履歴 {len(hist['records'])} 行"
              f"（ETFの版 {doc['map_version']}・買い候補の版 {doc['candidates_version']}）")
    else:
        for e in errors[:20]:
            print(f"::error title=Yggdrasill用JSON::{e}")
        print("::error title=Yggdrasill用JSON::確かめで外れたため、前の版を公開します")
        doc, hist = prev_doc, prev_hist
    if doc and hist:
        write(OUT_DIR / "jp_themes.json", doc)
        write(OUT_DIR / "membership_history.json", hist)
        write(SITE_DATA / "jp_etf.json", build_page(doc, cfg, us))
    if path := os.environ.get("GITHUB_OUTPUT"):
        with open(path, "a", encoding="utf-8") as f:
            f.write(f"ok={'true' if ok else 'false'}\n")
    elif not ok:
        sys.exit(1)


if __name__ == "__main__":
    main()
