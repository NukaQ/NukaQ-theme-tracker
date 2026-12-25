"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { HeatCell, Loading, MarketBar, PeriodChips } from "@/components/ui";
import { useMarketData } from "@/lib/data";
import { fmtDiff, signClass } from "@/lib/format";
import { quoteUrl } from "@/lib/links";
import { useViewParams, withView } from "@/lib/params";
import type { MarketData, Period } from "@/lib/types";

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Etfs />
    </Suspense>
  );
}

type Value = number | null;
type Row = { symbol: string; name: string; group?: { id: string; name: string }; values: Value[] };

const diff = (a: Value, b: Value): Value => (a === null || b === null ? null : a - b);

function Etfs() {
  const { period, set } = useViewParams();
  const { data, error } = useMarketData("us"); // このページは米国株だけ

  return (
    <>
      <div className="toolbar">
        <h1 style={{ margin: 0 }}>米国ETF</h1>
        <PeriodChips value={period} onChange={(p) => set({ p })} />
      </div>
      <p className="muted small" style={{ margin: "0 0 12px" }}>
        日本のテーマに近い米国ETFは<Link className="link" href="/theme-etf/">日本テーマ×米国ETF</Link>のページで見られます。
      </p>
      {!data ? <Loading error={error} /> : <Tables data={data} period={period} />}
    </>
  );
}

function Tables({ data, period }: { data: MarketData; period: Period }) {
  const sp500 = data.benchmarks[0].returns[period];
  const etfs = data.etfs ?? [];
  const sectors: Row[] = etfs.filter((e) => e.kind === "sector").map((e) => {
    const v = e.returns[period];
    return { symbol: e.symbol, name: e.name, values: [v, diff(v, sp500)] };
  });
  const themes: Row[] = etfs.filter((e) => e.kind === "theme").flatMap((e) => {
    const group = data.groups.find((g) => g.id === e.groupId);
    if (!group) return [];
    const v = e.returns[period], site = group.returns[period];
    return [{ symbol: e.symbol, name: e.name, group, values: [v, site, diff(site, v)] }];
  });

  return (
    <>
      <MarketBar data={data} period={period} />

      <h2>セクターETF</h2>
      <p className="muted small" style={{ marginTop: -4 }}>S&amp;P500を11業種に分けたETFです。差は「ETF − S&amp;P500」です。</p>
      <EtfTable rows={sectors} period={period} first="ETF" cols={["騰落率", "S&P500との差"]} />

      <h2>テーマ型ETFとサイトの分類</h2>
      <p className="muted small" style={{ marginTop: -4 }}>値動きの近い分類と比べます。差は「サイト − ETF」です。</p>
      <EtfTable rows={themes} period={period} first="ETF / サイトの分類" cols={["ETF", "サイト", "差"]} />

      <h2>読み方</h2>
      <ul className="muted small" style={{ paddingLeft: 20, lineHeight: 1.8 }}>
        <li>上段の差がプラスなら、その業種は市場全体（S&amp;P500）より強い動きです。</li>
        <li>
          サイトの分類は全銘柄を同じ重みで平均します。SMHのように大きな会社の比重が高いETFと比べて差がプラスなら、最大手以外の銘柄が強い目安になります。
        </li>
        <li>ETFとサイトの分類は構成銘柄も違うため、差には中身の違いも含まれます。</li>
      </ul>
    </>
  );
}

/** 最後の列は差（ポイント）、それ以外は騰落率。 */
function EtfTable({ rows, period, first, cols }: { rows: Row[]; period: Period; first: string; cols: string[] }) {
  const [sort, setSort] = useState({ col: 0, asc: false });
  const val = (r: Row) => r.values[sort.col] ?? (sort.asc ? Infinity : -Infinity);
  const sorted = [...rows].sort((a, b) => (sort.asc ? val(a) - val(b) : val(b) - val(a)));

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{first}</th>
            {cols.map((c, i) => (
              <th key={c} className={`num sortable${i === sort.col ? " sorted" : ""}`} title="クリックで並べ替え"
                onClick={() => setSort((s) => ({ col: i, asc: s.col === i ? !s.asc : false }))}>
                {c}{i === sort.col ? (sort.asc ? " ▲" : " ▼") : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.symbol}>
              <td>
                <a href={quoteUrl("us", r.symbol)} target="_blank" rel="noreferrer">
                  <span className="ticker">{r.symbol}</span> <span className="small">{r.name}</span>
                </a>
                {r.group && (
                  <Link className="etf-group" href={withView("/theme/", "us", { id: r.group.id, p: period })}>
                    サイト: {r.group.name}
                  </Link>
                )}
              </td>
              {r.values.map((v, i) => (i < cols.length - 1
                ? <HeatCell key={cols[i]} v={v} period={period} />
                : <td key={cols[i]} className={`num ${signClass(v)}`}>{fmtDiff(v)}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
