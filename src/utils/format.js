const UNITS = ['K', 'M', 'B', 'T'];

export function abbreviateNumber(value, maxDecimals = 0) {
  const n = value === null || value === '' ? NaN : Number(value);
  if (!Number.isFinite(n)) return '?';
  const abs = Math.abs(n);
  if (abs < 1000) return String(Math.round(n * 10 ** maxDecimals) / 10 ** maxDecimals);

  let unit = -1;
  let scaled = abs;
  while (scaled >= 1000 && unit < UNITS.length - 1) {
    scaled /= 1000;
    unit += 1;
  }
  const truncated = Math.floor(scaled * 10 + 1e-9) / 10;
  return `${n < 0 ? '-' : ''}${String(truncated)}${UNITS[unit]}`;
}
