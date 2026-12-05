export const grades = [1, 2, 3, 4, 5, 6];
const dayFormatter = new Intl.DateTimeFormat('ja-JP', { timeZone: 'UTC', weekday: 'short' });
const tokyoFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
});
const utcDate = date => new Date(date + 'T00:00:00Z');

export function tokyoToday(now = new Date()) {
  const parts = Object.fromEntries(tokyoFormatter.formatToParts(now).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join('-');
}

export function shift(date, days) {
  const result = utcDate(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function weekOf(date) {
  const monday = shift(date, -((utcDate(date).getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, day) => shift(monday, day));
}

export function monthDates(date) {
  const first = date.slice(0, 7) + '-01';
  const last = shift(shiftMonth(first, 1), -1);
  const start = weekOf(first)[0];
  const end = weekOf(last)[6];
  const size = (utcDate(end) - utcDate(start)) / 86400000 + 1;
  return Array.from({ length: size }, (_, index) => shift(start, index));
}

export function shiftMonth(date, direction) {
  const start = utcDate(date.slice(0, 7) + '-01');
  start.setUTCMonth(start.getUTCMonth() + direction);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  start.setUTCDate(Math.min(Number(date.slice(-2)), end.getUTCDate()));
  return start.toISOString().slice(0, 10);
}

export function dateLabel(date) {
  const value = utcDate(date);
  return (value.getUTCMonth() + 1) + '/' + value.getUTCDate();
}

export const weekday = date => dayFormatter.format(utcDate(date));
export const rangeLabel = (start, end) => dateLabel(start) + '〜' + dateLabel(end);
export const weekdayLabel = date => dateLabel(date) + '（' + weekday(date) + '）';

export function eventsOn(data, grade, date) {
  return data.events.filter(event => {
    if (event.grade !== grade) return false;
    if (event.kind === 'rotation') return event.activeFrom <= date && date <= event.activeTo;
    return event.date === date;
  }).sort((a, b) => (a.periods?.[0] ?? 99) - (b.periods?.[0] ?? 99));
}

export function dayPlan(data, grade, date) {
  const coverage = data.coverage[grade];
  const day = coverage?.days[date];
  const events = eventsOn(data, grade, date);
  const filled = new Set(events.flatMap(event => event.periods ?? []));
  return {
    status: day?.kind ?? 'unknown',
    events,
    free: (day?.periods ?? []).filter(period => !filled.has(period)),
  };
}

export function eventPlaces(data, event) {
  if (event.mode === 'online' || event.mode === 'ondemand') {
    return { status: event.mode, places: [] };
  }
  const room = data.coverage[event.grade]?.commonRoom;
  const ids = event.locations ?? (event.useCommonRoom && room ? [room] : []);
  return {
    status: event.partialLocation ? 'partial' : ids.length ? 'confirmed' : 'missing',
    places: ids.filter(id => data.locations[id]).map(id => ({ id, ...data.locations[id] })),
  };
}

export function eventTime(data, event) {
  if (event.timeLabel) return event.timeLabel;
  if (event.startTime && event.endTime) return event.startTime + '–' + event.endTime;
  const table = data.periods[event.clock ?? 'medicine'];
  return event.periods?.map(period => table[period - 1].join('–')).join(' / ') ?? '時刻未掲載';
}

const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,
  char => String.fromCharCode(char.charCodeAt(0) - 0x60));

const nameKey = value => normalize(value).replace(/[\s・]/g, '');
export const nameMatches = (name, query) => nameKey(name).includes(nameKey(query));

export function facultyEvents(data, query, date, scope) {
  const week = weekOf(date);
  return data.events.filter(event => {
    if (!event.instructors?.some(name => nameMatches(name, query))) return false;
    if (scope === 'day') return event.date === date;
    if (scope === 'week') return week[0] <= event.date && event.date <= week[6];
    return true;
  });
}

export function searchEvents(data, query, grade) {
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return data.events.filter(event => {
    if (grade && event.grade !== grade) return false;
    const { status, places } = eventPlaces(data, event);
    const searchable = normalize([
      event.title, event.group, event.note,
      ...((event.instructors ?? []).flatMap(name => [name, nameKey(name)])),
      status === 'online' ? 'オンライン' : '',
      status === 'ondemand' ? 'オンライン オンデマンド' : '',
      ...places.flatMap(({ building, floor, room }) => [building, floor, room]),
    ].join(' '));
    return terms.every(term => searchable.includes(term));
  });
}

export function sourceURL(source, page = source.page) {
  return page ? new URL(source.url).href.split('#')[0] + '#page=' + page : source.url;
}
