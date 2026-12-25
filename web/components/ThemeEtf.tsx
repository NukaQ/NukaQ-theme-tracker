"use client";

import Link from "next/link";
import { useJson } from "@/lib/data";
import { fmtDiff, signClass } from "@/lib/format";
import { quoteUrl } from "@/lib/links";
import { withView } from "@/lib/params";
import type { EtfStatus, ThemeEtf, ThemeEtfData } from "@/lib/types";

export const useThemeEtfs = () => useJson<ThemeEtfData>("/data/jp_etf.json");

export const STATUS: Record<EtfStatus, string> = { ok: "✓ 対応あり", check: "！ 要確認", none: "― 対応なし" };

export function StatusMark({ status }: { status: EtfStatus }) {
  return <span className={`etf-status ${status}`}>{STATUS[status]}</span>;
}

/** 前夜の強さ（ETF − SPY、ポイント）。 */
export function Strength({ v }: { v: number | null }) {
  return <span className={`num ${signClass(v)}`}>{fmtDiff(v, 2)}</span>;
}

export function EtfLink({ t }: { t: ThemeEtf }) {
  if (!t.etf) return <span className="muted">なし</span>;
  return (
    <a href={quoteUrl("us", t.etf)} target="_blank" rel="noreferrer">
      <b>{t.etf}</b> <span className="small muted">{t.etfName}</span>
    </a>
  );
}

/** 銘柄ページの「関連テーマ・米国ETF」。日本株で、テーマに入っている銘柄だけに出す。 */
export function RelatedThemeEtfs({ ticker }: { ticker: string }) {
  const { data } = useThemeEtfs();
  const themes = data?.themes.filter((t) => t.tickers.includes(ticker) || t.added.includes(ticker)) ?? [];
  if (!data || themes.length === 0) return null;
  return (
    <section className="panel section">
      <h2>関連テーマ・米国ETF</h2>
      <ul className="related-etfs">
        {themes.map((t) => (
          <li key={t.id}>
            {t.groupId
              ? <Link className="tag" href={withView("/theme/", "jp", { id: t.groupId })}>{t.name}</Link>
              : <span className="tag">{t.name}</span>}
            <span className="muted" aria-hidden>→</span>
            <EtfLink t={t} />
            {t.etf && <span className="small">前夜の強さ <Strength v={t.strength} /></span>}
            <StatusMark status={t.status} />
          </li>
        ))}
      </ul>
      <p className="muted small">
        前夜の強さは、ETFの前日比からSPY（S&amp;P500）の前日比を引いた値です{data.usAsOf && `（米国 ${data.usAsOf} の引け）`}。
        <Link className="link" href={withView("/theme-etf/", "jp")}>すべてのテーマを見る</Link>
      </p>
    </section>
  );
}
