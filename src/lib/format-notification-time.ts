/**
 * 通知中心卡片时间显示规则（任务 / 通知 / 更新卡统一）：
 * - 当天：只显示 24 小时制时分，如「15:30」
 * - 昨天：「昨天 16:30」；前天：「前天 13:10」（不显示具体日期）
 * - 前天之前（超过三天）：只显示日期、不显示时分，如「2026/12/20」
 * 按本地自然日算昨天 / 前天，跨月、跨年、夏令时都不会错位。
 */
export function formatNotificationTime(ts: number, now: number = Date.now()): string {
  const date = new Date(ts);
  const today = new Date(now);
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // 夏令时切换日一天不是 24 小时，round 后仍是整数天数差
  const diffDays = Math.round((startOfDay(today) - startOfDay(date)) / 86_400_000);

  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  if (diffDays === 0) return `${hh}:${mm}`;
  if (diffDays === 1) return `昨天 ${hh}:${mm}`;
  if (diffDays === 2) return `前天 ${hh}:${mm}`;
  return date.toLocaleDateString("zh-CN");
}
