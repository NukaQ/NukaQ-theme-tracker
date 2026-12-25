"""「日本テーマ×米国ETF」ページのデータ（web/public/data/jp_etf.json）を作る。

update_data.py のあとに実行する。テーマに当てる米国ETFは config/jp_theme_etf.yaml に書く。
"""

from __future__ import annotations

import json
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "web" / "public" / "data"


def load_config() -> dict:
    with open(ROOT / "config" / "jp_theme_etf.yaml", encoding="utf-8") as f:
        return yaml.safe_load(f)


def symbols() -> list[str]:
    """テーマに当てた米国ETFの記号（重複なし）。"""
    return list(dict.fromkeys(t["etf"] for t in load_config()["themes"] if t.get("etf") and t.get("site")))


def build(jp: dict, us: dict, cfg: dict) -> dict:
    by_site = {t["site"]: t for t in cfg["themes"] if t.get("site")}
    etfs = us["jpThemeEtfs"]
    bench, returns = etfs["bench"], etfs["returns"]
    themes, names = [], {}
    for g in jp["groups"]:
        if g["level"] != "theme":
            continue
        t = by_site.pop(g["id"], None)
        if t is None:  # テーマの名前を変えたときなど。更新は止めずに、そのテーマだけ外す
            print(f"::warning::jp_theme_etf.yaml にないテーマ: {g['id']}")
            continue
        r = returns.get(t.get("etf"))
        themes.append({
            "id": g["id"],
            "name": g["name"],
            "path": g["path"][:-1],
            "tickers": g["tickers"],
            "etf": t.get("etf"),
            "etfName": cfg["etf_names"].get(t.get("etf")),
            "status": t["status"],
            "note": t.get("note"),
            "corr": t.get("corr"),
            "strength": None if r is None or bench is None else round(r - bench, 2),
        })
        names.update({x: jp["stocks"][x]["name"] for x in g["tickers"]})
    for site in by_site:
        print(f"::warning::jp_theme_etf.yaml の site に当たるテーマがない: {site}")
    return {"usAsOf": etfs["asOf"], "spy": bench, "sample": bool(us.get("sample")), "themes": themes, "names": names}


def main() -> None:
    jp, us = (json.loads((DATA_DIR / f"{m}.json").read_text(encoding="utf-8")) for m in ("jp", "us"))
    data = build(jp, us, load_config())
    (DATA_DIR / "jp_etf.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"[jp_etf] {len(data['themes'])} テーマ（米国 {data['usAsOf']} の引け）")


if __name__ == "__main__":
    main()
