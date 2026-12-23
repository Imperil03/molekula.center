(function (root, factory) {
  const model = factory();
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.ReportModel = model;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const ENGINES = ['yandex', 'google'];
  const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const monthLabel = (month, year = true) => `${MONTHS[Number(month.slice(5)) - 1]}${year ? ' ' + month.slice(0,4) : ''}`;
  const months = data => data.reports.map(r => r.month).sort();
  const getReport = (data, month) => data.reports.find(r => r.month === month) || null;
  const defaultMonth = data => months(data).includes(data.project.currentMonth) ? data.project.currentMonth : months(data).at(-1);
  const normalize = value => String(value ?? '').toLocaleLowerCase('ru-RU').trim().replace(/\s+/g, ' ');
  function safeHref(value) {
    if (typeof value !== 'string') return null;
    if (/^evidence\/[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(value) && !value.split('/').includes('..')) return value;
    try { const url = new URL(value); if (url.protocol === 'https:' && !url.username && !url.password) return url.href; } catch (_) {}
    return null;
  }
  function safeImageHref(value) {
    return typeof value === 'string' && value.startsWith('evidence/') && /\.(png|jpe?g|webp)$/.test(value) && safeHref(value) === value ? value : null;
  }
  function validDate(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      !Number.isNaN(Date.parse(value)) && new Date(value + 'T12:00:00Z').toISOString().slice(0,10) === value;
  }
  const localDay = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Yekaterinburg',year:'numeric',month:'2-digit',day:'2-digit'});
  function checkedDay(checkedAt) {
    if (validDate(checkedAt)) return checkedAt;
    if (typeof checkedAt === 'string' && Number.isFinite(Date.parse(checkedAt))) {
      return localDay.format(new Date(checkedAt));
    }
    return null;
  }
  function snapshotDate(snapshot, engine) {
    return checkedDay(snapshot?.engines?.[engine]?.checkedAt) || snapshot?.date;
  }
  function rankChange(before, after, comparable, isNew = false) {
    if (!comparable || after === undefined) return {kind:'no_data', amount:null};
    if (isNew || before === undefined) return {kind:'new', amount:null};
    if (before === null && after === null) return {kind:'same', amount:0};
    if (before === null) return {kind:'appeared', amount:null};
    if (after === null) return {kind:'lost', amount:null};
    return {kind:before > after ? 'up' : before < after ? 'down' : 'same', amount:Math.abs(before - after)};
  }
  function settingsContext(snapshot, engine) {
    if (!snapshot) return null;
    const meta = snapshot.engines?.[engine] || {};
    const device = value => ['2','смартфон','смартфоны','smartphone','mobile'].includes(normalize(value)) ? 'mobile' : normalize(value);
    return {engine, searcher:String(meta.searcher ?? (engine === 'yandex' ? 0 : 1)),
      region:normalize(meta.region ?? snapshot.region), regionId:meta.regionId == null ? null : String(meta.regionId),
      index:meta.index == null ? null : String(meta.index), device:device(meta.device ?? snapshot.device),
      language:normalize(meta.language ?? meta.lang ?? 'ru'), depth:meta.depth == null ? null : Number(meta.depth)};
  }
  function sameSettings(before, after, engine) {
    const a = settingsContext(before,engine), b = settingsContext(after,engine);
    if (!a || !b) return false;
    return ['engine','searcher','region','device','language'].every(key => a[key] === b[key]) &&
      ['regionId','index','depth'].every(key => a[key] === null || b[key] === null || a[key] === b[key]);
  }
  // Topvisor's two Surgut smartphone regions use different collection methods.
  // Only compare top-3/top-10 membership. Exact movements still require identical settings.
  function sameTopMarket(before,after,engine) {
    if (sameSettings(before,after,engine)) return true;
    if (engine!=='yandex' || !before || !after) return false;
    const pair=[before,after].map(s=>settingsContext(s,engine));
    const indexes=new Set(pair.map(s=>s.index));
    return indexes.has('3718') && indexes.has('712561') &&
      pair.every(s=>s.searcher==='0' && s.region==='сургут' && (s.regionId===null || s.regionId==='973') &&
        s.language==='ru' && s.device==='mobile' && (s.depth===null || s.depth>=10)) &&
      [before,after].some(s=>Number(s.engines?.yandex?.index)===712561 && s.engines.yandex.mode==='serp' &&
        s.engines.yandex.provider==='topvisor' && ['topvisor:29706904','mixed:molekula'].includes(s.sourceKey));
  }
  function resolveRechecks(snapshot) {
    if (!snapshot?.rows.some(row => ENGINES.some(e => row.observations?.[e]?.recheck))) return snapshot;
    let replaced = false;
    const rows = snapshot.rows.map(original => {
      if (!ENGINES.some(e => original.observations?.[e]?.recheck)) return original;
      const row = {...original,observations:{...original.observations}};
      for (const engine of ENGINES) {
        if (!original.observations?.[engine]?.recheck) continue;
        const {recheck, ...primary} = original.observations[engine];
        row.observations[engine] = primary;
        const rank = original[engine];
        const better = (primary.status === 'not_found' && rank === null) ||
          (primary.status === 'found' && Number.isInteger(rank) && recheck.position < rank);
        if (!better || recheck.status !== 'found' || !Number.isInteger(recheck.position) ||
            recheck.position < 1 || !Number.isInteger(recheck.depth) || recheck.position > recheck.depth ||
            recheck.checkedAt !== snapshotDate(snapshot,engine) ||
            (recheck.source && recheck.source !== 'xmlstock')) continue;
        row[engine] = recheck.position;
        row.observations[engine] = {
          status:'found', source:'xmlstock', depth:recheck.depth, checkedAt:recheck.checkedAt,
          ...(recheck.url ? {url:recheck.url} : {})
        };
        replaced = true;
      }
      return row;
    });
    const provenance = replaced ? {sourceKey:'mixed:molekula',sourceLabel:'Топвизор и XML STOCK'} : {};
    return {...snapshot,...provenance,rows};
  }
  function observation(snapshot, row, engine) {
    const saved = row?.observations?.[engine];
    const status = saved?.status || (!row || !own(row,engine) ? 'missing' : row[engine] === null ? 'not_found' : 'found');
    const value = status === 'found' ? row?.[engine] : status === 'not_found' ? null : undefined;
    return {...saved, status, value, depth:saved?.depth ?? snapshot?.engines?.[engine]?.depth,
      checkedAt:saved?.checkedAt ?? snapshot?.engines?.[engine]?.checkedAt ?? snapshot?.date};
  }
  function startingCohort(view, saved = [], throughMonth = view?.after?.date?.slice(0,7)) {
    const start = view?.start;
    if (!start || !validDate(throughMonth + '-01')) return null;
    const measured = obs => (obs.status === 'found' && Number.isInteger(obs.value) && obs.value > 0) ||
      (obs.status === 'not_found' && (obs.depth == null || obs.depth >= 10));
    const cohort = start.rows.filter(row => ENGINES.every(e => measured(observation(start,row,e))));
    if (!cohort.length) return null;

    const firstMonth = ENGINES.map(e => snapshotDate(start,e)).sort()[0].slice(0,7);
    const months = [];
    for (let month = firstMonth; month <= throughMonth;) {
      months.push(month);
      month = new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),1)).toISOString().slice(0,7);
    }
    if (!months.length) return null;
    const candidates = new Set([...(view.history || []),view.before,...saved,view.after].filter(Boolean));
    const indices = new Map();
    function countPeriod(month,entry,engine) {
      const date = entry?.date || null, snap = entry?.snap;
      const same = Boolean(snap && sameSettings(start,snap,engine));
      let count = 0, checked = 0;
      if (same) {
        if (!indices.has(snap)) indices.set(snap,new Map(snap.rows.map(row => [row.id,row])));
        const index = indices.get(snap);
        for (const original of cohort) {
          const row = index.get(original.id);
          if (!row || normalize(row.query) !== normalize(original.query)) continue;
          const obs = observation(snap,row,engine);
          const rowDate = row.observations?.[engine]?.checkedAt;
          if (!measured(obs) || (rowDate && checkedDay(rowDate)?.slice(0,7) !== month)) continue;
          checked++;
          if (obs.status === 'found' && obs.value <= 10) count++;
        }
      }
      return {month,date,count:checked === cohort.length ? count : null,checked,same};
    }
    const engines = ENGINES.map(engine => {
      const startDate = snapshotDate(start,engine), startMonth = startDate.slice(0,7);
      const cutoff = snapshotDate(view.after,engine);
      const selected = new Map();
      for (const snap of candidates) {
        const date = snapshotDate(snap,engine);
        if (!validDate(date) || date <= startDate || (cutoff && date > cutoff) || date.slice(0,7) > throughMonth) continue;
        if (!snap.engines?.[engine] && !snap.rows.some(r => own(r,engine) || r.observations?.[engine])) continue;
        const month = date.slice(0,7), current = selected.get(month);
        // On equal dates prefer the owning month's snapshot to a copy carried forward in a later month.
        if (!current || date > current.date || (date === current.date &&
            (snap.date.startsWith(month) || !current.snap.date.startsWith(month)))) selected.set(month,{date,snap});
      }
      selected.set(startMonth,{date:startDate,snap:start});
      const periods = months.map(month => countPeriod(month,selected.get(month),engine));
      const last = periods.at(-1);
      return {engine,initial:periods.find(p => p.month === startMonth)?.count ?? null,
        current:last.count,checked:last.checked,same:last.same,periods};
    });
    return {total:cohort.length,engines};
  }
  function rankingsView(rankings) {
    if (!rankings?.after) return null;
    const start = resolveRechecks(rankings.start);
    const before = resolveRechecks(rankings.before);
    const after = resolveRechecks(rankings.after);
    const matches = Object.fromEntries(ENGINES.map(e => [e, sameSettings(before, after, e)]));
    const beforeMap = new Map((before?.rows || []).map(r => [r.id, r]));
    const startMap = new Map((start?.rows || []).map(r => [r.id, r]));
    const afterMap = new Map(after.rows.map(r => [r.id, r]));
    const pastRows = [start,before,...(rankings.history || [])]
      .filter(snapshot => snapshot && snapshot.date.slice(0,7) < after.date.slice(0,7))
      .flatMap(snapshot => snapshot.rows)
      .filter(row => ENGINES.some(engine => own(row,engine) || ['found','not_found','error'].includes(row.observations?.[engine]?.status)));
    const pastIds = new Set(pastRows.map(row => row.id));
    const pastQueries = new Set(pastRows.map(row => normalize(row.query)));
    const rows = [...new Set([...afterMap.keys(), ...beforeMap.keys()])].map(id => {
      const old = beforeMap.get(id), current = afterMap.get(id), display = current || old;
      const renamed = !!(old && current && normalize(old.query) !== normalize(current.query));
      const isNew = !!before && (!old || renamed || ENGINES.every(e => !own(old, e)));
      const baselineOutside = Boolean(after.date >= '2026-11-01' && isNew && current && !pastIds.has(id) && !pastQueries.has(normalize(display.query)));
      const row = {id, query:display.query, direction:display.direction || '', isNew, baselineOutside, removed:!current};
      for (const engine of ENGINES) {
        const baseline = baselineOutside ? {[engine]:null} : null;
        const beforeObservation = observation(before,baseline || (renamed ? null : old),engine), afterObservation = observation(after,current,engine);
        const previous = beforeObservation.value;
        const initial = startMap.get(id);
        const initialMatches = initial && normalize(initial.query) === normalize(display.query) && sameTopMarket(start,after,engine);
        const startObservation = observation(start,(start && baseline) || (initialMatches ? initial : null),engine);
        row[engine] = {start:startObservation.value, before:previous, after:afterObservation.value,
          observations:{start:startObservation,before:beforeObservation,after:afterObservation},
          change:rankChange(previous, afterObservation.value, matches[engine], isNew && !baselineOutside)};
      }
      return row;
    });
    const stats = {};
    for (const engine of ENGINES) {
      const comparableRows = rows.filter(r => (!r.isNew || r.baselineOutside) && r[engine].before !== undefined && r[engine].after !== undefined);
      const currentRows = rows.filter(r => r[engine].after !== undefined);
      const comparable = sameTopMarket(before,after,engine) && comparableRows.length > 0;
      const population = comparable ? comparableRows : currentRows;
      const count = (side, top) => population.filter(r => typeof r[engine][side] === 'number' && r[engine][side] <= top).length;
      stats[engine] = {comparable, total:population.length, currentTotal:currentRows.length,
        newCount:rows.filter(r => r.isNew && r[engine].after !== undefined).length,
        missingCount:after.rows.length - currentRows.length,
        errorCount:rows.filter(r => r[engine].observations.after.status === 'error').length,
        top3:{before:comparable ? count('before',3) : null, after:count('after',3)},
        top10:{before:comparable ? count('before',10) : null, after:count('after',10)}};
    }
    return {start, before, after, rows, stats, metaMatch:ENGINES.every(e => matches[e])};
  }
  function filterRows(rows, {search = '', direction = '', trend = 'all', cohort = 'all'} = {}, cohorts = [], groups = []) {
    const term = normalize(search).replaceAll('ё', 'е');
    const preset = cohorts.find(item => item.id === cohort), cohortIds = preset && new Set(preset.keywordIds);
    const sectionIds = typeof direction === 'string' && direction.startsWith('section:') ? new Set(groups[Number(direction.slice(8))]?.ids || []) : null;
    return rows.filter(row => {
      if (cohortIds && !cohortIds.has(row.id)) return false;
      if (term && !normalize(row.query).replaceAll('ё','е').includes(term)) return false;
      if (sectionIds ? !sectionIds.has(row.id) : direction && row.direction !== direction) return false;
      const kinds = ENGINES.map(e => row[e]?.change?.kind || 'no_data');
      if (trend === 'up') return kinds.some(k => ['up','appeared'].includes(k));
      if (trend === 'down') return kinds.some(k => ['down','lost'].includes(k));
      if (trend === 'same') return kinds.includes('same') && kinds.every(k => ['same','no_data'].includes(k));
      if (trend === 'new') return row.isNew;
      return true;
    });
  }
  function topShare(rows, engine, role, {archive = false, top = 10} = {}) {
    const total = rows.length;
    let count = 0, measured = 0;
    for (const row of rows) {
      const value = row[engine]?.[role];
      const numeric = archive && typeof value === 'string' && value.trim() ? Number(value) : value;
      const validRank = typeof numeric === 'number' && Number.isInteger(numeric) && numeric > 0;
      const status = archive ? (validRank ? 'found' : 'missing') :
        row[engine]?.observations?.[role]?.status || (value === null ? 'not_found' : validRank ? 'found' : 'missing');
      if (status === 'not_found') measured++;
      else if (status === 'found' && validRank) {
        measured++;
        if (numeric <= top) count++;
      }
    }
    return {count, total, measured, percent:measured ? Math.round(count / total * 100) : null};
  }
  function validateData(data) {
    const errors = [], check = (test, message) => { if (!test) errors.push(message); };
    function validateSnapshot(snapshot,label) {
      if (!snapshot || !Array.isArray(snapshot.rows)) { check(false,label+' — отсутствуют строки замера.'); return; }
      check(validDate(snapshot.date) && snapshot.region && snapshot.device && snapshot.sourceKey, `${label}: неполные настройки замера.`);
      check(Array.isArray(snapshot.rows) && new Set(snapshot.rows.map(r => r.id)).size === snapshot.rows.length, `${label}: неполные или повторные запросы.`);
      for (const row of snapshot.rows || []) {
        check(typeof row.id === 'string' && typeof row.query === 'string' && row.query.trim(), `${label}: запрос без ID или текста.`);
        for (const engine of ENGINES) if (own(row, engine)) check(row[engine] === null || (Number.isInteger(row[engine]) && row[engine] > 0 && row[engine] <= 1000), `${label}: неверная позиция.`);
        for (const engine of ENGINES) if (row.observations?.[engine]) {
          const item = row.observations[engine];
          check(['found','not_found','error','missing'].includes(item.status), `${label}: неверный статус замера.`);
          check(item.status !== 'found' || (Number.isInteger(row[engine]) && row[engine] > 0), `${label}: найденная позиция отсутствует.`);
          check(item.status !== 'not_found' || row[engine] === null, `${label}: отсутствие сайта не подтверждено.`);
          check(!own(item,'depth') || (Number.isInteger(item.depth) && item.depth > 0), `${label}: неверная глубина замера.`);
          check(!item.url || !!safeHref(item.url), `${label}: небезопасный URL замера.`);
            if (item.recheck) {
              const repeat = item.recheck;
              check(validDate(repeat.checkedAt) && repeat.checkedAt >= snapshotDate(snapshot,engine) &&
                Number.isInteger(repeat.depth) && repeat.depth>=10 &&
                ((repeat.status==='found' && Number.isInteger(repeat.position) && repeat.position>=1 && repeat.position<=repeat.depth) ||
                (repeat.status==='not_found' && repeat.position===null)), `${label}: некорректная перепроверка позиции.`);
            }
        }
      }
    }
    if (!data?.project || !Array.isArray(data.reports)) return ['Нет настроек проекта или месяцев.'];
    check(data.project.id === 'molekula' && data.project.website === 'https://molekula.center/', 'Неверный проект отчёта.');
    check(months(data).includes(data.project.currentMonth), 'Текущий месяц отсутствует.');
    check(new Set(months(data)).size === data.reports.length, 'Повторный месяц.');
    if (data.rankingHistory !== undefined) {
      if (!Array.isArray(data.rankingHistory)) return [...errors,'Неверный формат сохранённых замеров.'];
      for (const snapshot of data.rankingHistory) validateSnapshot(snapshot,'История позиций');
    }
    for (const report of data.reports) {
      const label = report.month;
      check(report.projectId === data.project.id && /^\d{4}-(0[1-9]|1[0-2])$/.test(label), 'Неверный идентификатор месяца.');
      check(['in_progress','closed'].includes(report.status), `${label}: неизвестное состояние отчёта.`);
      for (const key of ['intro','conclusions']) check(Array.isArray(report[key]) && report[key].every(x => typeof x === 'string'), `${label}: неверный текст ${key}.`);
      check(!(report.archive && report.rankings), `${label}: архив смешан с API.`);
      if (report.archive) {
        const a = report.archive;
        check(a.sourceLabel === 'Google Таблица' && report.status === 'closed', `${label}: неверный источник архива.`);
        check(Array.isArray(a.rows) && a.rows.length > 0, `${label}: пустой архив позиций.`);
        check(new Set((a.rows || []).map(r => r.id)).size === a.rows?.length, `${label}: повторные запросы архива.`);
        for (const engine of ENGINES) {
          check(Array.isArray(a.dates?.[engine]) && a.dates[engine].every(d => validDate(d.date) && typeof d.label === 'string'), `${label}: неверные даты архива.`);
          for (const row of a.rows || []) {
            check(typeof row.query === 'string' && row.query.trim() && typeof row.id === 'string', `${label}: неверный запрос.`);
            check(Array.isArray(row[engine]) && row[engine].length === a.dates?.[engine]?.length && row[engine].every(v => v === null || typeof v === 'string'), `${label}: потеря столбцов архива.`);
          }
          for (const top of ['top10','top3']) check(['before','after','change'].every(k => typeof a.kpis?.[engine]?.[top]?.[k] === 'string'), `${label}: неполная сводка архива.`);
        }
      }
      if (report.rankings) {
        check(!!report.rankings.after, `${label}: нет текущего среза.`);
        check(report.rankings.after?.date?.slice(0,7) === label, `${label}: срез относится к другому месяцу.`);
        for (const cohort of report.rankings.cohorts || []) {
          check(typeof cohort.id === 'string' && typeof cohort.label === 'string' && Array.isArray(cohort.keywordIds) && cohort.keywordIds.every(id => typeof id === 'string'), `${label}: неверная выборка запросов.`);
          check(!own(cohort,'pageUrls') || (Array.isArray(cohort.pageUrls) && cohort.pageUrls.every(url => typeof url === 'string' && (!!safeHref(url) || /^\/(?!\/)[^\s?#]*$/.test(url) && !url.split('/').includes('..')))), `${label}: неверные страницы выборки.`);
        }
        for (const download of report.rankings.downloads || []) check(typeof download.label === 'string' && !!safeHref(download.url), `${label}: небезопасная выгрузка позиций.`);
        for (const snapshot of [report.rankings.start, report.rankings.before, report.rankings.after,...(report.rankings.history || [])].filter(Boolean)) {
          validateSnapshot(snapshot,label);
        }
        if (report.rankings.before) check(report.rankings.before.date < report.rankings.after.date, `${label}: неверный порядок дат.`);
        if (report.rankings.start) check(report.rankings.start.date <= (report.rankings.before?.date || report.rankings.after.date), `${label}: первый замер позже отчётного периода.`);
      }
      if (report.traffic) {
        const traffic = report.traffic;
        check(Number.isInteger(traffic.visits) && traffic.visits >= 0, `${label}: неверное число визитов.`);
        if (own(traffic,'previousVisits')) check(Number.isInteger(traffic.previousVisits) && traffic.previousVisits >= 0, `${label}: неверное сравнение трафика.`);
        for (const period of [traffic.period,traffic.comparisonPeriod].filter(Boolean)) check(validDate(period.from) && validDate(period.to) && period.from <= period.to, `${label}: неверный период трафика.`);
        for (const engine of Object.values(traffic.engines || {})) check(['current','previous'].every(key => Number.isInteger(engine[key]) && engine[key] >= 0), `${label}: неверный трафик поисковика.`);
        const isCount = value => Number.isSafeInteger(value) && value >= 0;
        const forecastDays = traffic.forecast?.days || [];
        if (traffic.forecast) {
          check(Array.isArray(traffic.forecast.days) && forecastDays.length > 0 && traffic.forecast.method === 'weekday-median-4', `${label}: неверный прогноз трафика.`);
          check(Array.isArray(forecastDays) && forecastDays.every((day,i) => validDate(day.date) && isCount(day.observed) && isCount(day.visits) && day.visits >= day.observed && (!i || day.date > forecastDays[i-1].date)), `${label}: неверные дни прогноза.`);
        }
        for (const week of traffic.weekly || []) {
          check(validDate(week.from) && validDate(week.to) && week.from <= week.to && isCount(week.visits), `${label}: неверная неделя трафика.`);
          const channels = ['google','yandex','other'];
          if (channels.some(key => own(week,key))) check(channels.every(key => isCount(week[key])), `${label}: неверная разбивка трафика.`);
          if (week.estimated) {
            const days = Array.isArray(forecastDays) ? forecastDays.filter(day => day.date >= week.from && day.date <= week.to) : [];
            check(isCount(week.observed) && days.length > 0 && week.visits === week.observed + days.reduce((sum,day) => sum + day.visits - day.observed,0) && (!traffic.period || traffic.period.to < week.from), `${label}: прогноз недели не совпадает с дневными данными или попал в фактическую сводку.`);
          }
        }
        for (const download of traffic.downloads || []) check(typeof download.label === 'string' && !!safeHref(download.url), `${label}: небезопасная выгрузка трафика.`);
      }
      check(Array.isArray(report.works), `${label}: отсутствует список работ.`);
      if (report.plan !== undefined) check(Array.isArray(report.plan) && report.plan.every(item =>
        typeof item?.title === 'string' && item.title.trim() && (item.text === undefined || typeof item.text === 'string')),
        `${label}: у каждого пункта плана должен быть заголовок.`);
      check(new Set((report.works || []).map(w => w.id)).size === report.works?.length, `${label}: повторные работы.`);
      for (const work of report.works || []) {
        if (work.group !== undefined) check(typeof work.group === 'string' && work.group.trim(), `${label}: пустая группа работ.`);
        if (work.redirectCount !== undefined) check(Number.isSafeInteger(work.redirectCount) && work.redirectCount >= 0, `${label}: неверное количество восстановленных адресов.`);
        check(['id','title','summary','result'].every(k => typeof work[k] === 'string' && work[k].trim()), `${label}: неполная работа.`);
        check(work.why === null || typeof work.why === 'string', `${label}: неверное пояснение работы.`);
        for (const section of work.sections || []) {
          const validSection = !!section && typeof section === 'object' && !Array.isArray(section);
          check(validSection, `${label}: неверный раздел работы.`);
          if (!validSection) continue;
          if (own(section,'title')) check(typeof section.title === 'string', `${label}: неверный заголовок раздела.`);
          if (own(section,'afterText')) check(typeof section.afterText === 'string', `${label}: неверный текст после таблицы.`);
          if (own(section,'table')) {
            const table = section.table;
            const validColumns = Array.isArray(table?.columns) && table.columns.length > 0 && table.columns.every(column => typeof column === 'string' && column.trim());
            const validCell = cell => typeof cell === 'string' || Number.isFinite(cell) ||
              (cell && typeof cell === 'object' && !Array.isArray(cell) &&
                typeof cell.label === 'string' && cell.label.trim() && safeHref(cell.url)?.startsWith('https://'));
            const validRows = Array.isArray(table?.rows) && table.rows.every(row => Array.isArray(row) && row.length === table.columns?.length && row.every(validCell));
            check(!!table && typeof table === 'object' && !Array.isArray(table) && validColumns && validRows, `${label}: неверная таблица раздела.`);
            if (table && own(table,'label')) check(typeof table.label === 'string', `${label}: неверная подпись таблицы.`);
            if (table && own(table,'groupByPage')) {
              const linksInFirstColumn = validColumns && validRows && table.rows.every(row => typeof row[0] === 'object');
              check(typeof table.groupByPage === 'boolean' && (!table.groupByPage || linksInFirstColumn), `${label}: у каждой строки группы должна быть ссылка на страницу.`);
            }
          }
          for (const link of section.links || []) check(!!safeHref(link.url), `${label}: небезопасная ссылка.`);
        }
        for (const evidence of work.evidence || []) {
          check(['link','comparison','table'].includes(evidence.type), `${label}: неизвестное подтверждение.`);
          if (evidence.type === 'link') check(!!safeHref(evidence.url), `${label}: небезопасное подтверждение.`);
          if (evidence.type === 'comparison' && (own(evidence,'beforeImage') || own(evidence,'afterImage'))) {
            check(!!safeImageHref(evidence.beforeImage) && !!safeImageHref(evidence.afterImage), `${label}: сравнение должно содержать два изображения внутри evidence.`);
            check(['beforeAlt','afterAlt'].every(key => typeof evidence[key] === 'string' && evidence[key].trim()), `${label}: у снимков отсутствует описание.`);
          }
        }
      }
    }
    return errors;
  }
  return {ENGINES, months, monthLabel, getReport, defaultMonth, safeHref, safeImageHref, validDate, snapshotDate, normalize, rankChange, settingsContext, sameSettings, observation, resolveRechecks, startingCohort, rankingsView, filterRows, topShare, validateData};
});
