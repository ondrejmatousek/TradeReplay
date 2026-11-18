export const DAY_MS = 86400000;

// Input dates are UTC day boundaries; the end is exclusive. Tomorrow means "through now".
export function importRange(from, to, now = Date.now()) {
  const validDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
    && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d;
  if (!validDate(from) || !validDate(to)) throw new Error('Vyber platná data Od a Do.');
  const start = Date.parse(from), requestedEnd = Date.parse(to);
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  const closedMinuteEnd = Math.floor(now / 60000) * 60000;
  if (start < Date.parse('2003-05-04') || start >= Math.min(requestedEnd,closedMinuteEnd)
      || requestedEnd > today + DAY_MS || requestedEnd - start > 732 * DAY_MS) {
    throw new Error('Vyber období od května 2003, nejvýše dva roky. Pro data včetně dneška zvol v poli Do zítřek; budoucí svíčky se nestahují.');
  }
  return { start, end: Math.min(requestedEnd,closedMinuteEnd), today, partial: requestedEnd > today };
}

export function isExpectedClosedDay(date) {
  return new Date(date).getUTCDay() === 6 || new Date(date).getUTCDay() === 0
    || ['01-01','12-25'].includes(date.slice(5));
}
