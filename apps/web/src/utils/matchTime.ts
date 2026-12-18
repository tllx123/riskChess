/** 将毫秒时间戳格式化为 YYYY-MM-DD HH:mm；无效值返回 '-' */
export function formatMatchDateTime(ts?: number | null): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) {
    return '-';
  }
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '-';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '-';
  }
}

/** 根据显式时长或起止时间戳解析对局时长（毫秒），无效时返回 null */
export function resolveMatchDurationMs(
  startedAt?: number | null,
  finishedAt?: number | null,
  durationMs?: number | null
): number | null {
  if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0) {
    return durationMs;
  }
  if (
    typeof startedAt === 'number' &&
    Number.isFinite(startedAt) &&
    startedAt > 0 &&
    typeof finishedAt === 'number' &&
    Number.isFinite(finishedAt) &&
    finishedAt >= startedAt
  ) {
    return finishedAt - startedAt;
  }
  return null;
}

/** 将毫秒时长格式化为中文易读耗时（如 "42秒"、"8分15秒"、"1小时12分"） */
export function formatMatchDuration(durationMs?: number | null): string | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) {
    return null;
  }
  const totalSec = Math.max(0, Math.round(durationMs / 1000));
  if (totalSec < 60) {
    return `${totalSec}秒`;
  }
  if (totalSec < 3600) {
    const minutes = Math.floor(totalSec / 60);
    const seconds = totalSec % 60;
    return seconds > 0 ? `${minutes}分${seconds}秒` : `${minutes}分钟`;
  }
  const hours = Math.floor(totalSec / 3600);
  const remain = totalSec % 3600;
  const minutes = Math.floor(remain / 60);
  const seconds = remain % 60;
  if (minutes > 0 && seconds > 0) {
    return `${hours}小时${minutes}分${seconds}秒`;
  }
  if (minutes > 0) {
    return `${hours}小时${minutes}分`;
  }
  if (seconds > 0) {
    return `${hours}小时0分${seconds}秒`;
  }
  return `${hours}小时`;
}
