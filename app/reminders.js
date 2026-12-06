import { eventPlaces, eventSpans } from './model.js';

const encoder = new TextEncoder();
const escapeText = value => String(value).replaceAll('\\', '\\\\').replace(/\r\n|\r|\n/g, '\\n')
  .replaceAll(',', '\\,').replaceAll(';', '\\;');
const compactUTC = value => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const japanTime = (date, time) => Date.parse(`${date}T${time.padStart(5, '0')}:00+09:00`);

function fold(line) {
  const output = [];
  let part = '';
  let bytes = 0;
  for (const char of line) {
    const length = encoder.encode(char).length;
    if (bytes + length > 75) {
      output.push(part);
      part = ' ';
      bytes = 1;
    }
    part += char;
    bytes += length;
  }
  return [...output, part].join('\r\n');
}

function locationLabel(data, event) {
  const { status, places } = eventPlaces(data, event);
  if (status === 'online') return 'オンライン';
  if (!places.length) return '場所未掲載';
  const label = places.map(place => place.room).join('／');
  return status === 'partial' ? label + '／ほか未掲載' : label;
}

export function reminderEvents(data, grade, from) {
  if (!Number.isInteger(grade) || grade < 1 || grade > 6 || !/^\d{4}-\d\d-\d\d$/.test(from)) return [];
  const grouped = new Map();
  for (const event of data.events) {
    if (event.grade !== grade || event.kind !== 'lesson' || event.date < from || event.date > data.range.end) continue;
    const spans = eventSpans(data, event);
    if (!spans.length) continue;
    const start = japanTime(event.date, spans[0][0]);
    const end = japanTime(event.date, spans.at(-1)[1]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (!grouped.has(start)) grouped.set(start, { start, end, date: event.date, time: spans[0][0], lessons: [] });
    const item = grouped.get(start);
    item.end = Math.max(item.end, end);
    const group = event.group ? `（${event.group}）` : '';
    const room = locationLabel(data, event);
    const entry = { course: event.title, group, room };
    if (!item.lessons.some(existing => existing.course === entry.course && existing.group === group && existing.room === room)) {
      item.lessons.push(entry);
    }
  }
  return [...grouped.values()].sort((a, b) => a.start - b.start);
}

const distinct = values => [...new Set(values)];
const roomsFor = item => distinct(item.lessons.flatMap(lesson => lesson.room.split('／'))).join('／');
export function reminderTitle(item) {
  const subjects = distinct(item.lessons.map(lesson => lesson.course)).join('／');
  return `${subjects}｜${roomsFor(item)}`;
}

export function reminderCalendar(items, grade, now = Date.now()) {
  const header = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Timetable Viewer//Class reminders//JA', 'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:北里医学部 ${grade}年 授業通知`, 'X-WR-TIMEZONE:Asia/Tokyo'];
  const stamp = compactUTC(now);
  const events = items.flatMap(item => {
    const title = `${grade}年 ${reminderTitle(item)}`;
    const description = item.lessons.map(({ course, group, room }) => `${course}${group}　${room}`).join('\n');
    return [
      'BEGIN:VEVENT',
      `UID:kitasato-med-${grade}-${compactUTC(item.start)}@timetable.local`,
      'DTSTAMP:' + stamp,
      'DTSTART:' + compactUTC(item.start),
      ...(item.end > item.start ? ['DTEND:' + compactUTC(item.end)] : []),
      'SUMMARY:' + escapeText(title),
      'LOCATION:' + escapeText(roomsFor(item)),
      'DESCRIPTION:' + escapeText(description),
      'CLASS:PRIVATE',
      'BEGIN:VALARM',
      'TRIGGER:-PT20M',
      'ACTION:DISPLAY',
      'DESCRIPTION:' + escapeText(title),
      'END:VALARM',
      'END:VEVENT',
    ];
  });
  return [...header, ...events, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

export function downloadCalendar(file) {
  const address = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = address;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 30000);
}
