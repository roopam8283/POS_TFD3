/** Format elapsed time from order open as minutes, or hours and minutes. */
export function formatElapsed(
  openedAt: string | null | undefined,
  nowMs: number,
): string | null {
  if (!openedAt) {
    return null;
  }
  const started = new Date(openedAt).getTime();
  if (Number.isNaN(started)) {
    return null;
  }
  const totalMinutes = Math.max(0, Math.floor((nowMs - started) / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) {
    return `${minutes} min`;
  }
  if (minutes === 0) {
    return `${hours} hr`;
  }
  return `${hours} hr ${minutes} min`;
}
