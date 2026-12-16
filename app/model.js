export const grades = [1, 2, 3, 4, 5, 6];
const dayFormatter = new Intl.DateTimeFormat('ja-JP', { timeZone: 'UTC', weekday: 'short' });
const tokyoFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const utcDate = date => new Date(date + 'T00:00:00Z');

export function tokyoClock(now = new Date()) {
  const parts = Object.fromEntries(tokyoFormatter.formatToParts(now).map(({ type, value }) => [type, value]));
  return {
    date: [parts.year, parts.month, parts.day].join('-'),
    time: [parts.hour, parts.minute, parts.second].join(':'),
    minute: Number(parts.hour) * 60 + Number(parts.minute),
    second: Number(parts.second),
  };
}

export const tokyoToday = now => tokyoClock(now).date;

export function academicYear(date) {
  const year = Number(date.slice(0, 4));
  return date.slice(5) < '04-01' ? year - 1 : year;
}

export const academicRange = year => ({ start: `${year}-04-01`, end: `${year + 1}-03-31` });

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
export const isWeekend = date => utcDate(date).getUTCDay() % 6 === 0;
export const rangeLabel = (start, end) => dateLabel(start) + '〜' + dateLabel(end);
export const weekdayLabel = date => dateLabel(date) + '（' + weekday(date) + '）';

export function lessonStatus(event) {
  if (event.cancelled || /[（(]休講[）)]$/.test(event.title)) return 'cancelled';
  return event.makeup ? 'makeup' : '';
}

const isClosure = event => /^(?:(?:臨時)?休[校業]日?|[春夏冬]期休業)(?:[（(][^）)]+[）)])?$/.test(event.title);
export const closureLabel = event => /休校/.test(event.title) ? '休校' : '休業';
const isMakeupDay = event => event.kind === 'annual' && /補講日/.test(event.title);
const appearsOnWeekend = (event, date) => event.weekend || event.kind === 'lesson' ||
  (event.date === date && (isClosure(event) || isMakeupDay(event)));
const periodOnWeekend = (event, date) => event.weekendDates?.includes(date) ||
  (date === event.start && appearsOnWeekend(event, date));

export function isDayShown(data, date, grade = 0) {
  return !isWeekend(date) || data.events.some(event => (!grade || grade === event.grade) &&
    (event.kind === 'period' ? periodOnWeekend(event, date) : event.date === date && appearsOnWeekend(event, date)));
}

export function nextShownDay(data, date, direction) {
  let next = shift(date, direction);
  while (!isDayShown(data, next)) next = shift(next, direction);
  return next;
}

export function eventsOn(data, grade, date) {
  return data.events.filter(event => {
    if (event.grade !== grade) return false;
    if (event.kind === 'rotation') return !isWeekend(date) && event.activeFrom <= date && date <= event.activeTo &&
      !event.excludedDates?.includes(date);
    if (event.kind === 'period') return (!isWeekend(date) || periodOnWeekend(event, date)) &&
      event.start <= date && date <= event.end;
    if (isWeekend(date) && !appearsOnWeekend(event, date)) return false;
    return event.date === date;
  }).sort((a, b) => (a.periods?.[0] ?? 99) - (b.periods?.[0] ?? 99));
}

export function annualEvents(data, grade) {
  const entries = new Map();
  for (const event of data.events) {
    if (event.grade !== grade || !(event.annual || event.kind === 'annual' || isCalendarEvent(event))) continue;
    const start = event.dateRange?.[0] ?? event.start ?? event.date;
    const end = event.dateRange?.[1] ?? event.end ?? start;
    const key = [event.title.normalize('NFKC'), start, end].join('|');
    if (!entries.has(key) || event.date === start) entries.set(key, { event, start, end });
  }
  const rows = [...entries.values()];
  return rows.filter(({ event, start, end }) => start !== end || !isClosure(event) ||
    !rows.some(row => row.start !== row.end && row.event.title === event.title && row.start <= start && start <= row.end))
    .sort((a, b) => a.start.localeCompare(b.start));
}

export function dayPlan(data, grade, date) {
  const coverage = data.coverage[grade];
  const day = coverage?.days[date];
  const events = eventsOn(data, grade, date);
  const closure = events.find(event => event.kind === 'period' && isClosure(event)) ?? events.find(isClosure);
  const makeupDay = events.find(isMakeupDay);
  const makeupLessons = events.filter(event => lessonStatus(event) === 'makeup');
  const cancelledLessons = events.filter(event => lessonStatus(event) === 'cancelled');
  const remaining = events.filter(event => !isClosure(event) && !isMakeupDay(event));
  const activities = remaining.filter(event => !isCalendarEvent(event) && lessonStatus(event) !== 'cancelled');
  const filled = new Set(events.flatMap(event => event.periods ?? []));
  const ended = data.lectureEnd?.[grade];
  return {
    status: ['slots', 'rotation', 'overview'].includes(day?.kind) ? day.kind :
      events.length ? 'partial' : ended && ended < date && date <= `${data.year + 1}-03-31` ? 'lecture-ended' :
        isWeekend(date) ? 'unknown' : day?.kind ?? 'unknown',
    events, remaining, activities, closure, makeupDay, makeupLessons, cancelledLessons,
    closed: Boolean(closure && !activities.length && !/再実習|再試験/.test(closure.title)),
    makeupSource: day?.makeupSource,
    free: (!closure && (!isWeekend(date) || events.length) ? day?.periods ?? [] : []).filter(period => !filled.has(period)),
  };
}

