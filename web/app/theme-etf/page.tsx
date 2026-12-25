"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { EtfLink, STATUS, StatusMark, Strength, useThemeEtfs } from "@/components/ThemeEtf";
import { Chips, Loading, Pct } from "@/components/ui";
import { quoteUrl, stockHref } from "@/lib/links";
import { withView } from "@/lib/params";
import type { EtfStatus, ThemeEtf, ThemeEtfData } from "@/lib/types";

const MAX_HITS = 12; // 「銘柄から引く」に出す件数

export default function Page() {
  const { data, error, done } = useThemeEtfs();
  return (
    <>
      <h1 style={{ marginBottom: 4 }}>日本テーマ×米国ETF</h1>
      <p className="muted small" style={{ margin: "0 0 12px" }}>
        日本のテーマごとに、値動きの近い米国ETFを1本（または「なし」）当てた表です。
        ETFそのものの成績は<Link className="link" href="/etf/">米国ETF</Link>のページで見られます。
      </p>
      {data ? <Table data={data} /> : <Loading error={error ?? (done ? "データがまだありません" : null)} />}
    </>
  );
}

/** 全角英数字と半角を区別せずに探す。 */
const norm = (s: string) => s.normalize("NFKC").toLowerCase();
const codeOf = (ticker: string) => ticker.replace(".T", "");

function Table({ data }: { data: ThemeEtfData }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<EtfStatus | "all">("all");
  const [sector, setSector] = useState("all");
  const [sort, setSort] = useState<"strength" | "theme">("strength");
  // 開閉を手で変えた行だけを覚える（検索で自動で開いた行も閉じられる）
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  const query = norm(q.trim());
  const hits = useMemo(
    () => new Set(query ? Object.keys(data.names).filter((x) => norm(codeOf(x)).includes(query) || norm(data.names[x]).includes(query)) : []),
    [data, query],
  );
  const members = (t: ThemeEtf) => [...t.tickers, ...t.added];
  const hasHit = (t: ThemeEtf) => members(t).some((x) => hits.has(x));

  const sectors = ["all", ...new Set(data.themes.map((t) => t.path[0]))];
  const rows = data.themes.filter((t) =>
    (status === "all" || t.status === status)
    && (sector === "all" || t.path[0] === sector)
    && (!query || norm(t.name).includes(query) || norm(t.etf ?? "").includes(query) || hasHit(t)));
  if (sort === "strength") rows.sort((a, b) => (b.strength ?? -Infinity) - (a.strength ?? -Infinity));

  const maxStrength = Math.max(0.01, ...data.themes.map((t) => Math.abs(t.strength ?? 0)));
  const count = (s: EtfStatus) => data.themes.filter((t) => t.status === s).length;
  const indexed = new Set(data.themes.flatMap((t) => t.tickers));
  const added = new Set(data.themes.flatMap((t) => t.added).filter((x) => !indexed.has(x)));

  return (
    <>
      <div className="marketbar">
        <b>前夜の米国{data.usAsOf && `: ${data.usAsOf} の引け`}</b>
        <span>SPY <Pct v={data.spy} digits={2} /></span>
        <span className="muted small">前夜の強さ＝ETFの前日比 − SPYの前日比（毎朝 06:40 ごろ更新）</span>
        {data.sample && <span className="badge warn">サンプルデータ</span>}
      </div>

      <div className="toolbar">
        <input className="search te-search" type="search" value={q} aria-label="テーマ・銘柄名・コード・ETFで検索"
          placeholder="例: 半導体、8035、トヨタ、SMH" onChange={(e) => { setQ(e.target.value); setToggled({}); }} />
        <Chips label="状態" value={status} onChange={setStatus}
          options={[{ id: "all", label: "すべて" }, ...(["ok", "check", "none"] as const).map((s) => ({ id: s, label: STATUS[s] }))]} />
        <Chips label="大分類" value={sector} onChange={setSector} options={sectors.map((s) => ({ id: s, label: s === "all" ? "すべて" : s }))} />
        <Chips label="並び順" value={sort} onChange={setSort}
          options={[{ id: "strength", label: "前夜の強さ順" }, { id: "theme", label: "テーマ順" }]} />
      </div>

      <div className="te-legend small">
        <span><StatusMark status="ok" /> {count("ok")}</span>
        <span><StatusMark status="check" /> {count("check")}（ETFは仮）</span>
        <span><StatusMark status="none" /> {count("none")}</span>
        <span><span className="member">8035 銘柄</span> 指数・ランキングに入る（{indexed.size}）</span>
        <span><span className="member added">＋6324 銘柄</span> 買い候補だけ（{added.size}。指数・ランキングには入らない）</span>
        <span className="grow-right muted">{rows.length} / {data.themes.length} テーマ</span>
      </div>

      {query.length >= 2 && hits.size > 0 && <StockHits data={data} hits={[...hits]} indexed={indexed} added={added} />}

      <div className="table-wrap">
        <table className="te-table">
          <thead>
            <tr>
              <th>テーマ</th>
              <th className="num te-wide">銘柄数<br />指数 ＋追加</th>
              <th>米国ETF</th>
              <th className="num">前夜の強さ</th>
              <th className="num te-wide">過去の連動</th>
              <th className="te-wide">状態</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const open = toggled[t.id] ?? (query.length >= 2 && hasHit(t));
              return (
                <Row key={t.id} t={t} data={data} hits={hits} open={open} maxStrength={maxStrength}
                  onToggle={() => setToggled((s) => ({ ...s, [t.id]: !open }))} />
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <div className="empty">当てはまるテーマがありません。</div>}
      </div>
      <p className="muted small">
        「過去の連動」は、2021〜2026年のETFの前夜の強さと、日本のテーマの寄り付きの窓（前日終値から始値までの動き）の相関です。1に近いほど連動しています。
        「買い候補」は銘柄を選ぶ仕組みの対象という意味で、売買を推奨するものではありません。
      </p>
    </>
  );
}

