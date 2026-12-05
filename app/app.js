import {
  grades, tokyoToday, shift, weekOf, shiftMonth, monthDates, dateLabel, weekday, weekdayLabel, rangeLabel,
  dayPlan, eventPlaces, eventTime, searchEvents, nameMatches, facultyEvents, sourceURL,
} from './model.js';

export function mountTimetable(data, mapUrls) {
  start(data, mapUrls);
}

function safe(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function start(data, mapUrls) {
  const main = document.querySelector('main');
  const archive = document.querySelector('#archive');
  const controls = document.querySelector('#controls');
  const schedule = document.querySelector('#schedule');
  const dialog = document.querySelector('#detail');

  const hasCoverage = date => grades.some(grade => data.coverage[grade]?.days[date]);
  const inRange = date => data.range.start <= date && date <= data.range.end;
  let pinned = 0;
  try { pinned = Number(localStorage.getItem('kitasato-grade')); } catch { /* Browser storage is optional. */ }
  const state = { view: 'today', date: tokyoToday(), pin: grades.includes(pinned) ? pinned : 0, weekGrade: 0, searchGrade: 0, query: '', roomFilter: '', placeQuery: '', facultyQuery: '', facultyScope: 'all' };
  const eventIndex = new Map(data.events.map(event => [event.id, event]));
  document.querySelector('#edition-year').textContent = data.year + '年度';

  const order = () => state.pin ? [state.pin, ...grades.filter(grade => grade !== state.pin)] : grades;
  const options = (selected, unfiltered) => [0, ...grades].map(grade =>
    `<option value="${grade}" ${selected === grade ? 'selected' : ''}>${grade ? grade + '年' : unfiltered}</option>`,
  ).join('');
  const dateValid = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
  const badge = (label, type = '') => `<span class="badge ${type}">${safe(label)}</span>`;
  const gradeBadge = grade => `<span class="grade-badge g${grade}">${grade}<small>年</small></span>`;

  function placeLine(event) {
    const { status, places } = eventPlaces(data, event);
    if (status === 'online') return '<span class="online-text">オンライン</span>';
    if (status === 'ondemand') return '<span class="online-text">オンデマンド</span>';
    if (status === 'missing') return '<span class="missing-text">場所未掲載</span>';
    const list = places.map(place => safe(place.room)).join(' ／ ');
    return list + (status === 'partial' ? ' <span class="missing-text">ほか未掲載</span>' : '');
  }

  function eventRow(event, { showGrade = false, showDate = false } = {}) {
    const periods = event.periods?.join('・');
    const displayDate = showDate && event.kind !== 'rotation' ? weekdayLabel(event.date) : '';
    const time = event.kind === 'rotation' ? rangeLabel(event.start, event.end) : event.mode === 'ondemand' ? '時限指定なし' : eventTime(data, event);
    let kind = periods ? periods + '限' : '時刻未掲載';
    if (event.kind === 'rotation') kind = '臨床実習';
    if (event.kind === 'annual') kind = '年間予定';
    if (event.mode === 'ondemand') kind = '配信';
    return `<button class="event" type="button" data-event="${safe(event.id)}">
      <span class="when"><strong>${safe(kind)}</strong>${displayDate ? `<span>${safe(displayDate)}</span>` : ''}<span>${safe(time)}</span></span>
      <span class="event-body">
        <span class="event-title">${safe(event.title)}</span>
        ${event.instructors?.length ? `<span class="event-teacher">${safe(event.instructors.join('、'))}</span>` : ''}
        <span class="event-place">${showGrade ? badge(event.grade + '年', 'soft') : ''}${event.group ? badge(event.group, 'group') : ''}${placeLine(event)}</span>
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
    if (plan.status === 'unknown') {
      const coveredPeriod = inRange(date);
      return `<div class="status-row">${badge('資料未確認', 'unknown')} <span>${coveredPeriod ? 'この日付・学年の予定は公開資料で確認できていません' : 'この日付は収録範囲外です'}</span></div>`;
    }
    if (plan.status === 'partial') {
      if (plan.events.some(event => /休業/.test(event.title))) return '';
      return `<div class="status-row">${badge('資料未確認', 'unknown')} <span>時限別の公開資料は確認できていません</span></div>`;
    }
    return '';
  }

  function planBody(plan, date, compact = false) {
    const rotations = plan.events.filter(event => event.kind === 'rotation');
    const lessons = plan.events.filter(event => event.kind !== 'rotation');
    let content;
    if (compact) {
      const items = lessons.map(event => [event.periods?.[0] ?? 99, eventRow(event)]);
      for (const period of plan.free) items.push([period, freeRow([period])]);
      content = items.sort(([a], [b]) => a - b).map(([, row]) => row).join('');
    } else {
      content = lessons.map(event => eventRow(event)).join('') + (plan.free.length ? freeRow(plan.free) : '');
    }
    return content + (rotations.length ? rotationRows(rotations, compact) : '') + statusMessage(plan, date);
  }

  function sourceLink(key, page, label) {
    const source = data.sources[key];
    if (!source) return '';
    const target = page ?? source.page;
    return `<a href="${safe(sourceURL(source, target))}" target="_blank" rel="noopener noreferrer">${safe(label ?? source.title)}${target ? ` <span> p.${target}</span>` : ''}</a>`;
  }

  function showDialog(label, content) {
    document.querySelector('#detail-label').textContent = label;
    document.querySelector('#detail-body').innerHTML = content;
    dialog.showModal();
  }

  function mapFigure(image, label, source, page, pins = []) {
    if (!image || !mapUrls[image]) return '';
    const metadata = data.maps[image];
    const fitWidth = Math.round(metadata.width / metadata.height * 3400) / 100;
    const markers = pins.map(({ point: [x, y], label, origin }, index) => `<span
      class="map-marker ${origin ? 'origin' : ''}" style="--x:${x}%;--y:${y}%" ${index === 0 ? 'data-map-focus' : ''}>
      <i aria-hidden="true"></i><b>${safe(label)}</b></span>`).join('');
    return `<figure class="map-figure" style="--fit-width:${fitWidth}rem">
      <div class="map-viewport"><div class="map-frame">
        <img src="${safe(mapUrls[image])}" alt="${safe(label)}" width="${metadata.width}" height="${metadata.height}" loading="lazy">
        ${markers}</div></div>
      <figcaption><span>${sourceLink(source, page)}</span>
      <button type="button" class="text-button" data-map-zoom aria-pressed="false">拡大</button></figcaption>
    </figure>`;
  }

  function placeMaps(place) {
    const label = `${place.building} ${place.floor ?? ''}の平面図`;
    return mapFigure(place.mapImage, label, place.map, place.mapPage ?? data.sources[place.map]?.page, place.pin ? [place.pin] : []) +
      (place.mapExtra ?? []).map(item => mapFigure(item.image, item.label, place.map, item.page, item.pin ? [item.pin] : [])).join('');
  }

  function placeRoute(place) {
    const route = data.routes[place.building];
    if (!route) return '';
    const campus = route.point ? mapFigure('campus-route', '新M号館と目的地の位置を示した構内図', 'campus', 1, [
      { point: route.point, label: route.label }, { point: [32, 46.5], label: '新M号館', origin: true },
    ]) : '';
    const map = place.externalMap ? `<iframe class="venue-external-map" title="${safe(place.room)}の周辺地図" src="${safe(place.externalMap)}" loading="lazy" referrerpolicy="no-referrer"></iframe>` : '';
    return `<section class="venue-route">
      <h3>新M号館からの行き方</h3>
      ${campus}
      <ol>${route.steps.map(step => `<li>${safe(step)}</li>`).join('')}</ol>
      ${map}
      <div class="venue-route-sources">
        ${route.directions ? `<a href="${safe(route.directions)}" target="_blank" rel="noopener noreferrer">徒歩ルートを地図アプリで開く</a>` : ''}
        ${(route.sources ?? ['medEntrances']).map(key => sourceLink(key)).join('')}
      </div>
    </section>`;
  }

  function roomDetails(place) {
    return `<div class="venue-detail">
      <p class="detail-when">${safe(place.address ?? [place.building, place.floor].filter(Boolean).join('・'))}</p>
      ${placeMaps(place)}
      ${place.mapNote ? `<p class="detail-note">${safe(place.mapNote)} ${place.roomSource ? sourceLink(place.roomSource) : ''}</p>` : ''}
      ${placeRoute(place)}
      <button type="button" class="pill" data-room-events="${safe(place.id)}">この場所の予定</button>
    </div>`;
  }

  function showPlace(id) {
    const place = data.locations[id];
    showDialog('場所', `<h2 id="detail-title">${safe(place.room)}</h2>${roomDetails({ id, ...place })}`);
  }

  function showEvent(event) {
    const { status, places } = eventPlaces(data, event);
    const source = data.sources[event.source];
    const when = event.kind === 'rotation'
      ? rangeLabel(event.start, event.end) + ' · ' + event.group
      : weekdayLabel(event.date) + ' · ' + (event.periods ? event.periods.join('・') + '限 · ' + eventTime(data, event) :
        event.mode === 'ondemand' ? '時限指定なし' : eventTime(data, event));
    const rows = places.map(place => `<li>
      <strong>${safe(place.room)}</strong>
      ${roomDetails(place)}
    </li>`).join('');
    const location = rows ? `<ul class="locations">${rows}</ul>` : `<p>${placeLine(event)}</p>`;
    showDialog(event.grade + '年' + (event.kind === 'rotation' ? ' / 臨床実習' : ''), `
      <h2 id="detail-title">${safe(event.title)}</h2>
      <p class="detail-when">${safe(when)}${event.group && event.kind !== 'rotation' ? ' · ' + safe(event.group) : ''}</p>
      ${event.instructors?.length || event.instructorNote ? `<section class="detail-section"><h3>担当教員</h3><p>${safe(event.instructors?.join('、'))}</p>${event.instructorNote ? `<p class="detail-note">${safe(event.instructorNote)}</p>` : ''}</section>` : ''}
      <section class="detail-section"><h3>場所</h3>${location}
        ${status === 'partial' ? '<p class="missing-text">その他の教室は場所未掲載</p>' : ''}
        ${event.note ? `<p class="detail-note">${safe(event.note)}</p>` : ''}
        ${event.kind === 'rotation' ? `<p class="detail-note">参考図・北里大学病院とIPE棟</p>${mapFigure('hospital-overview', '大学病院・IPE全体図', 'hospital', 16)}` : ''}
      </section>
      <section class="detail-section"><h3>出典</h3>
        <p>${sourceLink(event.source, event.page)}</p>
        <p class="detail-note">資料の更新日 ${safe(source.updated?.replaceAll('-', '/') ?? '公開資料に明記なし')}</p>
        ${source.note ? `<p class="detail-note">${safe(source.note)}</p>` : ''}
      </section>`);
  }

  function showAbout() {
    showDialog(data.year + '年度資料版', `<h2 id="detail-title">収録範囲・資料一覧</h2>
      <p class="detail-when">${rangeLabel(data.range.start, data.range.end)}の範囲で確認できた講義・実習・行事を収録しています。</p>
      <section class="detail-section"><h3>表示の意味</h3>
        <dl class="legend"><dt>空き</dt><dd>掲載された時限の欄が空白です。</dd>
        <dt>場所未掲載</dt><dd>予定の記載があり、個別の場所は資料から確定できません。</dd>
        <dt>資料未確認</dt><dd>当日の時間割や詳細を収録できていない範囲です。</dd></dl>
      </section>
      <section class="detail-section"><h3>大学の公開資料</h3>
        <ul class="source-list">${Object.entries(data.sources).map(([key, source]) =>
          `<li>${sourceLink(key)} <span>${source.updated ? safe(source.updated.replaceAll('-', '/')) + '更新' : ''}</span></li>`,
        ).join('')}</ul>
      </section>`);
  }

  function dayCards(date) {
    const content = order().map(grade => {
      const plan = dayPlan(data, grade, date);
      const count = plan.events.length;
      const label = plan.status === 'rotation' ? count + '班' : count ? count + '件' : plan.status === 'slots' ? '公開時間表に予定なし' : '';
      return `<section class="grade-card">
        <header class="grade-header">${gradeBadge(grade)}<h2>${grade}年の予定</h2>
          ${state.pin === grade ? badge('自分の学年', 'pin') : ''}<span class="grade-count">${safe(label)}</span></header>
        ${planBody(plan, date)}
      </section>`;
    }).join('');
    return `<div class="day-stack">${content}</div>`;
  }

  function renderToday() {
    schedule.innerHTML = dayCards(state.date);
  }

  function daySummary(plan) {
    if (plan.status === 'unknown') return badge('資料未確認', 'unknown');
    if (plan.status === 'rotation') return '臨床実習 / ' + plan.events.length + '班';
    if (!plan.events.length) return plan.status === 'partial' ? badge('資料未確認', 'unknown') : badge('空き', 'free');
    return safe(plan.events[0].title) + (plan.events.length > 1 ? ` <span>ほか${plan.events.length - 1}件</span>` : '');
  }

  function renderWeek() {
    const dates = weekOf(state.date);
    const single = state.weekGrade;
    const visibleDates = dates.some(hasCoverage);
    if (!visibleDates) {
      schedule.innerHTML = `<div class="message empty">${badge('資料未確認', 'unknown')}<p>この週の予定は公開資料で確認できていません。</p><button type="button" class="pill" data-action="demo">収録週を表示</button></div>`;
      return;
    }
    schedule.innerHTML = `<div class="week-list ${single ? 'single' : ''}">${dates.map(date => {
      const satSun = ['土', '日'].includes(weekday(date));
      const sections = single
        ? planBody(dayPlan(data, single, date), date, true)
        : order().map(grade => {
          const plan = dayPlan(data, grade, date);
          return `<details class="week-grade"><summary>${gradeBadge(grade)}<span>${daySummary(plan)}</span></summary>${planBody(plan, date, true)}</details>`;
        }).join('');
      return `<section class="week-day ${satSun ? 'weekend' : ''}">
        <h2><button type="button" data-day="${date}" aria-label="${weekdayLabel(date)}の日別表示"><span>${dateLabel(date)}</span> ${weekday(date)}</button></h2>
        <div>${sections}</div></section>`;
    }).join('')}</div>`;
  }

  function renderSearch() {
    const matches = state.query.trim() ? searchEvents(data, state.query, state.searchGrade) :
      data.events.filter(event => !state.searchGrade || event.grade === state.searchGrade);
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

  function renderPlaces() {
    const terms = state.placeQuery.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean);
    const byBuilding = new Map();
    for (const [id, place] of Object.entries(data.locations)) {
      const searchable = [id, place.room, place.building, place.floor].join(' ').normalize('NFKC').toLowerCase();
      if (!terms.every(term => searchable.includes(term))) continue;
      if (!byBuilding.has(place.building)) byBuilding.set(place.building, []);
      byBuilding.get(place.building).push({ id, ...place });
    }
    schedule.innerHTML = byBuilding.size ? `<div class="venue-list">${[...byBuilding].map(([building, places]) => `
      <section class="grade-card"><h2>${safe(building)}</h2>
        ${places.map(place => `<button type="button" data-place="${safe(place.id)}" class="venue-row">
          <strong>${safe(place.room)}</strong><span>${safe(place.floor ?? '学外')}</span><i class="chevron" aria-hidden="true"></i>
        </button>`).join('')}
      </section>`).join('')}</div>` : '<p class="message empty">該当する場所はありません。</p>';
  }

  function renderMonth() {
    const month = state.date.slice(0, 7);
    const columns = ['月', '火', '水', '木', '金', '土', '日'];
    const today = tokyoToday();
    const cells = monthDates(state.date).map(date => {
      const plans = grades.map(grade => dayPlan(data, grade, date));
      const count = plans.filter(plan => plan.events.length).length;
      const status = !hasCoverage(date) ? '資料未確認' : count ? count + '学年' : '掲載あり';
      const short = !hasCoverage(date) ? '—' : count ? count + '学年' : '資料';
      return `<button type="button" class="month-date ${date.startsWith(month) ? '' : 'adjacent'}"
        aria-label="${weekdayLabel(date)} ${status}" data-month-day="${date}" aria-pressed="${date === state.date}"
        ${date === today ? 'aria-current="date"' : ''}><strong>${Number(date.slice(-2))}</strong><small>${short}</small></button>`;
    }).join('');
    schedule.innerHTML = `<div class="month-calendar" aria-label="月間カレンダー">
      ${columns.map(day => `<span class="month-weekday">${day}</span>`).join('')}${cells}
      </div><p class="month-key">数字は予定が確認できた学年数を示します。— は資料未確認です。</p>
      <div class="selection-heading"><h2>${weekdayLabel(state.date)}の予定</h2>
      <button type="button" class="pill" data-action="day-view">日別で開く</button></div>${dayCards(state.date)}`;
  }

  function officeCard(record) {
    const place = data.locations[record.location];
    return `<article class="office-card">
      <h3>${safe(record.course)}</h3><p>${safe(record.term)} · ${safe(record.weekday)}曜日 ${safe(record.time)}</p>
      <p>${safe(place.building)} ${safe(place.floor)} ${safe(place.room)}</p>
      <p class="detail-note">${safe(record.teacherRole)} ${safe(record.teacher)}</p>
      ${sourceLink(record.source)}
      <button type="button" class="text-button" data-place="${safe(record.location)}">地図を見る</button>
    </article>`;
  }

  function attendanceCard(record) {
    const active = weekday(state.date);
    const slots = Object.entries(record.slots).map(([day, periods]) =>
      `<li ${day === active ? 'class="active"' : ''}><b>${day}</b><span>${periods.map(period => period === '昼' ? '昼' : period + '限').join('・')}</span></li>`,
    ).join('');
    return `<article class="attendance-card">
      <h3>${safe(record.teacher)} <small>${safe(record.unit)}</small></h3>
      ${slots ? `<ul class="attendance-days">${slots}</ul>` : '<p class="detail-note">この版に講義枠の記載がありません。</p>'}
    </article>`;
  }

  function generalAttendance(query) {
    const people = data.attendance.filter(record => !query.trim() || nameMatches(record.teacher, query) || nameMatches(record.unit, query));
    const cards = people.map(attendanceCard).join('');
    return `<section>
      <h2>一般教育部の後期出校表</h2>
      <p class="section-note">非常勤講師の講義枠です。曜日・時限を掲載しています。教室は出校表に記載されていません。凡例では、オンライン授業は出校なしです。</p>
      ${query.trim() ? (cards || '<p class="message empty">非常勤出校表に該当する教員はいません。</p>') :
        `<details class="attendance-list"><summary>非常勤講師 ${people.length}名の出校表を表示</summary>${cards}</details>`}
      <p class="section-note">${sourceLink('generalParttime', 1, '非常勤出校表の出典')}</p>
      <details class="attendance-list">
        <summary>専任教員の出校表・15回目授業のオフィスアワー</summary>
        <p class="section-note">大学の掲載先です。これらの資料はダウンロードが制限されています。</p>
        <ul class="source-list">${data.attendanceReferences.map(ref =>
          `<li><a href="${safe(ref.url)}" target="_blank" rel="noopener noreferrer">${safe(ref.title)}</a></li>`
        ).join('')}</ul>
        <p class="section-note">${sourceLink('generalAttendance')}</p>
      </details>
    </section>`;
  }

  function renderFaculty() {
    const query = state.facultyQuery;
    const matches = query.trim() || state.facultyScope !== 'all' ? facultyEvents(data, query, state.date, state.facultyScope) : [];
    const office = (data.officeHours ?? []).filter(record => !query.trim() || nameMatches(record.teacher, query) || nameMatches(record.course, query));
    const lessonMarkup = matches.length ? `<p class="search-count" role="status">${matches.length}件</p>
      <div class="results">${matches.map(event => eventRow(event, { showDate: true, showGrade: true })).join('')}</div>` :
      `<p class="message empty">${!query.trim() && state.facultyScope === 'all' ? '収録期間から教員名で検索できます。' : '公開時間表に該当する担当授業はありません。'}</p>`;
    schedule.innerHTML = `<div class="faculty-results">
      <section><h2>担当授業</h2>
        <p class="section-note">公開時間表に掲載された授業の時刻・教室です。姓のみの表記は原資料どおりです。</p>
        ${lessonMarkup}
      </section>
      ${generalAttendance(query)}
      <section><h2>医学部シラバスのオフィスアワー</h2>
        <p class="section-note">授業に関する相談の時間・場所です。最新の案内はシラバスをご確認ください。</p>
        ${office.length ? office.map(officeCard).join('') : '<p class="message empty">該当する公開オフィスアワーはありません。</p>'}</section>
      <section><h2>勤務・在室予定</h2><p class="message">医学部全体の出勤表・在室表は公開資料で確認できていません。</p></section>
    </div>`;
  }

  function renderControls() {
    if (state.view === 'places') {
      controls.innerHTML = `<header class="view-title"><h1>場所を探す</h1></header>
        <div class="search-controls"><label class="search-field"><i class="icon icon-search" aria-hidden="true"></i>
          <input id="place-query" type="search" autocomplete="off" aria-label="教室名・建物名" placeholder="教室名・建物名" value="${safe(state.placeQuery)}">
        </label></div>`;
      return;
    }
    if (state.view === 'search') {
      controls.innerHTML = `<header class="view-title"><h1>予定を検索</h1></header>
        <div class="search-controls"><label class="search-field"><i class="icon icon-search" aria-hidden="true"></i>
          <input id="query" type="search" autocomplete="off" aria-label="科目名・教室名・建物名・教員名" placeholder="科目名・教室名・建物名・教員名" value="${safe(state.query)}"></label>
          <label class="select-label">学年 <select id="search-grade">${options(state.searchGrade, '全学年')}</select></label>
        </div>${state.roomFilter ? `<div class="search-room"><b>${safe(data.locations[state.roomFilter].room)}の予定</b><button type="button" class="text-button" data-clear-room>場所指定を解除</button></div>` : ''}`;
      return;
    }
    const isWeek = state.view === 'week';
    const isMonth = state.view === 'month';
    const isFaculty = state.view === 'faculty';
    const week = weekOf(state.date);
    const label = isMonth ? state.date.slice(0, 4) + '年' + Number(state.date.slice(5, 7)) + '月' : isWeek ? rangeLabel(week[0], week[6]) : weekdayLabel(state.date);
    const title = isFaculty ? '教員の時間割' : isMonth ? '月間時間割' : isWeek ? '週間時間割' : '日別時間割';
    const target = isMonth ? '月' : isWeek ? '週' : '日';
    controls.innerHTML = `<div class="view-title"><div>
      <h1>${title}</h1><p>${Number((isWeek ? week[0] : state.date).slice(0, 4))}年</p>
    </div><button type="button" class="pill" data-action="current">${isMonth ? '今月' : isWeek ? '実際の今週' : '本日'}</button></div>
    <div class="date-nav">
      <button type="button" data-action="prev" aria-label="前の${target}">‹</button>
      <div class="date-title">${label}</div>
      <button type="button" data-action="next" aria-label="次の${target}">›</button>
      <label class="date-input"><i class="icon icon-day" aria-hidden="true"></i><input type="date" aria-label="日付を選択" value="${state.date}"></label>
    </div>
    ${isFaculty ? `<div class="search-controls"><label class="search-field"><i class="icon icon-search" aria-hidden="true"></i>
      <input id="faculty-query" type="search" autocomplete="off" aria-label="教員名" placeholder="教員名で検索" value="${safe(state.facultyQuery)}"></label>
      <label class="select-label">授業の範囲 <select id="faculty-scope">
        ${[['all','収録全期間'],['day','選択した日'],['week','選択した週']].map(([value,label]) => `<option value="${value}" ${state.facultyScope === value ? 'selected' : ''}>${label}</option>`).join('')}
      </select></label></div>` : isMonth ? '' : `<div class="filters">
      ${isWeek ? `<label class="select-label">表示学年 <select id="week-grade">${options(state.weekGrade, '全学年')}</select></label>` :
        `<label class="select-label">先頭に固定 <select id="pin-grade">${options(state.pin, '指定なし')}</select></label>`}
    </div>`}`
    + (isWeek || isMonth || isFaculty ? '' : `<div class="days" aria-label="同じ週の日を選ぶ">${week.map(date =>
      `<button type="button" data-day="${date}" aria-label="${weekdayLabel(date)}" aria-pressed="${date === state.date}"><small>${weekday(date)}</small><strong>${Number(date.slice(-2))}</strong></button>`,
    ).join('')}</div>`);
  }

  function render() {
    main.dataset.view = state.view;
    document.querySelectorAll('.tabs button').forEach(button => {
      if (button.dataset.view === state.view) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    archive.innerHTML = `<aside class="archive"><span><strong>${data.year}年度資料</strong> ${rangeLabel(data.range.start, data.range.end)}</span>
      ${!inRange(state.date) && ['today', 'week', 'month', 'faculty'].includes(state.view) ? '<button type="button" class="text-button" data-action="demo">収録期間へ</button>' : ''}</aside>`;
    renderControls();
    if (state.view === 'today') renderToday();
    if (state.view === 'week') renderWeek();
    if (state.view === 'search') renderSearch();
    if (state.view === 'month') renderMonth();
    if (state.view === 'faculty') renderFaculty();
    if (state.view === 'places') renderPlaces();
  }

  document.addEventListener('click', click => {
    const button = click.target.closest('button');
    if (!button) return;
    if (button.id === 'about') return showAbout();
    if (button.dataset.event) return showEvent(eventIndex.get(button.dataset.event));
    if (button.dataset.place) return showPlace(button.dataset.place);
    if (button.hasAttribute('data-clear-room')) {
      state.roomFilter = '';
      render();
      controls.querySelector('#query').focus();
      return;
    }
    if (button.dataset.roomEvents) {
      dialog.close();
      state.view = 'search';
      state.query = '';
      state.searchGrade = 0;
      state.roomFilter = button.dataset.roomEvents;
      render();
      controls.querySelector('#query').focus();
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
      state.view = button.dataset.view;
      if (state.view === 'today') state.date = tokyoToday();
    }
    else if (button.dataset.monthDay) state.date = button.dataset.monthDay;
    else if (button.dataset.day) {
      state.date = button.dataset.day;
      state.view = 'today';
    } else if (button.dataset.query) {
      state.query = button.dataset.query;
      state.roomFilter = '';
    } else if (button.dataset.action) {
      const { action } = button.dataset;
      const step = state.view === 'week' ? 7 : 1;
      if (action === 'prev' || action === 'next') {
        const direction = action === 'prev' ? -1 : 1;
        state.date = state.view === 'month' ? shiftMonth(state.date, direction) : shift(state.date, direction * step);
      }
      if (action === 'day-view') state.view = 'today';
      if (action === 'demo') state.date = data.demo;
      if (action === 'current') state.date = tokyoToday();
    } else return;
    render();
    if (button.dataset.action && state.view !== 'search') {
      document.querySelector(`#controls [data-action="${button.dataset.action}"]`)?.focus();
    } else if (button.dataset.monthDay) {
      schedule.querySelector(`[data-month-day="${state.date}"]`)?.focus();
    } else if (button.dataset.query) {
      controls.querySelector('#query').focus();
    } else if (button.dataset.day) {
      controls.querySelector(`[data-day="${state.date}"]`)?.focus();
    }
  });

  controls.addEventListener('change', ({ target }) => {
    if (target.type === 'date' && dateValid(target.value)) state.date = target.value;
    else if (target.id === 'pin-grade') {
      state.pin = Number(target.value);
      try { localStorage.setItem('kitasato-grade', state.pin); } catch { /* The choice still applies to this tab. */ }
    } else if (target.id === 'week-grade') state.weekGrade = Number(target.value);
    else if (target.id === 'search-grade') state.searchGrade = Number(target.value);
    else if (target.id === 'faculty-scope') state.facultyScope = target.value;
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
      renderFaculty();
    } else if (target.id === 'place-query') {
      state.placeQuery = target.value;
      renderPlaces();
    }
  });

  render();
}
