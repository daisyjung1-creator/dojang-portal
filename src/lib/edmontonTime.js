// The dojang's clock. All staff times and "today" follow Edmonton, whatever
// time zone the phone or computer is in (e.g. when travelling).
const TZ = 'America/Edmonton';
const PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
// Alberta stays on UTC-6 all year from Nov 2026. Devices with older time zone
// data still switch to UTC-7 in winter, so don't ask them after this moment.
const FIXED_FROM = Date.UTC(2026, 10, 1, 8);
const FIXED_OFFSET = -6 * 3600000;

function offsetAt(ms) {
  if (ms >= FIXED_FROM) return FIXED_OFFSET;
  const p = Object.fromEntries(PARTS.formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

// Timestamp → a Date whose getHours()/getDate()… read as Edmonton time.
// For showing only: never save it or compare it with a real timestamp.
export function toEdm(ts) {
  const ms = new Date(ts).getTime();
  const w = new Date(ms + offsetAt(ms));
  return new Date(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), w.getUTCHours(), w.getUTCMinutes(), w.getUTCSeconds());
}
export const nowEdm = () => toEdm(Date.now());

// Edmonton date + time ("2026-12-22", "16:20") → the real moment, safe to save.
export function edmToDate(date, hhmm) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, m] = String(hhmm).split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, m || 0);
  const guess = wall - offsetAt(wall + 7 * 3600000);
  return new Date(wall - offsetAt(guess));
}
