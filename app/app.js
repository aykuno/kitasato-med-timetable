import { mobileControls, mobileMarkup } from './mobile.js';
import { campusAreas, campusPlaces } from './campus.js';
import {
  grades, tokyoClock, tokyoToday, academicYear, academicRange, shift, weekOf, shiftMonth, monthDates, dateLabel, weekday,
  weekdayLabel, rangeLabel, dayPlan, isCalendarEvent, mergeCalendarEvents, eventPlaces, eventTime, eventSpans, minutes, isWeekend, isDayShown,
  nextShownDay, searchEvents, nameMatches, sourceURL, lessonStatus, closureLabel, annualEvents,
} from './model.js';

function safe(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

export function mountTimetable(base, mapUrls, additionalEditions = []) {
  const main = document.querySelector('main');
  const rangeBar = document.querySelector('#archive');
  const controls = document.querySelector('#controls');
  const schedule = document.querySelector('#schedule');
  const dialog = document.querySelector('#detail');
  const tabs = document.querySelector('.tabs');
  const ranges = { today: '日別', week: '週間', month: '月間', annual: '年間' };
  let lastRange = 'today';
  const icon = path => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  const sections = [
    ['timetable', '時間割', 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM8 3v4m8-4v4M3 10h18M8 14h1m4 0h3m-8 3h1m4 0h3'],
    ['search', '検索', 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6'],
    ['faculty', '教員', 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2'],
    ['places', '地図', 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z'],
    ['cafeteria', '学食', 'M4 3v6a3 3 0 0 0 6 0V3M7 3v18M19 3c-3 1-5 6-5 11h5m0-11v18'],
  ];
  tabs.innerHTML = sections.map(([key, name, path]) =>
    `<button type="button" data-view="${key}">${icon(path)}${name}</button>`).join('');
  rangeBar.className = 'range-bar';
  rangeBar.innerHTML = `<div class="segmented ranges" role="group" aria-label="時間割の表示期間">
    ${Object.entries(ranges).map(([key, label]) => `<button type="button" data-view="${key}">${label}</button>`).join('')}
    </div><p class="current-clock"><span>日本時間</span><time data-clock></time></p>
    <button type="button" class="month-link" data-year-months>月を選ぶ</button>`;
  const mastheadEdition = document.querySelector('.edition');
  const yearControl = document.createElement('select');
  yearControl.id = 'edition-year';
  yearControl.setAttribute('aria-label', '年度');
  mastheadEdition.replaceChildren(yearControl);
  const historyLink = `<a href="#updates" class="updates-link" aria-haspopup="dialog">${icon('M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l3 2')}更新履歴</a>`;
  mastheadEdition.insertAdjacentHTML('afterend', historyLink);
  const footer = document.querySelector('.footer');
  const links = document.createElement('div');
  links.className = 'footer-links';
  links.innerHTML = `${historyLink}<button type="button" data-elective-catalog>1年の選択科目</button>
    <button type="button" data-mobile-settings>インストール・オフライン</button>`;
  links.append(footer.querySelector('#about'));
  footer.prepend(links);

  const editions = new Map([base, ...additionalEditions].map(edition => [
    edition.year, { ...edition, events: mergeCalendarEvents(edition.events) },
  ]));
  const maxPublishedYear = Math.max(...editions.keys());
  const officialTimetable = { title: '北里大学医学部の公開時間表', url: 'https://www.kitasato-u.ac.jp/med/visitor/student.html' };
  let data, eventIndex, teacherNames;
  const inRange = date => data.range.start <= date && date <= data.range.end;
  const inCurrentYear = () => inRange(tokyoToday());
  const todayInYear = () => inCurrentYear() ? tokyoToday() : data.range.start;
  const published = () => editions.has(data.year);
  let clockDate = tokyoToday();
  const years = () => [...new Set([...editions.keys(), maxPublishedYear + 1, academicYear(clockDate)])].sort((a, b) => a - b);
  let pinned = 0;
  let preferredYear = 0;
  try {
    pinned = Number(localStorage.getItem('kitasato-grade'));
    preferredYear = Number(localStorage.getItem('kitasato-academic-year'));
  } catch { /* Browser storage is optional. */ }
  if (!years().includes(preferredYear) || preferredYear === academicYear(clockDate)) preferredYear = 0;
  const state = { view: 'today', date: clockDate, pin: grades.includes(pinned) ? pinned : 0, weekGrade: 0, searchGrade: 0, query: '', roomFilter: '', placeQuery: '', facultyQuery: '', facultyTeacher: '', dayMode: 'list' };
  state.monthGrade = 0;
  state.annualGrade = state.pin || 1;
  const campus = { area: 'medicine', selected: campusPlaces[0], enlarged: false };
  const kanaKey = value => value.normalize('NFKC').replace(/[ァ-ヶ]/g, char => String.fromCharCode(char.charCodeAt(0) - 96));
  const teacherReading = name => data.teacherReadings?.[name] ?? (/^[ぁ-ゖァ-ヶー・\s]+$/.test(name) ? name : '');
  const collator = new Intl.Collator('ja');
  const eventDate = event => event.kind === 'rotation' || event.kind === 'period' ? event.start : event.date;
  const yearLabel = date => `${date.slice(0, 4)}年${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`;
  const showableEvent = event => !event.date || !isWeekend(event.date) || event.weekend || ['lesson', 'period'].includes(event.kind);

  function chooseYear(year) {
    data = editions.get(year);
    if (!data) {
      const mapSources = new Set([
        ...Object.values(base.maps).map(map => map.source),
        ...Object.values(base.locations).flatMap(place => [place.map, place.roomSource]),
        ...Object.values(base.routes).flatMap(route => route.sources ?? ['medEntrances']),
      ]);
      const sources = Object.fromEntries([...mapSources].filter(key => base.sources[key]).map(key => [key, base.sources[key]]));
      data = { year, range: academicRange(year), events: [], coverage: {}, locations: base.locations,
        maps: base.maps, routes: base.routes, sources: { officialTimetable, ...sources }, attendance: [], officeHours: [] };
    }
    data = { ...data, cafeteria: data.cafeteria ?? base.cafeteria };
    eventIndex = new Map(data.events.map(event => [event.id, event]));
    teacherNames = [...new Set([
      ...data.events.flatMap(event => event.instructors ?? []),
      ...data.attendance.map(record => record.teacher),
      ...data.officeHours.map(record => record.teacher),
    ])].sort((a, b) => {
      const first = teacherReading(a);
      const second = teacherReading(b);
      return Number(!first) - Number(!second) || collator.compare(kanaKey(first), kanaKey(second)) || collator.compare(a, b);
    });
    Object.assign(state, { date: inRange(clockDate) ? clockDate : data.range.start, roomFilter: '', facultyTeacher: '' });
    yearControl.innerHTML = years().map(option => `<option value="${option}">${option}年度</option>`).join('');
    yearControl.value = String(year);
  }

  chooseYear(preferredYear || academicYear(clockDate));
  yearControl.addEventListener('change', () => {
    const year = Number(yearControl.value);
    if (!years().includes(year)) return;
    preferredYear = year === academicYear(clockDate) ? 0 : year;
    try { localStorage.setItem('kitasato-academic-year', String(preferredYear)); } catch { /* Applies to the current tab. */ }
    chooseYear(year);
    render();
  });

  const order = () => state.pin ? [state.pin, ...grades.filter(grade => grade !== state.pin)] : grades;
  const options = (selected, unfiltered) => [0, ...grades].map(grade =>
    `<option value="${grade}" ${selected === grade ? 'selected' : ''}>${grade ? grade + '年' : unfiltered}</option>`,
  ).join('');
  const dateValid = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
  const badge = (label, type = '') => `<span class="badge ${type}">${safe(label)}</span>`;
  const gradeBadge = grade => `<span class="grade-badge g${grade}">${grade}<small>年</small></span>`;
  const hasMakeup = plan => plan.makeupLessons.length > 0 || Boolean(plan.makeupDay);
  const lessonLabel = event => lessonStatus(event) === 'cancelled' ? '休講' : /試験/.test(event.title) ? '補講日の試験' : '補講';
  const lessonTitle = event => lessonStatus(event) === 'cancelled' ? event.title.replace(/[（(]休講[）)]$/, '').trim() : event.title;
  const isElectiveSlot = event => event.grade === 1 && event.title === '人間形成の基礎科目' && data.electives;

  function placeLine(event) {
    const { status, places } = eventPlaces(data, event);
    if (status === 'online') return '<span class="online-text">オンライン</span>';
    if (status === 'ondemand') return '<span class="online-text">動画視聴（オンデマンド）</span>';
    if (isElectiveSlot(event)) return '<span>科目別の教室・選択肢</span>';
    if (event.locationLabel) return safe(event.locationLabel);
    if (status === 'missing') return '<span class="missing-text">場所未掲載</span>';
    const list = places.map(place => safe(place.room)).join(' ／ ');
    return list + (status === 'partial' ? ' <span class="missing-text">ほか未掲載</span>' : '');
  }

  function eventRow(event, { showGrade = false, showDate = false } = {}) {
    const calendar = isCalendarEvent(event);
    const status = lessonStatus(event);
    const periods = event.periods?.join('・');
    const displayDate = showDate && !['rotation', 'period'].includes(event.kind) ? weekdayLabel(event.date) : '';
    const time = ['rotation', 'period'].includes(event.kind) ? rangeLabel(event.start, event.end) : event.mode === 'ondemand' ? '視聴時刻の指定なし' : eventTime(data, event);
    let kind = periods ? periods + '限' : '時刻未掲載';
    if (event.kind === 'rotation') kind = '臨床実習';
    if (event.kind === 'annual') kind = event.source === 'mock' || /試験|模試/.test(event.title) ? '試験・模試' : '年間予定';
    if (event.kind === 'period') kind = event.conflict ? '資料間で相違' : '期間';
    if (event.allDay) kind = '終日';
    if (event.mode === 'ondemand') kind = '配信';
    if (calendar) kind = '行事';
    const slotClass = event.annual || calendar ? ' annual-event' : '';
    const venue = status === 'cancelled' || event.kind === 'period' || (calendar && eventPlaces(data, event).status === 'missing') ? '' : placeLine(event);
    return `<button class="event${slotClass}${status ? ` event-${status}` : ''}" type="button" data-event="${safe(event.id)}">
      <span class="when"><strong>${safe(kind)}</strong>${displayDate ? `<span>${safe(displayDate)}</span>` : ''}${time ? `<span>${safe(time)}</span>` : ''}</span>
      <span class="event-body">
        <span class="event-title">${status ? badge(lessonLabel(event), status) : ''}${safe(lessonTitle(event))}</span>
        ${event.instructors?.length ? `<span class="event-teacher">${safe(event.instructors.join('、'))}</span>` : ''}
        <span class="event-place">${showGrade ? badge(event.grade + '年', 'soft') : ''}${event.group ? badge(event.group, 'group') : ''}${venue}</span>
      </span>
      <span class="chevron" aria-hidden="true"></span>
    </button>`;
  }

  function rotationRows(events, compact) {
    const content = events.map(event => `<button type="button" class="rotation" data-event="${event.id}">
      ${badge(event.group, 'group')} <span>${safe(event.title)}</span><span class="chevron" aria-hidden="true"></span>
    </button>`).join('');
    if (compact) return `<div class="rotation-label">臨床実習・${events.length}班 <span>時刻・場所未掲載</span></div><div class="rotations">${content}</div>`;
    return `<details class="rotation-card">
      <summary><span class="event-title">臨床実習・${events.length}班</span><span class="event-place">時刻・場所未掲載</span></summary>
      <div class="rotations">${content}</div>
    </details>`;
  }

  function freeRow(periods) {
    return `<div class="free-row">${badge('空き', 'free')} <span>${periods.join('・')}限 <small>時間表の空欄</small></span></div>`;
  }

  function statusMessage(plan, date) {
    if (plan.closed) return '';
    if (plan.status === 'overview') return '<p class="status-row">年間時間表の記載</p>';
    if (plan.status === 'lecture-ended') return '<p class="status-row">この日付の予定は公開資料に掲載されていません。</p>';
    if (plan.status === 'unknown') {
      const coveredPeriod = inRange(date);
      return `<div class="status-row">${badge('資料未確認', 'unknown')} <span>${coveredPeriod ? 'この日付・学年の予定は公開資料で確認できていません' : 'この日付は収録範囲外です'}</span></div>`;
    }
    if (plan.status === 'partial') {
      if (plan.events.length && plan.events.every(event => event.annual || isCalendarEvent(event))) return '';
      return `<div class="status-row">${badge('資料未確認', 'unknown')} <span>時限別の公開資料は確認できていません</span></div>`;
    }
    return '';
  }

  function planBody(plan, date, compact = false) {
    const classes = plan.remaining.filter(event => !isCalendarEvent(event));
    const rotations = classes.filter(event => event.kind === 'rotation');
    const special = classes.filter(event => event.annual);
    const lessons = classes.filter(event => event.kind !== 'rotation' && !event.annual);
    let content;
    if (compact) {
      const items = lessons.map(event => [event.periods?.[0] ?? 99, eventRow(event)]);
      for (const period of plan.free) items.push([period, freeRow([period])]);
      content = items.sort(([a], [b]) => a - b).map(([, row]) => row).join('');
    } else {
      content = lessons.map(event => eventRow(event)).join('') + (plan.free.length ? freeRow(plan.free) : '');
    }
    return planNotices(plan) + calendarRows(plan.remaining.filter(isCalendarEvent)) +
      special.map(event => eventRow(event)).join('') + content +
      (rotations.length ? rotationRows(rotations, compact) : '') + statusMessage(plan, date);
  }

  function calendarRows(events, showGrade = false) {
    if (!events.length) return '';
    return `<section class="calendar-events" aria-label="この日の行事">${events.map(event => eventRow(event, { showGrade })).join('')}</section>`;
  }

  function sourceLink(key, page, label, sources = data.sources) {
    const source = sources[key];
    if (!source) return '';
    const target = page ?? source.page;
    return `<a href="${safe(sourceURL(source, target))}" target="_blank" rel="noopener noreferrer">${safe(label ?? source.title)}${target ? ` <span> p.${target}</span>` : ''}</a>`;
  }

  function planNotices(plan, grade) {
    const prefix = grade ? `${grade}年 ` : '';
    const closure = plan.closure;
    const closed = closure ? `<div class="plan-notice closed"><strong>${prefix}${closureLabel(closure)}</strong>
      <span>${safe(closure.title)}${closure.kind === 'period' ? `（${rangeLabel(closure.start, closure.end)}）` : ''}</span>
      ${sourceLink(closure.source, closure.page, '出典')}</div>` : '';
    const makeup = hasMakeup(plan) ? `<div class="plan-notice makeup"><strong>${prefix}補講日</strong>
      <span>${safe(plan.makeupDay?.title ?? (plan.activities.length === plan.makeupLessons.length
        ? '対象科目の履修者のみ。該当する予定がなければ休み。' : '補講・試験は対象科目の履修者のみ。'))}</span>
      ${sourceLink(plan.makeupSource ?? plan.makeupDay?.source ?? plan.makeupLessons[0]?.source,
        plan.makeupSource ? undefined : plan.makeupDay?.page ?? plan.makeupLessons[0]?.page, '出典')}</div>` : '';
    return closed + makeup;
  }

  function showDialog(label, content) {
    document.querySelector('#detail-label').textContent = label;
    document.querySelector('#detail-body').innerHTML = content;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }

  function mapFigure(image, label, source, page, pins = [], edition = data) {
    if (!image || !mapUrls[image]) return '';
    const metadata = edition.maps[image];
    const fitWidth = Math.round(metadata.width / metadata.height * 3400) / 100;
    const markers = pins.map(({ point: [x, y], label, origin }, index) => `<span
      class="map-marker ${origin ? 'origin' : ''} ${y < (image === 'campus' ? 35 : 22) ? 'label-below' : ''}" style="--x:${x}%;--y:${y}%" ${index === 0 ? 'data-map-focus' : ''}>
      <i aria-hidden="true"></i><b>${safe(label)}</b></span>`).join('');
    return `<figure class="map-figure" style="--fit-width:${fitWidth}rem">
      <div class="map-viewport"><div class="map-frame">
        <img src="${safe(mapUrls[image])}" alt="${safe(label)}" width="${metadata.width}" height="${metadata.height}" loading="lazy">
        ${markers}</div></div>
      <figcaption><span>${sourceLink(source, page, undefined, edition.sources)}</span>
      <button type="button" class="text-button" data-map-zoom aria-pressed="false">拡大</button></figcaption>
    </figure>`;
  }

  function placeMaps(places) {
    const maps = new Map();
    for (const place of places) {
      const entries = [{ image: place.mapImage, page: place.mapPage, label: `${place.building} ${place.floor ?? ''}の地図`, pin: place.pin },
        ...(place.mapExtra ?? [])];
      for (const { image, label, page, pin } of entries) {
        if (!image) continue;
        if (!maps.has(image)) maps.set(image, { label, page: page ?? data.maps[image]?.page, source: place.map, pins: [] });
        const map = maps.get(image);
        if (!pin || map.pins.some(item => item.point.every((v, i) => v === pin.point[i]))) continue;
        // Keep nearby pins legible in the small campus overview and shared room areas.
        const labelText = place.site ? pin.label.replace(/^第一総合|^総合/, '') : pin.label;
        map.pins.push({ ...pin, label: labelText.replace(/^区画(\d+)$/, '$1') });
      }
    }
    return [...maps].map(([image, { label, page, source, pins }]) => mapFigure(image, label, source, page, pins)).join('');
  }

  function placeRoutes(places, arrival) {
    const routes = [...new Set(places.map(place => place.building))]
      .map(building => data.routes[building]).filter(Boolean);
    if (!routes.length) return '';
    return `<section class="detail-section route-group"><h3>新M号館からの行き方</h3>${routes.map(route => {
      const campus = route.point ? mapFigure('campus-route', '新M号館と目的地の位置を示した構内図', 'campus', 1, [
        { point: route.point, label: route.label }, { point: [32, 46.5], label: '新M号館', origin: true },
      ]) : '';
      const steps = arrival ? [...route.steps.slice(0, -1), arrival] : route.steps;
      return `<details class="venue-route" ${arrival ? 'open' : ''}>
        <summary>${safe(route.label)}</summary>
        ${campus}
        <ol>${steps.map(step => `<li>${safe(step)}</li>`).join('')}</ol>
        <div class="venue-route-sources">
          ${route.directions ? `<a href="${safe(route.directions)}" target="_blank" rel="noopener noreferrer">徒歩ルートを地図アプリで開く</a>` : ''}
          ${(route.sources ?? ['medEntrances']).map(key => sourceLink(key)).join('')}
        </div>
      </details>`;
    }).join('')}</section>`;
  }

  function showFloor(floor) {
    const image = 'new-m-' + floor;
    const groups = new Map();
    const facilities = [];
    for (const [id, place] of Object.entries(data.locations)) {
      if (place.mapImage === 'new-m-guide' && floor === 1) facilities.push({ id, ...place });
      if (place.mapImage !== image || !place.number) continue;
      if (!groups.has(place.number)) groups.set(place.number, []);
      groups.get(place.number).push({ id, ...place });
    }
    const entries = [...groups].sort(([a], [b]) => a - b);
    const roomButton = place => `<button type="button" class="venue-row" data-place="${safe(place.id)}">
      <strong>${place.number ? `<b class="room-number">${place.number}</b>` : ''}${safe(place.room)}</strong>
      <span></span><i class="chevron" aria-hidden="true"></i></button>`;
    const directory = entries.map(([number, rooms]) => {
      if (rooms.length === 1) return roomButton(rooms[0]);
      const first = rooms[0];
      return `<details class="room-group" data-group="${number}"><summary><b class="room-number">${number}</b>
        ${safe(first.room.slice(first.id.length))}（${safe(first.id)}〜${safe(rooms.at(-1).id)}）</summary>
        <p class="detail-note">${safe(first.mapNote)}</p>
        <div>${rooms.map(room => `<button type="button" class="pill" data-place="${safe(room.id)}">${safe(room.id)}</button>`).join('')}</div></details>`;
    }).join('');
    const map = data.maps[image];
    showDialog('新M号館', `<h2 id="detail-title">${floor}階の教室・施設</h2>
      <div class="floor-tabs" role="group" aria-label="新M号館の階を選択">
        ${[1, 2, 3, 4, 5, 6].map(n => `<button type="button" data-floor="${n}" aria-pressed="${n === floor}">${n}階</button>`).join('')}
      </div>
      <p class="detail-note">図の番号をタップして教室・施設を表示</p>
      <div class="floor-plan">${mapFigure(image, '新M号館' + floor + '階の平面図', map.source, map.page)}</div>
      <div class="floor-list">${directory}</div>
      ${facilities.length ? `<h3>入口・学生用設備</h3>
        ${mapFigure('new-m-guide', '新M号館1階の学生関係エリア', 'medEntrances', 27)}
        <div class="floor-list">${facilities.map(roomButton).join('')}</div>` : ''}`);
    const frame = dialog.querySelector('.floor-plan .map-frame');
    for (const [number, rooms] of entries) {
      const first = rooms[0];
      for (const { pin } of [first, ...(first.mapExtra ?? [])]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'floor-pin';
        button.textContent = number;
        button.style.left = pin.point[0] + '%';
        button.style.top = pin.point[1] + '%';
        if (rooms.length === 1) button.dataset.place = first.id;
        else button.dataset.floorGroup = number;
        button.setAttribute('aria-label', number + '番 ' + (rooms.length === 1 ? first.room : first.mapNote));
        frame.append(button);
      }
    }
    dialog.querySelector('.floor-tabs [aria-pressed=true]').focus({ preventScroll: true });
  }

  function roomDetails(place, compact = false) {
    return `<div class="venue-detail">
      ${place.room === place.building && !place.floor && !place.address ? '' :
        `<p class="detail-when">${safe(place.address ?? [place.building, place.floor, place.number && '図の' + place.number + '番'].filter(Boolean).join('・'))}</p>`}
      ${place.mapNote && !compact ? `<p class="detail-note">${safe(place.mapNote)} ${place.roomSource ? sourceLink(place.roomSource) : ''}</p>` : ''}
      ${place.building === '新M号館' && data.maps['new-m-6'] ? `<button type="button" class="pill" data-floor="${parseInt(place.floor, 10)}">${safe(place.floor)}の教室一覧</button>` : ''}
      <button type="button" class="pill" data-room-events="${safe(place.id)}">この場所の予定</button>
    </div>`;
  }

  function showPlace(id) {
    const place = { id, ...data.locations[id] };
    showDialog('場所', `<h2 id="detail-title">${safe(place.room)}</h2>${roomDetails(place)}${placeMaps([place])}${placeRoutes([place])}`);
  }

  function electiveChoices(event) {
    const slot = data.electives.slots[event.electiveSlot];
    const choices = slot ? `<ul class="elective-choices">${slot.choices.map(choice => `<li>
      <div><strong>${safe(choice.title)}</strong><small>${safe(choice.teacher)}</small></div>
      ${choice.location ? `<button type="button" class="pill" data-place="${safe(choice.location)}">${safe(choice.location)}</button>` : `<span>${safe(choice.mode)}</span>`}
    </li>`).join('')}</ul><p class="clock-sources">${sourceLink(slot.source)} ${sourceLink('generalChanges')}</p>` :
      `<p class="detail-note">この枠の科目別教室は未確認です。</p><p>${sourceLink('generalOptions')}</p>`;
    return `<section class="detail-section"><h3>この枠の選択科目</h3>${choices}
      <button type="button" class="pill" data-elective-catalog>前期・後期の選択科目一覧</button></section>`;
  }

  function showElectiveCatalog() {
    const groups = data.electives.catalog.map(({ label, courses }) => `<section class="detail-section">
      <h3>${safe(label)}</h3><ul class="elective-catalog">${courses.map(course => `<li>${safe(course.title)} <small>${safe(course.units)}単位</small></li>`).join('')}</ul>
    </section>`).join('');
    showDialog('医学部1年', `<h2 id="detail-title">1群の選択科目</h2>
      <p class="detail-when">${data.year}年度。開講枠や履修条件は一般教育部の案内で確認できます。</p>
      <p class="clock-sources">${sourceLink('medicineElectiveRules')} ${sourceLink('generalOptions')}</p>${groups}`);
  }

  function showEvent(event, annual = false) {
    const calendar = isCalendarEvent(event);
    const lesson = lessonStatus(event);
    const { status, places } = eventPlaces(data, event);
    const source = data.sources[event.source];
    const time = eventTime(data, event);
    const when = annual && event.dateRange ? rangeLabel(...event.dateRange) : event.kind === 'rotation'
      ? rangeLabel(event.start, event.end) + ' · ' + event.group
      : event.kind === 'period' ? `${rangeLabel(event.start, event.end)}${event.allDay ? ' · 終日表示' : 'の期間'}`
        : [weekdayLabel(event.date) + (event.openEnded ? '〜' : ''), !calendar && event.periods ? event.periods.join('・') + '限' : '',
          event.mode === 'ondemand' ? '視聴時刻の指定なし' : time].filter(Boolean).join(' · ');
    const calendarSource = event.calendarSource;
    const rows = places.map(place => `<li>
      <strong>${safe(place.room)}</strong>
      ${roomDetails(place, !!place.site)}
    </li>`).join('');
    const location = lesson === 'cancelled' ? '' : rows ? `<ul class="locations">${rows}</ul>${placeMaps(places)}` :
      isElectiveSlot(event) || event.kind === 'period' || (calendar && status === 'missing') ? '' : `<p>${placeLine(event)}</p>`;
    showDialog(event.grade + '年' + (calendar ? ' / 行事' : event.kind === 'rotation' ? ' / 臨床実習' : ''), `
      <h2 id="detail-title">${lesson ? badge(lessonLabel(event), lesson) : ''}${safe(lessonTitle(event))}</h2>
      <p class="detail-when">${safe(when)}${event.group && event.kind !== 'rotation' ? ' · ' + safe(event.group) : ''}</p>
      ${event.conflict ? badge('資料間で日程が異なります', 'unknown') : ''}
      ${event.instructors?.length || event.instructorNote ? `<section class="detail-section"><h3>担当教員</h3><p>${safe(event.instructors?.join('、'))}</p>${event.instructorNote ? `<p class="detail-note">${safe(event.instructorNote)}</p>` : ''}</section>` : ''}
      ${location ? `<section class="detail-section"><h3>場所</h3>
        ${rows && event.locationLabel ? `<p class="venue-summary"><strong>${safe(event.locationLabel)}</strong></p>` : ''}
        ${event.locationNote ? `<p class="detail-note">${safe(event.locationNote)}</p>` : ''}
        ${location}
        ${status === 'partial' ? '<p class="missing-text">その他の教室は場所未掲載</p>' : ''}
        ${event.kind === 'rotation' ? `<p class="detail-note">参考図・北里大学病院とIPE棟</p>${mapFigure('hospital-overview', '大学病院・IPE全体図', 'hospital', 16)}` : ''}
      </section>` : ''}
      ${isElectiveSlot(event) ? electiveChoices(event) : ''}
      ${event.note ? `<p class="detail-note">${safe(event.note)}</p>` : ''}
      <section class="detail-section"><h3>出典</h3>
        <p>${sourceLink(event.source, event.page)}</p>
        ${calendarSource ? `<p>${sourceLink(calendarSource.key, calendarSource.page)}</p>` : ''}
        <p class="detail-note">資料の更新日 ${safe(source.updated?.replaceAll('-', '/') ?? '公開資料に明記なし')}</p>
        ${source.note ? `<p class="detail-note">${safe(source.note)}</p>` : ''}
        ${event.otherSources?.length ? `<ul class="source-list">${event.otherSources.map(key => `<li>${sourceLink(key, key === 'calendar' && data.year === 2026 ? (eventDate(event) >= '2026-11-07' ? 2 : 1) : undefined)}</li>`).join('')}</ul>` : ''}
      </section>${placeRoutes(places)}`);
  }

  function showUpdates(filter = 'all') {
    const rows = [
      ...(data.updates ?? []).map(item => ({ ...item, category: 'schedule' })),
      ...(base.appUpdates ?? []).map(item => ({ ...item, category: 'app' })),
    ].filter(item => filter === 'all' || item.category === filter)
      .sort((a, b) => b.publishedOn.localeCompare(a.publishedOn));
    const filters = { all: 'すべて', schedule: '時間割', app: 'アプリ' };
    const entries = rows.map((item, index) => {
      const { publishedOn, grade, date, title, detail, source, updated, page } = item;
      const isApp = item.category === 'app';
      const day = dateValid(date) && inRange(date);
      const heading = rows[index - 1]?.publishedOn !== publishedOn
        ? `<h3><time datetime="${safe(publishedOn)}">${safe(yearLabel(publishedOn))}</time></h3>` : '';
      return `${heading}<article class="update-entry">
        <div class="update-meta">${badge(isApp ? 'アプリ' : '時間割', isApp ? 'soft' : 'pin')}
          ${grades.includes(grade) ? gradeBadge(grade) : ''}
          ${day ? `<span>対象日 ${safe(weekdayLabel(date))}</span>` : ''}</div>
        <h4>${safe(title)}</h4>${detail ? `<p>${safe(detail)}</p>` : ''}
        ${updated ? `<small>公式資料の更新日　${safe(yearLabel(updated))}</small>` : ''}
        ${day || data.sources[source] ? `<div class="update-actions">
          ${day ? `<button type="button" class="pill" data-update-day="${safe(date)}" data-grade="${safe(grade)}">${safe(dateLabel(date))}の時間割へ</button>` : ''}
          ${source ? sourceLink(source, page, '公式資料') : ''}</div>` : ''}
      </article>`;
    }).join('');
    showDialog(`${data.year}年度の時間割・アプリ`, `<h2 id="detail-title">更新履歴</h2>
      <p class="detail-note">ビューアに反映した日付順です。</p>
      <div class="segmented update-filters" role="group" aria-label="更新の種類">${Object.entries(filters).map(([key, label]) =>
        `<button type="button" data-update-filter="${key}" aria-pressed="${filter === key}">${label}</button>`).join('')}</div>
      <div class="update-list">${entries || '<p class="detail-note">この年度の更新履歴はまだありません。</p>'}</div>`);
  }

  function syncUpdates() {
    if (location.hash === '#updates') showUpdates();
    else if (dialog.open && dialog.querySelector('.update-list')) dialog.close();
  }
  window.addEventListener('hashchange', syncUpdates);
  dialog.addEventListener('close', () => {
    if (location.hash === '#updates' && !dialog.open) {
      history.replaceState(history.state, '', location.pathname + location.search);
    }
  });

  function showAbout() {
    showDialog(data.year + '年度', `<h2 id="detail-title">収録範囲・資料一覧</h2>
      <p class="detail-when">${published() ? `${yearLabel(data.range.start)}〜${yearLabel(data.range.end)}の公開資料を収録しています。年間時間表と週間時間表の出典は予定詳細に表示します。`
        : `${data.year}年度の時間表は未収録です。`}</p>
      <section class="detail-section"><h3>表示の意味</h3>
        <dl class="legend"><dt>空き</dt><dd>掲載された時限の欄が空白です。</dd>
        <dt>休業・休校</dt><dd>資料に記載された対象学年に表示します。</dd>
        <dt>休講</dt><dd>科目・時限・クラス単位の取り消しです。</dd>
        <dt>補講</dt><dd>対象科目の履修者に指定された授業・試験です。</dd>
        <dt>行事</dt><dd>学部暦に記載された節目や式典、祝日などです。</dd>
        <dt>場所未掲載</dt><dd>予定の記載があり、個別の場所は資料から確定できません。</dd>
        <dt>資料未確認</dt><dd>当日の時間割や詳細を収録できていない範囲です。</dd></dl>
      </section>
      <section class="detail-section"><h3>大学の公開資料</h3>
        <ul class="source-list">${Object.entries(data.sources).map(([key, source]) =>
          `<li>${sourceLink(key)} <span>${source.updated ? safe(source.updated.replaceAll('-', '/')) + '更新' : ''}</span></li>`,
        ).join('')}</ul>
      </section>`);
  }

  function gradeContext(grade, date) {
    const ended = data.lectureEnd?.[grade];
    return ended && date > ended && date <= `${data.year + 1}-03-31`
      ? `<p class="grade-context">${dateLabel(ended)} 総合講義終了</p>` : '';
  }

  function renderAnnual() {
    const grade = state.annualGrade;
    const entries = annualEvents(data, grade);
    const pending = (data.annualNotes ?? []).filter(note => note.grade === grade);
    const months = new Map();
    for (const { event, start, end } of entries) {
      const month = start.slice(0, 7);
      if (!months.has(month)) months.set(month, []);
      const dates = start === end ? weekdayLabel(start) + (event.openEnded ? '〜' : '') :
        `${dateLabel(start)}〜${end.startsWith(month.slice(0, 4)) ? dateLabel(end) : yearLabel(end)}`;
      months.get(month).push(`<li><button type="button" class="annual-row" data-annual-event="${safe(event.id)}">
        <span>${safe(dates)}${event.timeLabel ? ` · ${safe(event.timeLabel)}` : ''}</span>
        <strong>${safe(event.title)} ${event.conflict ? badge('日程に差異', 'unknown') : ''}</strong>
      </button></li>`);
    }
    const sections = [...months].map(([month, rows]) => `<section class="annual-month grade-card" id="annual-${month}">
      <h2>${Number(month.slice(0, 4))}年${Number(month.slice(5))}月</h2><ul class="annual-list">${rows.join('')}</ul></section>`).join('');
    const monthKeys = [...months.keys()];
    const jumps = monthKeys.map(month => {
      const monthNumber = month.slice(5);
      const repeated = monthKeys.some(other => other !== month && other.endsWith(monthNumber));
      const year = repeated ? `${month.slice(2, 4)}年` : '';
      return `<a class="pill" href="#annual-${month}">${year}${Number(monthNumber)}月</a>`;
    }).join('');
    const sources = ['calendar', grade <= 4 ? `g${grade}annual` : `g${grade}`, ...(grade === 6 ? ['mock'] : [])]
      .filter(key => data.sources[key]);
    schedule.innerHTML = `
      ${jumps ? `<nav class="annual-months" aria-label="年間行事予定の月へ移動">${jumps}</nav>` : ''}
      ${sections || '<p class="message empty">この学年の年間行事予定は未収録です。</p>'}
      ${pending.length ? `<section class="annual-month grade-card"><h2>日程未公表</h2><ul class="annual-pending">
        ${pending.map(note => `<li>${safe(note.title)} ${sourceLink(note.source, note.page, '出典')}</li>`).join('')}
      </ul></section>` : ''}
      ${sources.length ? `<p class="annual-sources">${sources.map(key => sourceLink(key)).join('')}</p>` : ''}`;
  }

  function showYearMonths() {
    const months = Array.from({ length: 12 }, (_, index) => shiftMonth(`${data.year}-04-01`, index));
    showDialog(data.year + '年度', `<h2 id="detail-title">年度の月を選ぶ</h2>
      <div class="year-months">${months.map(date => `<button type="button" class="pill" data-year-month="${date}">
        ${Number(date.slice(5, 7))}月${date.startsWith(String(data.year)) ? '' : `<small>${data.year + 1}年</small>`}
      </button>`).join('')}</div>`);
  }

  function clockGuide() {
    const rows = data.clockReferences.map(({ label, clock, sources }) => {
      const times = data.periods[clock].map(([start, end], index) =>
        `<li><strong>${index + 1}限</strong><span>${start}–${end}</span></li>`).join('');
      return `<section><h3>${safe(label)}</h3><ul>${times}</ul><p class="clock-sources">${sources.map(key => sourceLink(key)).join('')}</p></section>`;
    }).join('');
    return `<details class="clock-guide"><summary>授業時間・出典</summary>${rows}
      <p class="detail-note">1群の物理学実験・生物学実験・化学実験は大学の授業時間資料に別規定があります。4・5年の臨床実習は配置表の期間を表示します。</p></details>`;
  }

  function dayCards(date, gradeFilter = 0) {
    if (!isDayShown(data, date, gradeFilter)) return '<p class="message empty">この土日には公開資料に掲載された予定がありません。</p>';
    const content = (gradeFilter ? [gradeFilter] : order()).map(grade => {
      const plan = dayPlan(data, grade, date);
      if (isWeekend(date) && !plan.events.length) return '';
      const count = plan.remaining.length;
      const label = plan.status === 'rotation' ? count + '班' : count ? count + '件' :
        plan.status === 'slots' && !plan.closure && !hasMakeup(plan) ? '公開時間表に予定なし' : '';
      return `<section class="grade-card" data-grade="${grade}" tabindex="-1">
        <header class="grade-header">${gradeBadge(grade)}<h2>${grade}年の予定</h2>
          ${state.pin === grade ? badge('自分の学年', 'pin') : ''}<span class="grade-count">${safe(label)}
          ${plan.cancelledLessons.length ? badge('休講あり', 'cancelled') : ''}</span></header>
        ${gradeContext(grade, date)}${planBody(plan, date)}
      </section>`;
    }).join('');
    return `<div class="day-stack">${content}</div>`;
  }

  function cinemaTimeline(date) {
    if (!isDayShown(data, date)) return dayCards(date);
    const plans = order().map(grade => [grade, dayPlan(data, grade, date)]);
    const events = plans.flatMap(([, plan]) => plan.remaining);
    const entries = plans.flatMap(([, plan]) => plan.activities)
      .map(event => ({ event, spans: eventSpans(data, event) }));
    const timed = entries.filter(({ spans }) => spans.length);
    const byStart = (a, b) => minutes(a.spans[0][0]) - minutes(b.spans[0][0]) || a.event.grade - b.event.grade;
    const timedGroups = new Map();
    for (const row of timed.sort(byStart)) {
      const start = row.spans[0][0];
      if (!timedGroups.has(start)) timedGroups.set(start, []);
      timedGroups.get(start).push(row);
    }
    const eventsByTime = [...timedGroups].map(([time, rows]) => `<section class="time-group grade-card">
      <h3><time>${safe(time)}</time></h3>
      ${rows.map(({ event }) => eventRow(event, { showGrade: true })).join('')}
    </section>`).join('');
    const untimed = plans.map(([grade, plan]) => {
      const entries = plan.activities.filter(event => !event.allDay && !eventSpans(data, event).length);
      const rotations = entries.filter(event => event.kind === 'rotation');
      const items = entries.filter(event => event.kind !== 'rotation');
      if (!entries.length && (grade !== 6 || plan.events.length)) return '';
      if (isWeekend(date) && !entries.length) return '';
      return `<section class="grade-card" id="untimed-grade-${grade}"><header class="grade-header">${gradeBadge(grade)}<h3>${grade}年</h3></header>
        ${gradeContext(grade, date)}
        ${items.map(event => eventRow(event)).join('')}
        ${rotations.length ? rotationRows(rotations, false) : ''}
        ${statusMessage(plan, date)}
      </section>`;
    }).join('');
    const chart = timed.length || entries.some(({ event }) => event.allDay) || plans.some(([, plan]) => plan.closed)
      ? timeChart(plans, timed, date) :
      '<p class="message empty">時刻付きの予定はありません。</p>';
    const cancelled = plans.flatMap(([, plan]) => plan.cancelledLessons);
    const cancellations = cancelled.length ? `<section class="timeline-cancellations grade-card" aria-label="休講の科目">
      ${cancelled.map(event => eventRow(event, { showGrade: true })).join('')}</section>` : '';
    return `${plans.map(([grade, plan]) => planNotices(plan, grade)).join('')}${cancellations}
      ${calendarRows(events.filter(isCalendarEvent), true)}${chart}${eventsByTime ? `<div class="time-board" aria-label="時刻順の予定">${eventsByTime}</div>` : ''}
      ${untimed ? `<section class="time-other"><h2>時刻指定なし・期間の予定</h2><div class="day-stack">${untimed}</div></section>` : ''}`;
  }

  function timeChart(plans, timed, date) {
    const spans = timed.flatMap(entry => entry.spans);
    const early = Math.min(9 * 60, ...spans.map(([start]) => Math.floor(minutes(start) / 60) * 60));
    const late = Math.max(18 * 60, ...spans.map(([, end]) => Math.ceil(minutes(end) / 60) * 60));
    const pct = mins => 100 * (mins - early) / (late - early);
    const hours = (late - early) / 60;
    const ticks = Array.from({ length: hours + 1 }, (_, index) => early + index * 60);
    const columns = plans.filter(([, plan]) => !isWeekend(date) || plan.events.length).map(([grade, plan]) => {
      const entries = timed.filter(({ event }) => event.grade === grade);
      const bars = entries.flatMap(({ event, spans }) => spans.map(([start, end]) =>
        ({ event, start: minutes(start), end: minutes(end) }))).sort((a, b) => a.start - b.start || a.end - b.end);
      const groups = [];
      for (const bar of bars) {
        let group = groups.at(-1);
        if (!group || bar.start >= group.end) {
          group = { end: 0, lanes: [], bars: [] };
          groups.push(group);
        }
        let lane = group.lanes.findIndex(previous => previous <= bar.start);
        if (lane === -1) lane = group.lanes.length;
        const through = Math.max(bar.end, bar.start + 8);
        group.lanes[lane] = through;
        group.end = Math.max(group.end, through);
        group.bars.push({ ...bar, lane });
      }
      const blocks = groups.map(group => group.bars.map(({ event, start, end, lane }) => {
        const makeup = lessonStatus(event) === 'makeup';
        const label = `${grade}年 ${makeup ? lessonLabel(event) + ' ' : ''}${event.title} ${eventTime(data, event)}`;
        const laneWidth = 100 / group.lanes.length;
        return `<button class="time-block g${grade}${makeup ? ' event-makeup' : ''}" type="button" data-event="${safe(event.id)}" title="${safe(label)}" aria-label="${safe(label)}"
          data-start="${start}" data-end="${end}"
          style="--top:${pct(start)}%;--length:${pct(end) - pct(start)}%;--left:${lane * laneWidth}%;--width:${laneWidth}%">
          <span>${makeup ? `<b>${safe(lessonLabel(event))} </b>` : ''}${safe(event.title)}</span></button>`;
      }).join('')).join('');
      const allDay = plan.activities.filter(event => event.allDay);
      const fullDay = plan.closed ? `<div class="chart-all-day closed"><strong>${safe(plan.closure.title)}</strong></div>` :
        !blocks && allDay.length ? allDay.map(event => `<button class="chart-all-day g${grade}" type="button" data-event="${safe(event.id)}">
          <small>終日</small><strong>${safe(event.title)}</strong></button>`).join('') : '';
      const undated = !blocks && !fullDay && plan.activities.length
        ? `<a class="chart-undated" href="#untimed-grade-${grade}">${plan.activities.some(event => event.kind === 'rotation') ? '臨床実習' : '時刻指定なし'}</a>` : '';
      return { grade, blocks, undated, fullDay };
    });
    return `<section class="cinema-chart" aria-label="学年別の時刻表。縦に時刻、横に学年" style="--chart-columns:${columns.length};--hours:${hours}">
      <div class="chart-head"><span>時刻</span>${columns.map(({ grade }) => gradeBadge(grade)).join('')}</div>
      <div class="chart-body">
        <div class="chart-times">${ticks.map(tick => `<time style="--top:${pct(tick)}%">${tick / 60}:00</time>`).join('')}</div>
        ${ticks.map(tick => `<span class="chart-guide" aria-hidden="true" style="--top:${pct(tick)}%"></span>`).join('')}
        <div class="chart-now" data-from="${early}" data-to="${late}" aria-hidden="true" hidden><span></span></div>
        ${columns.map(({ grade, blocks, undated, fullDay }) => `<div class="chart-track" aria-label="${grade}年">${blocks}${fullDay}${undated}</div>`).join('')}
      </div>
    </section>`;
  }

  function renderToday() {
    schedule.innerHTML = (state.dayMode === 'timeline' ? cinemaTimeline(state.date) : dayCards(state.date)) +
      (isDayShown(data, state.date) ? clockGuide() : '');
    updateClock(tokyoClock());
  }

  function updatePinnedPlan(plan, minute) {
    if (plan.dataset.minute === String(minute)) return;
    plan.dataset.minute = String(minute);
    const today = dayPlan(data, state.pin, state.date);
    const events = today.activities;
    const entries = events.flatMap(event => {
      const title = event.makeup ? `${lessonLabel(event)} ${event.title}（履修者のみ）` : event.title;
      return eventSpans(data, event).map(([start, end]) => ({ start, from: minutes(start), to: minutes(end), title }));
    });
    const active = entries.filter(({ from, to }) => from <= minute && minute < to);
    const next = entries.filter(({ from }) => from > minute).sort((a, b) => a.from - b.from);
    const titles = list => [...new Set(list.map(item => item.title))].join(' ／ ');
    const allDay = events.filter(event => event.allDay).map(event => ({ title: `${event.title}（終日）` }));
    plan.querySelector('[data-plan-current]').textContent = today.closed ? today.closure.title :
      titles([...allDay, ...active]) || '該当する掲載予定なし';
    plan.querySelector('[data-plan-next]').textContent = next.length
      ? `${next[0].start} ${titles(next.filter(({ from }) => from === next[0].from))}` : '本日の掲載予定なし';
  }

  function updateClock(now) {
    if (state.view !== 'today') return;
    const readout = rangeBar.querySelector('[data-clock]');
    readout.textContent = now.time;
    readout.dateTime = `${now.date}T${now.time}+09:00`;

    const isToday = state.date === now.date;
    const plan = controls.querySelector('[data-plan]');
    if (plan) {
      plan.hidden = !isToday;
      if (isToday) updatePinnedPlan(plan, now.minute);
    }
    const marker = schedule.querySelector('.chart-now');
    if (!marker) return;
    const from = Number(marker.dataset.from);
    const to = Number(marker.dataset.to);
    const position = now.minute + now.second / 60;
    marker.hidden = !isToday || position < from || position > to;
    if (!marker.hidden) {
      marker.style.setProperty('--top', `${100 * (position - from) / (to - from)}%`);
      marker.firstElementChild.textContent = now.time.slice(0, 5);
    }
    for (const block of schedule.querySelectorAll('.time-block')) {
      if (isToday && Number(block.dataset.start) <= now.minute && now.minute < Number(block.dataset.end)) {
        block.setAttribute('aria-current', 'time');
      } else block.removeAttribute('aria-current');
    }
  }

  function tickClock() {
    const now = tokyoClock();
    const changedYear = academicYear(clockDate) !== academicYear(now.date);
    const arrivedAtNewDay = state.view === 'today' && state.date === clockDate && now.date !== clockDate;
    clockDate = now.date;
    if (!preferredYear && changedYear) {
      chooseYear(academicYear(now.date));
      render();
    } else if (arrivedAtNewDay && inRange(now.date)) {
      state.date = now.date;
      render();
    } else updateClock(now);
  }

  function daySummary(plan) {
    const statuses = [
      plan.closure && badge(closureLabel(plan.closure), 'closed'),
      hasMakeup(plan) && badge('補講日', 'makeup'),
      plan.cancelledLessons.length > 0 && badge('休講あり', 'cancelled'),
    ].filter(Boolean).join(' ');
    if (statuses) return `${statuses}${plan.closure ? ` ${safe(plan.closure.title)}` : ''}`;
    if (plan.status === 'lecture-ended') return '講義終了後・予定掲載なし';
    if (plan.status === 'unknown') return badge('資料未確認', 'unknown');
    const special = plan.events.find(event => event.annual && !isCalendarEvent(event));
    if (special) return safe(special.title) + (plan.events.length > 1 ? ` <span>ほか${plan.events.length - 1}件</span>` : '');
    if (plan.status === 'rotation') return '臨床実習 / ' + plan.events.length + '班';
    if (!plan.events.length) return plan.status === 'partial' ? badge('資料未確認', 'unknown') : badge('空き', 'free');
    return safe(plan.events[0].title) + (plan.events.length > 1 ? ` <span>ほか${plan.events.length - 1}件</span>` : '');
  }

  function renderWeek() {
    const single = state.weekGrade;
    const dates = weekOf(state.date).filter(date => inRange(date) && isDayShown(data, date, single));
    if (!dates.length) {
      schedule.innerHTML = '<p class="message empty">この週の年度内の日付に掲載された予定はありません。</p>';
      return;
    }
    schedule.innerHTML = `${single ? gradeContext(single, state.date) : ''}<div class="week-list ${single ? 'single' : ''}">${dates.map(date => {
      const satSun = ['土', '日'].includes(weekday(date));
      const sections = single
        ? planBody(dayPlan(data, single, date), date, true)
        : order().map(grade => {
          const plan = dayPlan(data, grade, date);
          if (satSun && !plan.events.length) return '';
          return `<details class="week-grade"><summary>${gradeBadge(grade)}<span>${daySummary(plan)}</span></summary>${gradeContext(grade, date)}${planBody(plan, date, true)}</details>`;
        }).join('');
      return `<section class="week-day ${satSun ? 'weekend' : ''}">
        <h2><button type="button" data-day="${date}" aria-label="${weekdayLabel(date)}の日別表示"><span>${dateLabel(date)}</span> ${weekday(date)}</button></h2>
        <div>${sections}</div></section>`;
    }).join('')}</div>${clockGuide()}`;
  }

  function renderSearch() {
    const matches = state.query.trim() ? searchEvents(data, state.query, state.searchGrade) :
      data.events.filter(event => showableEvent(event) && (!state.searchGrade || event.grade === state.searchGrade));
    const results = state.roomFilter ? matches.filter(event =>
      eventPlaces(data, event).places.some(place => place.id === state.roomFilter)) : matches;
    if (!state.query.trim() && !state.roomFilter) {
      schedule.innerHTML = `<div class="message empty"><p>科目名・教室名・建物名・教員名を入力してください。</p>
        <div class="examples">${['M203', 'IPE', '臨床遺伝学'].map(term => `<button type="button" class="pill" data-query="${term}">${term}</button>`).join('')}</div></div>`;
      return;
    }
    schedule.innerHTML = `<p class="search-count" role="status">${results.length}件</p>` + (results.length
      ? `<div class="results">${results.map(event => eventRow(event, { showGrade: true, showDate: true })).join('')}</div>`
      : '<p class="message empty">該当する予定はありません。</p>');
  }

  const placeKey = value => value.normalize('NFKC').toLowerCase().replace(/m-?(\d+)-?([ab])?/g, 'm$1$2');

  function venuesByBuilding(terms = []) {
    const byBuilding = new Map();
    for (const [id, place] of Object.entries(data.locations)) {
      const searchable = placeKey([id, place.room, place.building, place.floor, place.aliases, place.site].join(' '));
      if (!terms.every(term => searchable.includes(term))) continue;
      if (!byBuilding.has(place.building)) byBuilding.set(place.building, []);
      byBuilding.get(place.building).push({ id, ...place });
    }
    return byBuilding;
  }

  function venueList(byBuilding) {
    return byBuilding.size ? `<div class="venue-list">${[...byBuilding].map(([building, places]) => `
      <section class="grade-card"><h2>${safe(building)}</h2>
        ${places.map(place => `<button type="button" data-place="${safe(place.id)}" class="venue-row">
          <strong>${safe(place.room)}</strong><span>${safe(place.floor ?? place.site ?? '学外')}</span><i class="chevron" aria-hidden="true"></i>
        </button>`).join('')}
      </section>`).join('')}</div>` : '';
  }

  function campusChoices(places) {
    return `<div class="campus-places">${places.map(({ id, mark, name }) => `
      <button type="button" class="campus-place" data-campus-place="${id}" aria-pressed="${id === campus.selected.id}">
        <span aria-hidden="true">${mark}</span><strong>${safe(name)}</strong>
      </button>`).join('')}</div>`;
  }

  function renderPlaceResults(selectMatch = false) {
    const terms = placeKey(state.placeQuery).trim().split(/\s+/).filter(Boolean);
    const results = schedule.querySelector('#place-results');
    const directory = schedule.querySelector('.place-directory');
    results.hidden = !terms.length;
    directory.hidden = !!terms.length;
    if (!terms.length) {
      results.replaceChildren();
      return;
    }
    const rooms = venuesByBuilding(terms);
    const pins = campusPlaces.filter(place => {
      const searchable = placeKey([place.name, place.building, place.aliases].join(' '));
      return rooms.has(place.building) || terms.every(term => searchable.includes(term));
    });
    results.innerHTML = `<h2>検索結果</h2>${pins.length ? campusChoices(pins) : ''}${venueList(rooms)}
      ${!rooms.size && !pins.length ? '<p class="message empty">該当する場所はありません。</p>' : ''}`;
    if (selectMatch && pins.length === 1 && campus.selected !== pins[0]) selectCampusPlace(pins[0]);
  }

  function inCampusArea({ point: [x, y] }) {
    const [left, top, width, height] = campusAreas[campus.area];
    return x >= left && x <= left + width && y >= top && y <= top + height;
  }

  function renderPlaces() {
    if (!inCampusArea(campus.selected)) campus.selected = campusPlaces[0];
    const [left, top, width, height] = campusAreas[campus.area];
    const map = base.maps.campus;
    const frameStyle = `--map-ratio:${map.width * width} / ${map.height * height};
      --image-width:${10000 / width}%;--image-left:${-100 * left / width}%;--image-top:${-100 * top / height}%`;
    const pins = campusPlaces.filter(inCampusArea).map(({ id, mark, point: [x, y], name }) => `
      <button type="button" class="campus-pin" data-campus-place="${id}" aria-label="${safe(name)}"
        style="--x:${100 * (x - left) / width}%;--y:${100 * (y - top) / height}%">${mark}</button>`).join('');
    schedule.innerHTML = `<section id="place-results" class="place-results" aria-label="場所の検索結果" tabindex="-1" hidden></section>
    <div class="campus-layout">
      <section class="campus-board" aria-label="相模原キャンパスの地図">
        <div class="campus-tools">
          <div class="segmented" role="group" aria-label="地図の表示範囲">
            <button type="button" data-campus-area="medicine" aria-pressed="${campus.area === 'medicine'}">医学部周辺</button>
            <button type="button" data-campus-area="full" aria-pressed="${campus.area === 'full'}">全体図</button>
          </div>
          <button type="button" class="pill" data-campus-zoom aria-pressed="${campus.enlarged}">${campus.enlarged ? '元のサイズ' : '拡大'}</button>
        </div>
        <figure class="map-figure campus-map ${campus.enlarged ? 'enlarged' : ''}">
          <div class="map-viewport"><div class="map-frame" style="${frameStyle}">
            <img src="${safe(mapUrls.campus)}" alt="北里大学 相模原キャンパスの公式案内図"
              width="${map.width}" height="${map.height}">${pins}
          </div></div>
          <figcaption><strong class="campus-origin-key">M 新M号館</strong>
            ${sourceLink('campus', map.page, '公式構内図（2026年4月）', base.sources)}</figcaption>
        </figure>
      </section>
      <section class="campus-side" aria-label="建物・施設を選択">
        <div class="campus-detail grade-card" data-campus-detail aria-live="polite"></div>
        ${campusChoices(campusPlaces)}
      </section>
    </div>
    <details class="place-directory"><summary>教室・施設一覧</summary>${venueList(venuesByBuilding())}</details>`;
    renderPlaceResults();
    selectCampusPlace(campus.selected);
  }

  function selectCampusPlace(place) {
    campus.selected = place;
    if (!inCampusArea(place)) {
      campus.area = 'full';
      return renderPlaces();
    }
    for (const button of schedule.querySelectorAll('[data-campus-place]')) {
      button.setAttribute('aria-pressed', String(button.dataset.campusPlace === place.id));
    }
    schedule.querySelector('[data-campus-detail]').innerHTML = `
      <h2>${safe(place.name)}</h2><p>${safe(place.note)}</p>
      <div class="campus-detail-actions">
        ${place.id === 'new-m' && data.maps['new-m-6']
          ? '<button type="button" class="pill" data-floor="1">1〜6階の平面図・教室一覧</button>'
          : place.building ? '<button type="button" class="pill" data-campus-rooms>教室・平面図</button>' : ''}
        ${place.hospitalMap ? '<button type="button" class="pill" data-campus-hospital>病院・IPEの詳細図</button>' : ''}
        ${place.cafeteria ? '<button type="button" class="pill" data-view="cafeteria">学食メニュー</button>' : ''}
      </div>`;
    if (campus.enlarged) centerCampusMap();
  }

  function centerCampusMap() {
    const viewport = schedule.querySelector('.campus-map .map-viewport');
    const pin = viewport.querySelector('.campus-pin[aria-pressed="true"]');
    viewport.scrollTo(pin.offsetLeft - viewport.clientWidth / 2, pin.offsetTop - viewport.clientHeight / 2);
  }

  function renderMonth() {
    const month = state.date.slice(0, 7);
    const dates = monthDates(state.date);
    const gradeFilter = state.monthGrade;
    const visibleGrades = gradeFilter ? [gradeFilter] : grades;
    const columns = ['月', '火', '水', '木', '金', ...['土', '日'].filter(day =>
      dates.some(date => inRange(date) && weekday(date) === day && isDayShown(data, date, gradeFilter)))];
    const today = tokyoToday();
    const cells = dates.filter(date => columns.includes(weekday(date))).map(date => {
      if (!inRange(date) || !isDayShown(data, date, gradeFilter)) return '<span class="month-spacer" aria-hidden="true"></span>';
      const plans = visibleGrades.map(grade => ({ grade, ...dayPlan(data, grade, date) }));
      const count = plans.filter(plan => plan.events.length).length;
      const covered = plans.some(plan => ['slots', 'rotation', 'overview', 'partial'].includes(plan.status));
      const status = !covered ? '資料未確認' : count ? count + '学年に予定あり' : '掲載あり';
      const short = !covered ? '—' : count ? (gradeFilter ? '予定あり' : count + '学年') : '資料';
      const labels = [
        ['休校', 'closed', plan => plan.closure && closureLabel(plan.closure) === '休校'],
        ['休業', 'closed', plan => plan.closure && closureLabel(plan.closure) === '休業'],
        ['補講', 'makeup', hasMakeup],
        ['休講', 'cancelled', plan => plan.cancelledLessons.length],
      ].flatMap(([label, type, matches]) => {
        const affected = plans.filter(matches).map(plan => plan.grade);
        if (!affected.length) return [];
        const scope = affected.length === grades.length ? '全学年' : affected.join('・') + '年';
        return [{ label, type, scope }];
      });
      const summary = labels.map(({ label, scope }) => `${scope} ${label}`).join('、');
      return `<button type="button" class="month-date ${date.startsWith(month) ? '' : 'adjacent'}"
        aria-label="${weekdayLabel(date)} ${summary || status}" data-month-day="${date}" aria-pressed="${date === state.date}"
        ${date === today ? 'aria-current="date"' : ''}><strong>${Number(date.slice(-2))}</strong>
        ${labels.length ? labels.map(({ label, type, scope }) =>
          `<span class="badge month-mark ${type}"><b>${label}</b><span>${scope}</span></span>`).join('') : `<small>${short}</small>`}</button>`;
    }).join('');
    schedule.innerHTML = `<div class="month-calendar" style="--calendar-columns:${columns.length}" aria-label="月間カレンダー">
      ${columns.map(day => `<span class="month-weekday">${day}</span>`).join('')}${cells}
      </div><p class="month-key">休講・補講は科目単位です。日付を押すと、同じ日の授業や実習も見られます。— は資料未確認です。</p>
      <div class="selection-heading"><h2>${weekdayLabel(state.date)}${gradeFilter ? ' ' + gradeFilter + '年' : ''}の予定</h2>
      <button type="button" class="pill" data-action="day-view">日別で開く</button></div>
      ${published() ? dayCards(state.date, gradeFilter) : unpublishedNotice()}`;
  }

  function renderFaculty() {
    const teacher = state.facultyTeacher;
    if (!teacher) {
      const query = state.facultyQuery.trim();
      const matches = teacherNames.filter(name => !query || nameMatches(name, query) || nameMatches(teacherReading(name), query));
      const rows = ['あいうえお', 'かきくけこがぎぐげご', 'さしすせそざじずぜぞ', 'たちつてとだぢづでど', 'なにぬねの',
        'はひふへほばびぶべぼぱぴぷぺぽ', 'まみむめも', 'やゆよ', 'らりるれろ', 'わゐゑをん'];
      const byRow = new Map([...rows.map(row => [row[0] + '行', []]), ['読み未確認', []]]);
      for (const name of matches) {
        const initial = kanaKey(teacherReading(name))[0];
        const row = initial && rows.find(row => row.includes(initial));
        byRow.get(row ? row[0] + '行' : '読み未確認').push(name);
      }
      schedule.innerHTML = matches.length ? `<div class="teacher-directory" aria-label="教員の候補">
        ${[...byRow].filter(([, names]) => names.length).map(([row, names]) => `<section>
          <h2>${row}</h2><div class="teacher-picks">${names.map(name => `<button type="button" class="pill" data-teacher="${safe(name)}">${safe(name)}</button>`).join('')}</div>
        </section>`).join('')}</div>` : '<p class="message empty">該当する教員は見つかりませんでした。</p>';
      return;
    }
    const teacherEvents = data.events.filter(event => event.instructors?.includes(teacher) && showableEvent(event));
    const weekDates = weekOf(state.date);
    const dates = weekDates.filter(date => inRange(date) && (!isWeekend(date) || teacherEvents.some(event => event.date === date)));
    const weekEvents = teacherEvents.filter(event => dates.includes(event.date));
    const next = teacherEvents.find(event => event.date > weekDates[6]) ?? teacherEvents.findLast(event => event.date < weekDates[0]);
    const rows = dates.map(date => {
      const matches = weekEvents.filter(event => event.date === date);
      return `<section class="faculty-day grade-card"><h3>${weekdayLabel(date)}</h3>
        ${matches.length ? matches.map(event => eventRow(event, { showGrade: true })).join('') :
          '<p class="faculty-empty">公開時間割に記載なし</p>'}
      </section>`;
    }).join('');
    const attendance = data.attendance.filter(record => record.teacher === teacher);
    const office = data.officeHours.filter(record => record.teacher === teacher);
    const references = attendance.length || office.length ? `<details class="clock-guide"><summary>出校表・相談時間</summary>
      ${attendance.map(record => `<p>${safe(record.unit)}の後期出校表（曜日・時限）</p>
        <ul>${Object.entries(record.slots).map(([day, slots]) => `<li><strong>${safe(day)}曜</strong><span>${safe(slots.map(slot => slot === '昼' ? slot : slot + '限').join('・'))}</span></li>`).join('')}</ul>
        <p class="clock-sources">${sourceLink('generalParttime')}</p>`).join('')}
      ${office.map(record => `<p>${safe(record.course)} · ${safe(record.weekday)}曜 ${safe(record.time)}
        · ${safe(data.locations[record.location]?.room)} ${sourceLink(record.source)}</p>`).join('')}
    </details>` : '';
    schedule.innerHTML = `<div class="selection-heading faculty-name"><h2 tabindex="-1">${safe(teacher)} <small>先生</small></h2>
      ${!weekEvents.length && next ? `<button type="button" class="pill" data-teacher-week="${next.date}">授業のある週へ</button>` : ''}</div>
      ${dates.length ? `<div class="faculty-week" style="--faculty-days:${dates.length}">${rows}</div>` : '<p class="message empty">この週の年度内の日付に掲載された授業はありません。</p>'}${references}`;
  }

  function setPinnedGrade(grade) {
    state.pin = grade;
    try { localStorage.setItem('kitasato-grade', grade); } catch { /* Applies to the current tab. */ }
  }

  function showMobileSettings() {
    showDialog('設定', `<h2 id="detail-title">インストール・オフライン</h2>${mobileMarkup}`);
    mobileControls(dialog);
  }

  function cafeteriaLink({ url, label }) {
    return `<a href="${safe(url)}" rel="noopener noreferrer" target="_blank">${safe(label)}</a>`;
  }

  function cafeteriaHours(date, day, hours) {
    if (!hours || date < hours.from || date > hours.through) return '';
    if (day?.closed || hours.closed.includes(date) || weekday(date) === '日') return '休業';
    if (day?.hours) return day.hours;
    if (hours.short.includes(date)) return hours.shortHours;
    if (!isWeekend(date)) return hours.weekday;
    return '';
  }

  function renderCafeteria() {
    const { places, weeks, l1Hours, l1HoursPeriods = [] } = data.cafeteria ?? {};
    const date = state.date;
    const period = l1HoursPeriods.find(entry => entry.from <= date && date <= entry.through) ?? l1Hours;
    const edition = weeks?.find(week => week.days[date]);
    const day = edition?.days[date];
    const hours = cafeteriaHours(date, day, period);
    const canShowMenu = day?.items?.length > 0;
    const source = edition && cafeteriaLink({ url: edition.image, label: '食堂が公開した週間献立表' });
    const hoursSource = hours && cafeteriaLink({ url: period.source, label: Number(period.from.slice(5, 7)) + '月の営業案内' });
    schedule.innerHTML = Object.entries(places ?? {}).map(([id, place]) => {
      const isL1 = id === 'l1';
      return `<section class="grade-card food-card">
        <header class="grade-header"><div><h2>${safe(place.name)}</h2><p>${safe(place.floor)}</p></div>
          <button type="button" class="pill" data-cafe-place="${safe(id)}">地図・行き方</button></header>
        ${isL1 && hours ? `<p class="food-open ${hours === '休業' ? 'food-closed' : ''}">${safe(hours)}</p>` : ''}
        ${isL1 && canShowMenu ? `<ul class="food-menu">${day.items.map(item => `<li>
          <div><small>${safe(item.category)}${item.note ? ' · ' + safe(item.note) : ''}</small>
            <span>${safe(item.name)}</span></div>
          <div class="food-price"><b>${safe(item.price)}円</b><small>券売機 ${safe(item.ticket)}</small></div>
        </li>`).join('')}</ul>` : `<div class="food-note">
          <p>${isL1 ? (hours === '休業' ? '食堂の営業案内に休業と記載されています。' : 'この日の献立は未確認です。') : '日別の献立は未確認です。'}</p>
          <p class="food-examples">${safe(place.examples.join('・'))}など</p></div>`}
        <footer class="food-sources">${isL1 ? [source, hoursSource, cafeteriaLink(place.link)].filter(Boolean).join('') : ''}
          ${cafeteriaLink(place.reference)}</footer>
      </section>`;
    }).join('');
  }

  function navigationDate(direction) {
    if (state.view === 'month') {
      const date = shiftMonth(state.date, direction);
      return inRange(date) ? date : null;
    }
    if (['week', 'faculty'].includes(state.view)) {
      const date = shift(state.date, direction * 7);
      const [start, , , , , , end] = weekOf(date);
      if (end < data.range.start || start > data.range.end) return null;
      return inRange(date) ? date : direction < 0 ? data.range.start : data.range.end;
    }
    const date = state.view === 'cafeteria' ? shift(state.date, direction) : nextShownDay(data, state.date, direction);
    return inRange(date) ? date : null;
  }

  function dateNavigation(target, label, reset) {
    return `<div class="date-nav">
      <button type="button" data-action="prev" aria-label="前の${target}" ${navigationDate(-1) ? '' : 'disabled'}>‹</button>
      <label class="date-title date-input">${label}<i class="icon icon-day" aria-hidden="true"></i>
        <input type="date" aria-label="日付を選択" value="${state.date}" min="${data.range.start}" max="${data.range.end}"></label>
      <button type="button" data-action="next" aria-label="次の${target}" ${navigationDate(1) ? '' : 'disabled'}>›</button>
      <button type="button" class="reset-date" data-action="current">${inCurrentYear() ? reset : '年度初め'}</button>
    </div>`;
  }

  function renderControls() {
    if (state.view === 'annual') {
      controls.innerHTML = `<header class="view-title"><div><h1>年間行事予定</h1><p>${data.year}年度</p></div></header>
        <div class="annual-grades segmented" role="group" aria-label="年間行事予定の学年">${grades.map(grade =>
          `<button type="button" data-annual-grade="${grade}" aria-pressed="${state.annualGrade === grade}">${grade}年</button>`).join('')}</div>`;
      return;
    }
    if (state.view === 'cafeteria') {
      const currentWeek = weekOf(state.date).filter(inRange);
      const weeks = (data.cafeteria?.weeks ?? []).filter(week => inRange(week.start));
      controls.innerHTML = `<header class="view-title"><h1>学食メニュー</h1><p>相模原キャンパス</p></header>
        ${dateNavigation('日', yearLabel(state.date) + '（' + weekday(state.date) + '）', '今日')}
        <div class="days food-days" style="--day-count:${currentWeek.length}" aria-label="同じ週の日を選ぶ">${currentWeek.map(date =>
          `<button type="button" data-cafe-day="${date}" aria-label="${weekdayLabel(date)}" aria-pressed="${date === state.date}"><small>${weekday(date)}</small><strong>${Number(date.slice(-2))}</strong></button>`).join('')}</div>
        ${weeks.length ? `<label class="select-label food-archive">収録メニュー <select id="food-week">
          <option value="">週を選ぶ</option>
          ${weeks.slice().reverse().map(week => `<option value="${safe(week.start)}" ${week.start === currentWeek[0] ? 'selected' : ''}>${safe(yearLabel(week.start))}〜${safe(dateLabel(week.end))}</option>`).join('')}
        </select></label>` : ''}`;
      return;
    }
    if (state.view === 'places') {
      controls.innerHTML = `<header class="view-title"><div><h1>地図・場所</h1><p>相模原キャンパス</p></div></header>
        <div class="search-controls"><label class="search-field"><i class="icon icon-search" aria-hidden="true"></i>
          <input id="place-query" type="search" autocomplete="off" aria-label="教室・建物・施設を探す"
            placeholder="教室・建物・施設を探す（例 M101）" value="${safe(state.placeQuery)}">
        </label></div>`;
      return;
    }
    if (state.view === 'search') {
      controls.innerHTML = `<header class="view-title"><h1>予定を検索</h1>
        ${data.electives ? '<button type="button" class="pill" data-elective-catalog>1年の選択科目</button>' : ''}</header>${published() ?
        `<div class="search-controls"><label class="search-field"><i class="icon icon-search" aria-hidden="true"></i>
          <input id="query" type="search" autocomplete="off" aria-label="科目名・教室名・建物名・教員名" placeholder="科目名・教室名・建物名・教員名" value="${safe(state.query)}"></label>
          <label class="select-label">学年 <select id="search-grade">${options(state.searchGrade, '全学年')}</select></label>
        </div>${state.roomFilter ? `<div class="search-room"><b>${safe(data.locations[state.roomFilter].room)}の予定</b><button type="button" class="text-button" data-clear-room>場所指定を解除</button></div>` : ''}` : ''}`;
      return;
    }
    const isWeek = state.view === 'week';
    const isMonth = state.view === 'month';
    const isFaculty = state.view === 'faculty';
    const weekMode = isWeek || isFaculty;
    const week = weekOf(state.date).filter(date => inRange(date) && (!isWeek || isDayShown(data, date, state.weekGrade)));
    const teachingDates = isFaculty && state.facultyTeacher ? new Set(data.events
      .filter(event => event.instructors?.includes(state.facultyTeacher) && showableEvent(event)).map(event => event.date)) : new Set();
    const end = isFaculty ? week.findLast(date => !isWeekend(date) || teachingDates.has(date)) : week.at(-1);
    const first = week[0] ?? state.date;
    const days = week.filter(date => isDayShown(data, date));
    const label = isMonth ? state.date.slice(0, 4) + '年' + Number(state.date.slice(5, 7)) + '月' :
      weekMode ? first.slice(0, 4) + '年 ' + rangeLabel(first, end ?? first) : yearLabel(state.date) + '（' + weekday(state.date) + '）';
    const title = isFaculty ? '教員の時間割' : isMonth ? '月間時間割' : isWeek ? '週間時間割' : '日別時間割';
    const target = isMonth ? '月' : weekMode ? '週' : '日';
    const personField = isFaculty && published() ? `<label class="search-field teacher-field"><i class="icon icon-search" aria-hidden="true"></i>
      <input id="faculty-query" type="search" autocomplete="off" aria-label="教員名" placeholder="教員名・読みで検索" value="${safe(state.facultyQuery)}"></label>` : '';
    controls.innerHTML = `<div class="${isFaculty ? 'view-title' : 'visually-hidden'}"><h1>${title}</h1></div>
    ${personField}
    ${dateNavigation(target, label, isMonth ? '今月' : weekMode ? '今週' : '今日')}
    ${isMonth && published() ? `<div class="filters"><label class="select-label">表示学年
      <select id="month-grade">${options(state.monthGrade, '全学年')}</select></label></div>` : ''}
    ${isMonth || isFaculty || !published() ? '' : `<div class="filters">
      ${isWeek ? `<label class="select-label">表示学年 <select id="week-grade">${options(state.weekGrade, '全学年')}</select></label>` :
        `<div class="segmented" role="group" aria-label="表示形式">
          <button type="button" data-day-mode="list" aria-pressed="${state.dayMode === 'list'}">一覧</button>
          <button type="button" data-day-mode="timeline" aria-pressed="${state.dayMode === 'timeline'}">時刻表</button>
        </div><label class="select-label">先頭に固定 <select id="pin-grade">${options(state.pin, '指定なし')}</select></label>`}
    </div>`}
    ${!weekMode && !isMonth && days.length ? `<div class="days" style="--day-count:${days.length}" aria-label="同じ週の日を選ぶ">${days.map(date =>
      `<button type="button" data-day="${date}" aria-label="${weekdayLabel(date)}" aria-pressed="${date === state.date}"><small>${weekday(date)}</small><strong>${Number(date.slice(-2))}</strong></button>`,
    ).join('')}</div>` : ''}
    ${state.view === 'today' && state.pin && published() ? `<div class="current-plan" data-plan hidden>
      <p><strong>${state.pin}年 · 現在</strong><span data-plan-current></span></p>
      <p><strong>次の予定</strong><span data-plan-next></span></p>
    </div>` : ''}`;

  }

  function unpublishedNotice() {
    return `<div class="message empty"><p>${data.year}年度の時間表は未収録です。</p><p>${sourceLink('officialTimetable')}</p></div>`;
  }

  function render() {
    main.dataset.view = state.view;
    const timetable = Object.hasOwn(ranges, state.view);
    if (timetable) lastRange = state.view;
    tabs.querySelectorAll('button').forEach(button => {
      if (button.dataset.view === (timetable ? 'timetable' : state.view)) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    rangeBar.hidden = !timetable;
    rangeBar.querySelector('.current-clock').hidden = state.view !== 'today';
    rangeBar.querySelector('.month-link').hidden = state.view === 'today';
    rangeBar.querySelectorAll('[data-view]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.view === state.view)));
    links.querySelector('[data-elective-catalog]').hidden = !data.electives;
    renderControls();
    if (!published() && !['places', 'cafeteria'].includes(state.view)) {
      schedule.innerHTML = unpublishedNotice();
      updateClock(tokyoClock());
      return;
    }
    if (state.view === 'today') renderToday();
    if (state.view === 'week') renderWeek();
    if (state.view === 'search') renderSearch();
    if (state.view === 'month') renderMonth();
    if (state.view === 'annual') renderAnnual();
    if (state.view === 'faculty') renderFaculty();
    if (state.view === 'places') renderPlaces();
    if (state.view === 'cafeteria') renderCafeteria();
  }

  document.addEventListener('click', click => {
    const button = click.target.closest('button');
    if (!button) return;
    if (button.dataset.updateFilter) {
      showUpdates(button.dataset.updateFilter);
      dialog.querySelector('[data-update-filter][aria-pressed="true"]').focus({ preventScroll: true });
      return;
    }
    if (button.dataset.updateDay) {
      const grade = Number(button.dataset.grade);
      dialog.close();
      Object.assign(state, { date: button.dataset.updateDay, view: 'today', dayMode: 'list' });
      render();
      const card = grades.includes(grade) && schedule.querySelector(`.grade-card[data-grade="${grade}"]`);
      (card || controls.querySelector('[data-action="current"]')).focus({ preventScroll: true });
      if (card) card.scrollIntoView({ block: 'start' });
      else window.scrollTo(0, 0);
      return;
    }
    if (button.dataset.floor) return showFloor(Number(button.dataset.floor));
    if (button.dataset.floorGroup) {
      const group = dialog.querySelector(`[data-group="${button.dataset.floorGroup}"]`);
      group.open = true;
      group.querySelector('summary').focus({ preventScroll: true });
      group.scrollIntoView({ block: 'center' });
      return;
    }
    if (button.dataset.campusArea) {
      campus.area = button.dataset.campusArea;
      campus.enlarged = false;
      renderPlaces();
      schedule.querySelector('[data-campus-area][aria-pressed="true"]').focus({ preventScroll: true });
      return;
    }
    if (button.hasAttribute('data-campus-zoom')) {
      campus.enlarged = !campus.enlarged;
      button.setAttribute('aria-pressed', String(campus.enlarged));
      button.textContent = campus.enlarged ? '元のサイズ' : '拡大';
      schedule.querySelector('.campus-map').classList.toggle('enlarged', campus.enlarged);
      if (campus.enlarged) centerCampusMap();
      return;
    }
    if (button.dataset.campusPlace) {
      const fromResults = button.closest('#place-results');
      selectCampusPlace(campusPlaces.find(place => place.id === button.dataset.campusPlace));
      if (fromResults) {
        schedule.querySelector('.campus-board').scrollIntoView({ block: 'start' });
        schedule.querySelector('.campus-pin[aria-pressed="true"]').focus({ preventScroll: true });
      }
      return;
    }
    if (button.hasAttribute('data-campus-rooms')) {
      state.placeQuery = campus.selected.building;
      controls.querySelector('#place-query').value = state.placeQuery;
      renderPlaceResults();
      const results = schedule.querySelector('#place-results');
      results.scrollIntoView({ block: 'start' });
      results.focus({ preventScroll: true });
      return;
    }
    if (button.hasAttribute('data-campus-hospital')) {
      return showDialog('大学病院・IPE棟', `<h2 id="detail-title">大学病院・IPEの詳細図</h2>
        ${mapFigure('hospital-overview', '北里大学病院・IPE棟の詳細図', 'hospital', 16, [], base)}`);
    }
    if (button.id === 'about') return showAbout();
    if (button.dataset.event) return showEvent(eventIndex.get(button.dataset.event));
    if (button.dataset.place) return showPlace(button.dataset.place);
    if (button.dataset.cafePlace) {
      const place = data.cafeteria.places[button.dataset.cafePlace];
      return showDialog('学食', `<h2 id="detail-title">${safe(place.name)}</h2>
        <p class="detail-when">${safe(place.floor)}</p>${placeRoutes([place], place.arrival)}`);
    }
    if (button.hasAttribute('data-year-months')) return showYearMonths();
    if (button.hasAttribute('data-mobile-settings')) return showMobileSettings();
    if (button.hasAttribute('data-elective-catalog')) return showElectiveCatalog();
    if (button.dataset.yearMonth) {
      dialog.close();
      state.view = 'month';
      state.date = button.dataset.yearMonth;
      render();
      schedule.querySelector('[aria-pressed="true"]')?.focus();
      return;
    }
    if (button.dataset.annualGrade) {
      state.annualGrade = Number(button.dataset.annualGrade);
      render();
      controls.querySelector('[data-annual-grade][aria-pressed="true"]').focus();
      return;
    }
    if (button.dataset.annualEvent) return showEvent(eventIndex.get(button.dataset.annualEvent), true);
    if (button.dataset.dayMode) {
      state.dayMode = button.dataset.dayMode;
      render();
      controls.querySelector(`[data-day-mode="${state.dayMode}"]`).focus();
      return;
    }
    if (button.dataset.teacher) {
      state.facultyQuery = button.dataset.teacher;
      state.facultyTeacher = button.dataset.teacher;
      render();
      schedule.querySelector('.faculty-name h2')?.focus();
      return;
    }
    if (button.dataset.teacherWeek) {
      state.date = button.dataset.teacherWeek;
      render();
      controls.querySelector('#faculty-query')?.focus();
      return;
    }
    if (button.hasAttribute('data-clear-room')) {
      state.roomFilter = '';
      render();
      controls.querySelector('#query')?.focus();
      return;
    }
    if (button.dataset.roomEvents) {
      dialog.close();
      state.view = 'search';
      state.query = '';
      state.searchGrade = 0;
      state.roomFilter = button.dataset.roomEvents;
      render();
      controls.querySelector('#query')?.focus();
      return;
    }
    if (button.hasAttribute('data-map-zoom')) {
      const enlarged = button.getAttribute('aria-pressed') === 'true';
      button.setAttribute('aria-pressed', String(!enlarged));
      button.textContent = enlarged ? '拡大' : '元のサイズ';
      const figure = button.closest('.map-figure');
      figure.classList.toggle('enlarged', !enlarged);
      const viewport = figure.querySelector('.map-viewport');
      const marker = figure.querySelector('[data-map-focus]');
      viewport.scrollTo(enlarged || !marker ? 0 : marker.offsetLeft - viewport.clientWidth / 2,
        enlarged || !marker ? 0 : marker.offsetTop - viewport.clientHeight / 2);
      return;
    }
    if (button.dataset.view) {
      state.view = button.dataset.view === 'timetable' ? lastRange : button.dataset.view;
    }
    else if (button.dataset.cafeDay) state.date = button.dataset.cafeDay;
    else if (button.dataset.monthDay) state.date = button.dataset.monthDay;
    else if (button.dataset.day) {
      state.date = button.dataset.day;
      state.view = 'today';
    } else if (button.dataset.query) {
      state.query = button.dataset.query;
      state.roomFilter = '';
    } else if (button.dataset.action) {
      const { action } = button.dataset;
      if (action === 'prev' || action === 'next') {
        state.date = navigationDate(action === 'prev' ? -1 : 1) ?? state.date;
      }
      if (action === 'day-view') state.view = 'today';
      if (action === 'current') state.date = todayInYear();
    } else return;
    render();
    if (button.dataset.view || button.dataset.action === 'day-view') window.scrollTo(0, 0);
    if (button.dataset.action && state.view !== 'search') {
      document.querySelector(`#controls [data-action="${button.dataset.action}"]`)?.focus();
    } else if (button.dataset.monthDay) {
      schedule.querySelector(`[data-month-day="${state.date}"]`)?.focus();
    } else if (button.dataset.query) {
      controls.querySelector('#query').focus();
    } else if (button.dataset.day) {
      controls.querySelector(`[data-day="${state.date}"]`)?.focus();
    } else if (button.dataset.cafeDay) {
      controls.querySelector(`[data-cafe-day="${state.date}"]`)?.focus();
    }
  });

  controls.addEventListener('change', ({ target }) => {
    if (target.type === 'date') {
      if (dateValid(target.value) && inRange(target.value)) state.date = target.value;
      else target.value = state.date;
    }
    else if (target.id === 'pin-grade') {
      setPinnedGrade(Number(target.value));
    } else if (target.id === 'week-grade') state.weekGrade = Number(target.value);
    else if (target.id === 'month-grade') state.monthGrade = Number(target.value);
    else if (target.id === 'search-grade') state.searchGrade = Number(target.value);
    else if (target.id === 'food-week' && dateValid(target.value) && inRange(target.value)) state.date = target.value;
    else return;
    render();
    if (target.id) controls.querySelector('#' + target.id)?.focus();
  });

  controls.addEventListener('input', ({ target }) => {
    if (target.id === 'query') {
      state.query = target.value;
      renderSearch();
    } else if (target.id === 'faculty-query') {
      state.facultyQuery = target.value;
      state.facultyTeacher = '';
      renderFaculty();
    } else if (target.id === 'place-query') {
      state.placeQuery = target.value;
      renderPlaceResults(true);
    }
  });

  render();
  syncUpdates();
  let clockTimer;
  function syncClockTimer() {
    clearInterval(clockTimer);
    if (document.hidden) return;
    tickClock();
    clockTimer = setInterval(tickClock, 1000);
  }
  document.addEventListener('visibilitychange', syncClockTimer);
  syncClockTimer();
}