export function eventPlaces(data, event) {
  if (event.mode === 'online' || event.mode === 'ondemand') {
    return { status: event.mode, places: [] };
  }
  const room = data.coverage[event.grade]?.commonRoom;
  const ids = event.locations ?? (event.useCommonRoom && room && !isCalendarEvent(event) ? [room] : []);
  return {
    status: event.partialLocation ? 'partial' : ids.length ? 'confirmed' : 'missing',
    places: ids.filter(id => data.locations[id]).map(id => ({ id, ...data.locations[id] })),
  };
}

export const minutes = value => Number(value.slice(0, -3)) * 60 + Number(value.slice(-2));

export function isCalendarEvent(event) {
  if (event.calendar !== undefined) return event.calendar;
  if (event.allDay) return false;
  if (event.kind === 'lesson') return /^(健康診断|合同慰霊祭|墓前祭|北里祭準備日?)$/.test(event.title);
  if (event.kind === 'period') {
    return /休業|北里祭|オリエンテーション/.test(event.title) && !/再実習|再試験/.test(event.title);
  }
  return event.kind === 'annual' && (/発表|判定/.test(event.title) ||
    !/試験|模試|CBT|OSCE|演習|臨床実習入門|医学研究入門/.test(event.title));
}

export function mergeCalendarEvents(events) {
  const key = event => [event.grade, event.date, event.title.replace(/^北里大学(?=合同慰霊祭$)/, '')].join('|');
  const annual = new Map(events.filter(event => event.kind === 'annual' && isCalendarEvent(event)).map(event => [key(event), event]));
  const merged = new Set();
  const rows = events.map(event => {
    if (event.kind !== 'lesson' || !isCalendarEvent(event)) return event;
    const calendar = annual.get(key(event));
    if (!calendar) return event;
    merged.add(calendar.id);
    return { ...event, title: calendar.title, locations: event.locations ?? calendar.locations,
      calendar: true, annual: true, calendarSource: { key: calendar.source, page: calendar.page } };
  });
  return rows.filter(event => !merged.has(event.id));
}

function scheduledSpans(data, event) {
  if (event.startTime) return [[event.startTime, event.endTime ?? event.startTime]];
  if (/^\d{1,2}:\d\d$/.test(event.timeLabel ?? '')) return [[event.timeLabel, event.timeLabel]];
  const table = data.periods[event.clock ?? data.gradeClocks?.[event.grade]] ?? [];
  return (event.periods ?? []).map(period => table[period - 1]).filter(Boolean);
}

export function eventSpans(data, event) {
  return event.mode === 'ondemand' || isCalendarEvent(event) ? [] : scheduledSpans(data, event);
}

export function eventTime(data, event) {
  if (event.timeLabel) return event.timeLabel;
  const spans = event.mode === 'ondemand' ? [] : scheduledSpans(data, event);
  return spans.length ? spans.map(([start, end]) => start === end ? start : `${start}–${end}`).join(' / ')
    : isCalendarEvent(event) ? '' : '時刻未掲載';
}

const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,
  char => String.fromCharCode(char.charCodeAt(0) - 0x60));

const nameKey = value => normalize(value).replace(/[\s・]/g, '');
export const nameMatches = (name, query) => nameKey(name).includes(nameKey(query));

export function searchEvents(data, query, grade) {
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return data.events.filter(event => {
    if ((grade && event.grade !== grade) || (event.date && isWeekend(event.date) && event.kind !== 'period' &&
        !appearsOnWeekend(event, event.date))) return false;
    const { status, places } = eventPlaces(data, event);
    const electives = data.electives?.slots[event.electiveSlot]?.choices ?? [];
    const lesson = lessonStatus(event);
    const searchable = normalize([
      event.title, event.group, event.note, event.locationLabel, event.locationNote, lesson === 'makeup' ? '補講' : lesson === 'cancelled' ? '休講' : '',
      ...((event.instructors ?? []).flatMap(name => [name, nameKey(name)])),
      status === 'online' ? 'オンライン' : '',
      status === 'ondemand' ? 'オンライン オンデマンド 動画視聴' : '',
      ...electives.flatMap(choice => [choice.title, choice.teacher, choice.location, choice.mode]),
      ...places.flatMap(({ building, floor, room, aliases }) => [building, floor, room, aliases]),
    ].join(' '));
    return terms.every(term => searchable.includes(term));
  });
}

export function sourceURL(source, page = source.page) {
  return page ? new URL(source.url).href.split('#')[0] + '#page=' + page : source.url;
}
