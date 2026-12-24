"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getToken, lastUpdateStart, listRuns, startUpdate, type RunInfo } from "@/lib/admin";
import { fetchUpdatedAt, refreshData } from "@/lib/data";
import { isStale, latestSlot } from "@/lib/schedule";

type State =
  | { phase: "idle" }
  | { phase: "running"; url?: string }
  | { phase: "done" }
  | { phase: "error"; message: string; url?: string; retry: boolean };

const POLL_MS = 10_000;
const TIMEOUT_MS = 40 * 60_000;
const LIST_DELAY_MS = 60_000; // 起動した実行が GitHub の一覧に出るまで待つ時間

const isAnalysis = (r: RunInfo) => r.display_title.startsWith("AI解析");

/**
 * サイトを開いたとき、予定の更新がまだなら株価の更新を始める。
 * 起動には GitHub のトークンが必要なので、管理者のブラウザでだけ動く（ほかの人には何も表示しない）。
 */
export default function AutoUpdate() {
  const [state, setState] = useState<State>({ phase: "idle" });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  const seen = useRef<string | null>(null); // 表示中のデータの更新日時

  const check = useCallback(async (force = false) => {
    const token = getToken();
    if (!token || busy.current) return;
    busy.current = true;
    const began = Date.now();
    let followed = false; // 実行の完了を待ったか

    const finish = (s: State) => {
      busy.current = false;
      if (alive.current) setState(s);
    };

    const step = async (retry: boolean) => {
      try {
        const updatedAt = await fetchUpdatedAt();
        if (seen.current && seen.current !== updatedAt) refreshData();
        seen.current = updatedAt;
        if (!isStale(updatedAt, Date.now())) {
          return finish(followed ? { phase: "done" } : { phase: "idle" });
        }
        if (!alive.current) return;
        const slot = latestSlot(Date.now());
        const runs = await listRuns(token);
        const since = runs.filter((r) => new Date(r.created_at).getTime() >= slot);
        const active = runs.find((r) => r.status !== "completed");
        const failed = since.find((r) => r.conclusion !== "success" && !isAnalysis(r));
        const justStarted = Date.now() - lastUpdateStart() < LIST_DELAY_MS;

        if (!active && !justStarted && !since.some((r) => r.conclusion === "success")) {
          if (failed && !retry) {
            return finish({ phase: "error", message: "株価の更新に失敗しました", url: failed.html_url, retry: true });
          }
          if (!alive.current) return;
          await startUpdate(token);
          retry = false;
        }
        if (Date.now() - began > TIMEOUT_MS) {
          return finish({ phase: "error", message: "更新に時間がかかりすぎています", url: active?.html_url, retry: false });
        }
        if (!alive.current) return;
        followed = true;
        setState({ phase: "running", url: active?.html_url });
        timer.current = setTimeout(() => step(retry), POLL_MS);
      } catch (e) {
        finish({ phase: "error", message: `株価を更新できませんでした: ${(e as Error).message || e}`, retry: true });
      }
    };
    await step(force);
  }, []);

  useEffect(() => {
    alive.current = true;
    busy.current = false;
    check();
    // スマホなどで、開いたままのタブに戻ってきたときも確かめる
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  if (state.phase === "idle") return null;
  return (
    <div className="admin-bar" role="status">
      <span className="small">
        {state.phase === "running" && "株価を更新しています。2〜3分で自動的に表示が切り替わります"}
        {state.phase === "done" && <span className="up">最新の株価に更新しました</span>}
        {state.phase === "error" && <span className="down">{state.message}</span>}
        {"url" in state && state.url && <> ・<a href={state.url} target="_blank" rel="noreferrer">進み具合を見る</a></>}
      </span>
      {state.phase === "error" && state.retry && <button className="chip" onClick={() => check(true)}>再試行</button>}
    </div>
  );
}
