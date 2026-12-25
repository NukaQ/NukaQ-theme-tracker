// 株価の更新予定（日本時間）。.github/workflows/update-and-deploy.yml の cron と合わせること。
const SLOTS = [
  { hour: 16, minute: 10, days: [1, 2, 3, 4, 5] }, // 日本株の大引け後（月〜金）
  { hour: 6, minute: 40, days: [2, 3, 4, 5, 6] }, // 米国株の取引終了後（火〜土）
];
const JST = 9 * 60 * 60_000;
const DAY = 24 * 60 * 60_000;

/** now までに来た更新予定のうち、いちばん新しいものの時刻（ミリ秒）。 */
export function latestSlot(now: number): number {
  // 9時間ずらして UTC として読むと、端末のタイムゾーンに関係なく日本時間になる
  const midnight = Math.floor((now + JST) / DAY) * DAY;
  let latest = 0;
  for (let back = 0; back < 7; back++) {
    const day = midnight - back * DAY;
    for (const s of SLOTS) {
      const at = day + (s.hour * 60 + s.minute) * 60_000 - JST;
      if (s.days.includes(new Date(day).getUTCDay()) && at <= now) latest = Math.max(latest, at);
    }
  }
  return latest;
}

/** 直近の更新予定より前のデータのままなら true。休業日も更新日時は進むので、くり返し true にはならない。 */
export function isStale(updatedAt: string, now: number): boolean {
  return new Date(updatedAt).getTime() < latestSlot(now);
}