function Row({ t, data, hits, open, maxStrength, onToggle }: {
  t: ThemeEtf; data: ThemeEtfData; hits: Set<string>; open: boolean; maxStrength: number; onToggle: () => void;
}) {
  const counts = `${t.tickers.length} ＋${t.added.length}`;
  return (
    <>
      <tr>
        <td>
          <button className="te-toggle" aria-expanded={open} onClick={onToggle}>
            <span className="muted" aria-hidden>{open ? "▾" : "▸"}</span>
            <span>
              <b>{t.name}</b>
              <span className="te-sub muted te-wide">{t.path.slice(0, 2).join(" › ")}</span>
              <span className="te-sub te-narrow">{counts}銘柄・連動 {t.corr?.toFixed(2) ?? "—"}</span>
              <span className="te-sub te-narrow"><StatusMark status={t.status} /></span>
            </span>
          </button>
        </td>
        <td className="num te-wide">{counts}</td>
        <td><EtfLink t={t} /></td>
        <td className="num">
          <Strength v={t.strength} />
          <div className="te-bar">
            <div style={{ width: `${(Math.abs(t.strength ?? 0) / maxStrength) * 100}%`, background: (t.strength ?? 0) >= 0 ? "var(--up)" : "var(--down)" }} />
          </div>
        </td>
        <td className="num te-wide">{t.corr?.toFixed(2) ?? "—"}</td>
        <td className="te-wide"><StatusMark status={t.status} /></td>
      </tr>
      {open && (
        <tr className="te-detail">
          <td colSpan={6}>
            {t.note && <p className="small">メモ: {t.note}</p>}
            <div className="members">
              {t.tickers.map((x) => <Member key={x} ticker={x} name={data.names[x]} hit={hits.has(x)} />)}
              {t.added.map((x) => <Member key={x} ticker={x} name={data.names[x]} hit={hits.has(x)} added />)}
            </div>
            {t.groupId && <Link className="link small" href={withView("/theme/", "jp", { id: t.groupId })}>テーマの成績を見る</Link>}
          </td>
        </tr>
      )}
    </>
  );
}

/** 指数の銘柄はサイトの銘柄ページへ、買い候補だけの銘柄はページがないので Yahoo!ファイナンスへ。 */
function Member({ ticker, name, hit, added }: { ticker: string; name: string; hit: boolean; added?: boolean }) {
  const cls = `member${added ? " added" : ""}${hit ? " hit" : ""}`;
  const label = `${added ? "＋" : ""}${codeOf(ticker)} ${name.normalize("NFKC")}`;
  return added
    ? <a className={cls} href={quoteUrl("jp", ticker)} target="_blank" rel="noreferrer">{label}</a>
    : <Link className={cls} href={stockHref("jp", ticker)}>{label}</Link>;
}

function StockHits({ data, hits, indexed, added }: { data: ThemeEtfData; hits: string[]; indexed: Set<string>; added: Set<string> }) {
  return (
    <section className="panel section">
      <h2>銘柄から引く <span className="muted small">{hits.length > MAX_HITS ? `${hits.length}件中 ${MAX_HITS}件` : `${hits.length}件`}</span></h2>
      <div className="stock-hits">
        {hits.slice(0, MAX_HITS).map((x) => {
          const themes = data.themes.filter((t) => t.tickers.includes(x) || t.added.includes(x));
          return (
            <div key={x} className="stock-hit">
              <div>
                <b>{codeOf(x)}</b> {data.names[x].normalize("NFKC")}{" "}
                <span className={`member${added.has(x) ? " added" : ""}`}>{added.has(x) ? "買い候補だけ" : indexed.has(x) ? "指数の銘柄" : "テーマなし"}</span>
              </div>
              {themes.map((t) => (
                <div key={t.id} className="small">
                  <span className="muted">関連テーマ</span> {t.name} <span className="muted">→</span> <b>{t.etf ?? "なし"}</b>{" "}
                  {t.etf && <Strength v={t.strength} />} <StatusMark status={t.status} />
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}
