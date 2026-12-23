(() => {
  'use strict';
  const M = window.ReportModel, data = window.REPORT_DATA;
  const $ = id => document.getElementById(id);
  if (!M || !data) { $('panel-results').textContent = 'Не удалось загрузить отчёт. Обновите страницу.'; return; }
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const paragraphsHTML = value => String(value ?? '').split(/\r?\n\s*\r?\n/).filter(p => p.trim()).map(p => `<p>${esc(p)}</p>`).join('');
  const strongHTML = value => esc(value).replace(/\*\*([^*\r\n]+)\*\*/g, '<strong>$1</strong>');
  const detailParagraphsHTML = value => String(value ?? '').split(/\r?\n\s*\r?\n/).filter(p => p.trim()).map(p => `<p>${strongHTML(p)}</p>`).join('');
  const number = value => new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1}).format(value);
  const dateLabel = value => value ? new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(value + 'T12:00:00Z')) : '';
  const icon = (name, cls = '') => `<svg class="${cls}" width="20" height="20" aria-hidden="true" viewBox="0 0 24 24">${{
    arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>', chevron:'<path d="m9 5 7 7-7 7"/>',
    external:'<path d="M7 17 17 7M7 7h10v10"/>', zoom:'<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4m-11-8.5h5m-2.5-2.5v5"/>',
    work:'<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5V3h6v2m-6 6h6m-6 5h6"/>',
    chart:'<path d="M4 3v17h17M9 15v-4m5 4V6m5 9V9"/>', up:'<path d="M12 20V4m-6 6 6-6 6 6"/>', down:'<path d="M12 4v16m-6-6 6 6 6-6"/>'
  }[name] || ''}</svg>`;
  const tabs = ['results','works'], months = M.months(data), dialog = $('detail-dialog');
  const imageDialog = $('image-dialog'), evidenceImage = $('evidence-image');
  const hasWorkDetails = month => month >= '2026-10';
  const defaultFilters = () => ({search:'',direction:'',trend:'all',cohort:'all'});
  const state = {month:M.defaultMonth(data),tab:'results',detail:null,filters:defaultFilters(),limit:25,engine:'yandex'};
  let view = null, report = null, positionColumns = null, renderedMonth = null, currentDetail = null, lastOpener = null;
  let imageOpener = null, pressedBackdrop = false;
  let unbindMonthly = null;
  const imageTrigger = title => ` data-image-title="${esc(title)}" aria-haspopup="dialog" aria-controls="image-dialog"`;
  function linkHTML(item) {
    const href = M.safeHref(item.url);
    if (!href) return esc(item.label || 'Ссылка недоступна');
    const label = item.label || item.url;
    const preview = M.safeImageHref(href) ? imageTrigger(label) : '';
    return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer"${preview}>${esc(label)}${icon(preview ? 'zoom' : 'external')}</a>`;
  }
  function readRoute() {
    const url = new URL(location.href), month = url.searchParams.get('month'), tab = url.hash.slice(1);
    return {month:months.includes(month) ? month : M.defaultMonth(data), tab:tabs.includes(tab) ? tab : 'results', detail:url.searchParams.get('work')};
  }
  function routeURL() {
    const url = new URL(location.href);
    url.searchParams.set('month',state.month); url.searchParams.delete('task');
    if (state.detail) url.searchParams.set('work',state.detail); else url.searchParams.delete('work');
    url.hash = state.tab; return url;
  }
  function navigate(changes, {replace = false, focusTab = false} = {}) {
    if (changes.month && changes.month !== state.month) { state.filters = defaultFilters(); state.limit = 25; }
    Object.assign(state, changes);
    if (state.detail && (state.tab !== 'works' || !hasWorkDetails(state.month) || !M.getReport(data,state.month)?.works.some(w => w.id === state.detail))) state.detail = null;
    try { history[replace ? 'replaceState' : 'pushState'](null,'',routeURL()); } catch (_) {}
    render(); if (focusTab) $('tab-' + state.tab).focus({preventScroll:true});
  }
  function pendingHTML(kind) {
    const heading = kind === 'works' ? 'Работы за этот месяц ещё не добавлены' : 'Позиции за этот месяц ещё не добавлены';
    const text = kind === 'works' ? 'Будем добавлять выполненные работы по мере готовности. Итоги месяца появятся после его завершения.' : 'Здесь появятся сохранённые замеры Яндекса и Google с фактическими датами проверки.';
    return `<div class="empty-state surface"><div class="empty-symbol">${icon(kind === 'works' ? 'work' : 'chart')}</div><div><h2>${heading}</h2><p>${text}</p></div></div>`;
  }
  function kpiHTML(engine, top, compact = false) {
    if (report.archive) {
      const metric = report.archive.kpis[engine]['top' + top];
      const before = metric.before.replace(/^Было:\s*/i,'').trim(), after = metric.after.replace(/^Стало:\s*/i,'').trim();
      return `<div class="engine-kpi-metric"><h4>Топ-${top}</h4><div class="kpi-values"><div><span class="kpi-period">Было</span><span class="number before">${esc(before)}</span></div>${icon('arrow','kpi-arrow')}<div><span class="kpi-period">Стало</span><span class="number neutral">${esc(after)}</span></div></div><p class="kpi-count archive-change">${esc(metric.change)}</p></div>`;
    }
    const stats = view?.stats[engine], metric = stats?.['top' + top];
    if (!stats?.total) return `<div class="engine-kpi-metric"><h4>Топ-${top}</h4><p class="no-metric">Нет данных</p></div>`;
    const after = metric.after / stats.total * 100, before = metric.before === null ? null : metric.before / stats.total * 100;
    const trend = before === null || after === before ? 'neutral' : after > before ? 'positive' : 'negative';
    if (compact) {
      const when = role => dateLabel(M.snapshotDate(view[role],engine)).slice(0,5);
      const change = metric.after - (metric.before ?? metric.after);
      const previous = before === null ? '' : `<div><span class="kpi-period">${when('before')}</span><span class="number before">${number(metric.before)}</span></div>${icon('arrow','kpi-arrow')}`;
      return `<div class="engine-kpi-metric"><h4>Топ-${top}</h4><div class="kpi-values">${previous}<div><span class="kpi-period">${when('after')}</span><span class="number">${number(metric.after)}</span></div>${change ? `<span class="rank-summary-change ${trend}">${change > 0 ? '+' : '−'}${number(Math.abs(change))}</span>` : ''}</div><p class="kpi-count">${number(after)}% запросов</p></div>`;
    }
    return `<div class="engine-kpi-metric"><h4>Топ-${top}</h4><div class="kpi-values">${before === null ? '' : `<div><span class="kpi-period">Было</span><span class="number before">${number(metric.before)}</span></div>${icon('arrow','kpi-arrow')}`}<div>${before === null ? '' : '<span class="kpi-period">Стало</span>'}<span class="number ${trend}">${number(metric.after)}</span></div></div><p class="kpi-count">из ${number(stats.total)} запросов · ${number(after)}%</p></div>`;
  }
  function engineKpisHTML(compact = false) {
    return `<div class="engine-kpi-grid">${M.ENGINES.map(engine => `<section class="engine-kpi-card surface engine-${engine}" aria-labelledby="kpi-heading-${engine}"><h3 class="searcher-name" id="kpi-heading-${engine}">${engine === 'yandex' ? 'Яндекс' : 'Google'}</h3><div class="engine-kpi-metrics">${[10,3].map(top => kpiHTML(engine,top,compact)).join('')}</div></section>`).join('')}</div>`;
  }
  function engineLabelHTML(engine, styled) {
    const name = engine === 'yandex' ? 'Яндекс' : 'Google';
    return styled ? `<span class="engine-label engine-label-${engine}">${name}</span>` : name;
  }
  function rankOverviewHTML() {
    const headings = M.ENGINES.map(engine => `<th scope="col" class="rank-overview-engine">${engineLabelHTML(engine,true)}</th>`).join('');
    const rows = [10,3].map(top => {
      const cells = M.ENGINES.map(engine => {
        const stats = view.stats[engine];
        if (!stats.total) return '<td><span class="rank-overview-unavailable">Нет данных</span></td>';
        const {before,after} = stats['top' + top];
        const share = after / stats.total * 100;
        const change = before === null ? 0 : after - before;
        const difference = change ? `<span class="rank-summary-change ${change > 0 ? 'positive' : 'negative'}"><span class="sr-only">Изменение </span>${change > 0 ? '+' : '−'}${number(Math.abs(change))}</span>` : '';
        return `<td>
          <div class="rank-overview-value"><strong>${number(after)}</strong>${difference}</div>
          <div class="rank-overview-detail">${before === null ? '' : `<span>было ${number(before)}</span>`}<span class="rank-overview-percent"><span class="sr-only">Доля запросов </span>${number(share)}%</span></div>
          <div class="rank-overview-track" aria-hidden="true"><span style="width:${share}%"></span></div>
        </td>`;
      }).join('');
      return `<tr class="rank-overview-top-${top}"><th scope="row">Топ-${top}</th>${cells}</tr>`;
    }).join('');
    return `<section class="rank-overview surface" aria-labelledby="rank-overview-title">
      <div class="rank-overview-header">
        <h3 id="rank-overview-title">Запросы в топе</h3>
        <button type="button" class="results-jump" id="jump-to-positions">К позициям ${icon('down')}</button>
      </div>
      <table class="rank-overview-table" aria-labelledby="rank-overview-title">
        <thead><tr><th scope="col"><span class="sr-only">Группа позиций</span></th>${headings}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`;
  }
  function rankCharts() {
    const archive = report.archive;
    if (!archive && !view) return '';
    const percent = text => Number.parseFloat(text.replace(/^.*?:\s*/,'').replace(',','.'));
    const stats = archive ? Object.fromEntries(M.ENGINES.map(engine => [engine, Object.fromEntries([3,10].map(top => ['top' + top, {
      before:percent(archive.kpis[engine]['top' + top].before), after:percent(archive.kpis[engine]['top' + top].after)
    }]))])) : view.stats;
    const max = Math.max(1, ...Object.values(stats).flatMap(s => [s.top3.before,s.top3.after,s.top10.before,s.top10.after].filter(Number.isFinite)));
    return `<div class="charts-grid">${M.ENGINES.map(engine => {
      const s = stats[engine], comparable = archive || s.comparable;
      if (!archive && !s.total) return '';
      const bars = [3,10].map(top => `<div class="rank-bar-group">${['before','after'].map(side => {
        const value = s['top' + top][side];
        return Number.isFinite(value) ? `<div class="rank-bar ${side}" style="height:${value / max * 104}px"><span>${number(value)}${archive ? '%' : ''}</span></div>` : '';
      }).join('')}<strong>Топ-${top}</strong></div>`).join('');
      const name = engine === 'yandex' ? 'Яндекс' : 'Google';
      return `<section class="ranking-chart surface" aria-label="${name}: ${archive ? 'доли запросов по архивной сводке' : 'количество запросов'}"><h3>${name}</h3>${archive ? '<p class="archive-chart-note">Доли запросов по сводке архивного отчёта</p>' : ''}<div class="rank-bars">${bars}</div><div class="chart-legend">${comparable ? `<span><i class="before-key"></i>Было${archive ? '' : ' · ' + dateLabel(view.before.date)}</span>` : ''}<span><i></i>${comparable ? 'Стало' : 'Сейчас'}${archive ? '' : ' · ' + dateLabel(view.after.date)}</span></div></section>`;
    }).join('')}</div>`;
  }
  function weeklyTrafficChart(weekly, period) {
    const last = weekly.length - 1, forecastIndex = weekly.findIndex(week => week.estimated);
    const actualLength = forecastIndex < 0 ? weekly.length : forecastIndex;
    const maximum = Math.max(1,...weekly.map(week => week.visits));
    const magnitude = 10 ** Math.floor(Math.log10(maximum / 4));
    const step = Math.max(1,[1,2,5,10].find(n => n * magnitude >= maximum / 4) * magnitude);
    const axisMax = Math.ceil(maximum / step) * step;
    const lowIndex = weekly.slice(0,actualLength).findIndex(week => week.visits < maximum / 5);
    const chart = (variant,width,height,left,tickCount) => {
      const right = width - 16, top = 21, bottom = height - 27;
      const x = i => left + i / Math.max(1,last) * (right - left);
      const y = value => bottom - value / axisMax * (bottom - top);
      const points = (weeks,offset = 0) => weeks.map((w,i) => `${x(i + offset)},${y(w.visits)}`).join(' ');
      const actual = points(weekly.slice(0,actualLength));
      const estimate = forecastIndex < 0 ? '' : points(weekly.slice(Math.max(0,forecastIndex - 1)),Math.max(0,forecastIndex - 1));
      const area = actualLength > 1 ? `<polygon class="weekly-traffic-area" points="${left},${bottom} ${actual} ${x(actualLength-1)},${bottom}"/>` : '';
      const grid = Array.from({length:axisMax / step + 1},(_,i) => {
        const level = i * step;
        return `<line class="traffic-grid-line" x1="${left}" y1="${y(level)}" x2="${right}" y2="${y(level)}"/><text x="${left-8}" y="${y(level)+4}" text-anchor="end">${number(level)}</text>`;
      }).join('');
      const indexes = [...new Set(Array.from({length:tickCount},(_,i) => Math.round(i / (tickCount-1) * last)))];
      const ticks = indexes.map(i => `<text x="${x(i)}" y="${height-7}" text-anchor="${i===0?'start':i===last?'end':'middle'}">${dateLabel(weekly[i].from).slice(0,5)}</text>`).join('');
      const marks = weekly.map((w,i) => `<circle class="weekly-traffic-point${w.estimated?' estimated':''}" cx="${x(i)}" cy="${y(w.visits)}" r="${w.estimated?'4.2':'2.9'}"><title>${period(w)} · ${w.estimated ? `прогноз ${number(w.visits)}, получено ${number(w.observed)}` : number(w.visits)} виз.</title></circle>`).join('');
      const values = [...new Set([lowIndex,last])].filter(i => i >= 0).map(i => {
        const {visits,estimated} = weekly[i];
        const above = estimated && i ? Math.max(visits,weekly[i-1].visits) : visits;
        return `<text class="weekly-traffic-label${estimated?' estimated':''}" x="${x(i)}" y="${y(above)-9}" text-anchor="${i===last?'end':'middle'}">${estimated?'≈':''}${number(visits)}</text>`;
      }).join('');
      return `<svg class="traffic-chart traffic-chart-${variant}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="weekly-chart-title-${variant}"><title id="weekly-chart-title-${variant}">Визиты из поиска по неделям с ${period({from:weekly[0].from,to:weekly[last].to})}${estimate?' с прогнозом на конец периода':''}</title>${grid}${area}<polyline class="traffic-line weekly-traffic-line" points="${actual}"/>${estimate?`<polyline class="traffic-line weekly-traffic-estimate" points="${estimate}"/>`:''}${marks}${values}${ticks}</svg>`;
    };
    const legend = `<div class="traffic-legend"><span><i class="traffic-key traffic-key-weekly" aria-hidden="true"></i>Факт</span>${forecastIndex >= 0 ? '<span><i class="traffic-key traffic-key-forecast" aria-hidden="true"></i>Прогноз</span>' : ''}</div>`;
    return `<div class="weekly-traffic"><div class="weekly-traffic-heading"><h4>Визиты из поиска по неделям</h4>${legend}</div>${chart('desktop',1160,248,46,6)}${chart('mobile',332,200,33,4)}</div>`;
  }
  function trafficSummaryHTML(traffic, period) {
    const {visits,previousVisits,engines,weekly = [],forecast,downloads = []} = traffic;
    const delta = visits - previousVisits;
    const percent = previousVisits > 0 ? Math.round(Math.abs(delta / previousVisits) * 1000) / 10 : null;
    const direction = delta > 0 ? 'positive' : delta < 0 ? 'negative' : 'neutral';
    const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
    const noun = {one:'визит',few:'визита',many:'визитов'}[new Intl.PluralRules('ru').select(visits)] || 'визитов';
    const channelMetrics = Object.entries(engines || {}).map(([key,channel]) => `<span>${key==='yandex'?'Яндекс':'Google'} <b>${number(channel.current)}</b><small>было ${number(channel.previous)}</small></span>`);
    const projectedDays = (forecast?.days || []).map(day => {
      const standalone = !weekly.some(week => day.date >= week.from && day.date <= week.to);
      return `<span><time datetime="${esc(day.date)}">${dateLabel(day.date).slice(0,5)}</time> <b>≈${number(day.visits)}</b>${standalone ? ' <small>отдельный день</small>' : ''}</span>`;
    });
    const history = weekly.length ? weeklyTrafficChart(weekly,period) : '';
    return `<section class="traffic-section traffic-overview surface" aria-labelledby="traffic-overview-heading">
      <div class="traffic-summary"><div><h3 id="traffic-overview-heading">Поисковый трафик</h3><p class="traffic-summary-period">${period(traffic.period)}${traffic.period?' · четыре полные недели':''}</p></div><div class="traffic-summary-count"><strong>${number(visits)}</strong><span>${noun}</span>${percent === null ? '' : `<span class="traffic-summary-change ${direction}">${sign}${number(percent)}%</span>`}</div>${Number.isFinite(previousVisits) ? `<p class="traffic-summary-before">Было ${number(previousVisits)} за ${period(traffic.comparisonPeriod)}${delta ? ` · ${sign}${number(Math.abs(delta))} визитов` : ''}</p>` : ''}</div>
      ${channelMetrics.length ? `<div class="traffic-channel-totals">${channelMetrics.join('')}</div>` : ''}${history}
      ${projectedDays.length ? `<div class="traffic-projection"><span>Прогноз по дням, визиты</span>${projectedDays.join('')}</div>` : ''}
      <div class="traffic-summary-footer"><span>${esc(traffic.sourceLabel || 'Яндекс Метрика')}</span>${downloads.map(linkHTML).join('')}</div>
    </section>`;
  }
  function trafficHTML() {
    if (!report.traffic) return '';
    const t = report.traffic, period = value => value ? `${dateLabel(value.from).slice(0,5)}–${dateLabel(value.to).slice(0,5)}` : '';
    if (!report.archive && !report.classicLayout && report.month >= '2026-11') return trafficSummaryHTML(t,period);
    const totalOnly = report.classicLayout && report.month >= '2026-12';
    const plurals = new Intl.PluralRules('ru');
    const noun = count => ({one:'визит',few:'визита',many:'визитов'}[plurals.select(count)] || 'визитов');
    const cards = [{label:report.classicLayout?'Все поисковики':'Поисковый трафик',current:t.visits,previous:t.previousVisits},
      ...[['google','Google'],['yandex','Яндекс']].filter(([key]) => t.engines?.[key]).map(([key,label]) => ({label,...t.engines[key]}))];
    const delta = (current,previous) => {
      if (!Number.isFinite(previous)) return '';
      const percent = previous > 0 ? (current - previous) / previous * 100 : null, trend = current > previous ? 'positive' : current < previous ? 'negative' : 'neutral';
      return `<p class="traffic-change ${trend}">${percent === null ? 'Нет базы для процента' : `${percent > 0 ? '+' : ''}${number(percent)}%`}<span>было ${number(previous)}</span></p>`;
    };
    const weekly = t.weekly || [];
    let chart = '';
    if (weekly.length) {
      const maximum = Math.max(1,...weekly.map(w => w.visits)), axisMax = Math.ceil(maximum / 20) * 20;
      const series = [['visits','Все поисковики']];
      if (!totalOnly) series.push(['google','Google'],['yandex','Яндекс']);
      const coverage = period({from:weekly[0].from,to:weekly.at(-1).to});
      const description = totalOnly ? 'Общее число визитов из поиска за каждую полную неделю.' : 'Количество визитов из всех поисковиков, Google и Яндекса.';
      const chartSVG = (variant,width,height,left) => {
        const right = 12, top = 20, bottom = 34, plotWidth = width - left - right, plotHeight = height - top - bottom;
        const x = i => left + i / Math.max(1,weekly.length - 1) * plotWidth, y = value => top + plotHeight - value / axisMax * plotHeight;
        const grid = [0,.5,1].map(ratio => `<line x1="${left}" y1="${y(axisMax * ratio)}" x2="${width - right}" y2="${y(axisMax * ratio)}" class="traffic-grid-line"/><text x="${left - 8}" y="${y(axisMax * ratio) + 4}" text-anchor="end">${number(axisMax * ratio)}</text>`).join('');
        const lines = series.map(([key,label]) => {
          const points = weekly.map((week,i) => `${x(i)},${y(week[key])}`).join(' ');
          const marks = weekly.map((week,i) => {
            const value = week[key];
            return `<circle class="traffic-point traffic-point-${key}" cx="${x(i)}" cy="${y(value)}" r="2.6"><title>${esc(label)} · ${period(week)}: ${number(value)} ${noun(value)}</title></circle>`;
          }).join('');
          return `<polyline class="traffic-line traffic-line-${key}" points="${points}"/>${marks}`;
        }).join('');
        const labels = [...new Set([0,Math.floor((weekly.length - 1) / 3),Math.floor((weekly.length - 1) * 2 / 3),weekly.length - 1])].map(i => `<text x="${x(i)}" y="${height - 9}" text-anchor="${i === 0 ? 'start' : i === weekly.length - 1 ? 'end' : 'middle'}">${dateLabel(weekly[i].from).slice(0,5)}</text>`).join('');
        return `<svg class="traffic-chart traffic-chart-${variant}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="traffic-chart-title-${variant} traffic-chart-description-${variant}"><title id="traffic-chart-title-${variant}">Поисковый трафик по неделям · ${coverage}</title><desc id="traffic-chart-description-${variant}">${description}</desc>${grid}${lines}${labels}</svg>`;
      };
      const caption = totalOnly ? '' : `<p class="traffic-chart-period">${coverage} · визиты</p>`;
      const legend = totalOnly ? '' : `<div class="traffic-legend">${series.map(([key,label]) => `<span><i class="traffic-key traffic-key-${key}"></i>${label}</span>`).join('')}</div>`;
      chart = `<div class="traffic-history"><h3>Поисковый трафик по неделям</h3>${caption}${chartSVG('desktop',780,240,42)}${chartSVG('mobile',320,210,38)}${legend}</div>`;
    }
    return `<section class="traffic-section surface" aria-label="Поисковый трафик"><div class="section-heading"><h2>Поисковый трафик</h2></div>
      ${!totalOnly && t.period ? `<p class="traffic-period">${period(t.period)}${t.comparisonPeriod ? ` по сравнению с ${period(t.comparisonPeriod)}` : ''}</p>` : ''}
      <div class="traffic-kpis">${cards.map(card => `<div class="traffic-metric"><h3>${esc(card.label)}</h3><p class="traffic-value">${number(card.current)}<span>${noun(card.current)}</span></p>${delta(card.current,card.previous)}</div>`).join('')}</div>
      ${chart}${report.classicLayout && !totalOnly?'<p class="traffic-summary-source">Яндекс Метрика</p>':''}</section>`;
  }
  function rankCell(value, archive = false, observation = {}) {
    if (observation.status === 'error') return '<span class="rank-missing rank-error" title="Проверка не завершилась. Это не потеря позиции.">Ошибка замера</span>';
    if (archive && (value === undefined || value === null || value === '')) return '<span class="rank-missing">Нет замера</span>';
    if (value === undefined) return '<span class="rank-value rank-missing" data-rank-status="missing" aria-label="Нет замера; условное обозначение 101" title="Нет замера; 101 — условное обозначение">101</span>';
    if (value === null) {
      const label = observation.depth ? `Сайт не найден в первых ${observation.depth} результатах` : 'Сайт не найден в результатах проверки';
      return `<span class="rank-value rank-out" data-rank-status="not_found" aria-label="${label}; условное обозначение 101" title="${label}; 101 — условное обозначение">101</span>`;
    }
    const numeric = Number(value), band = numeric > 0 && numeric <= 3 ? 'top3' : numeric <= 10 && numeric > 0 ? 'top10' : numeric <= 30 && numeric > 0 ? 'top30' : 'other';
    return `<span class="rank-value rank-${band}">${archive ? esc(value) : number(value)}</span>`;
  }
  function deltaHTML(change) {
    const labels = {appeared:'Появился',lost:'За пределами',same:'Без изменений',no_data:'Не сравниваем',new:'Новый запрос'};
    if (['up','down'].includes(change.kind)) return `<span class="delta ${change.kind === 'up' ? 'positive' : 'negative'}" aria-label="${change.kind === 'up' ? 'Рост' : 'Снижение'} на ${change.amount}">${icon(change.kind)}${number(change.amount)}</span>`;
    return `<span class="delta ${change.kind === 'appeared' ? 'positive' : change.kind === 'lost' ? 'negative' : 'neutral'}">${labels[change.kind]}</span>`;
  }
  function topShareText(share) {
    return share.percent === null ? '—' : `${number(share.percent)}%`;
  }
  function topShareLabel(share) {
    return share.percent === null ? 'Нет замеров для расчёта' : `${number(share.count)} из ${number(share.total)} запросов в топ-10`;
  }
  function usesMonthlyLayout() {
    return Boolean(report.monthlyLayout);
  }
  const MonthlyOverview = (()=>{
    const fmt=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:0});
    const marks={
      calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M7 3v4m10-4v4"/>',
      right:'<path d="M3 12h17m-6-6 6 6-6 6"/>',
      search:'<circle cx="10" cy="10" r="6.7"/><path d="m15 15 6 6"/>'
    };
    const ico=k=>`<svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24">${marks[k]}</svg>`;
    const engines={google:'Google',yandex:'Яндекс'};
    const noun = new Intl.PluralRules('ru');
    const visitsWord = n => ({one:'визит',few:'визита',many:'визитов'}[noun.select(n)] || 'визитов');
    const queryCount = n => n+' '+({one:'запрос',few:'запроса'}[noun.select(n)] || 'запросов');

    function copy(lines=[], highlights=[]) {
      // Split the original text before escaping it so highlights cannot insert markup.
      const phrases=[...highlights].filter(Boolean).sort((a,b)=>b.length-a.length);
      return lines.map(text=>{
        let rest=text, html='';
        while (rest) {
          let next=rest.length, match='';
          for (const phrase of phrases) {
            const i=rest.indexOf(phrase);
            if (i>=0 && i<next) {next=i;match=phrase;}
          }
          html+=esc(rest.slice(0,next));
          if (match) html+='<strong>'+esc(match)+'</strong>';
          rest=rest.slice(next+match.length);
        }
        return `<p class="editorial-copy">${html}</p>`;
      }).join('');
    }

    const nameDate=(iso,year=false)=>new Intl.DateTimeFormat('ru-RU',{
      day:'numeric',month:'long',...(year?{year:'numeric'}:{}),timeZone:'UTC'
    }).format(new Date(iso+'T12:00:00Z'));
    function dateRange({from,to},year=false) {
      if (from===to) return nameDate(to,year);
      const crossYear=from.slice(0,4)!==to.slice(0,4);
      const start=from.slice(0,7)===to.slice(0,7) ? Number(from.slice(-2)) : nameDate(from,crossYear);
      return start+'–'+nameDate(to,year||crossYear);
    }
    function ranks(view) {
      return Object.entries(engines).map(([k,name])=>{
        const summary=view.stats[k];
        const cells=[10,3].map(n=>{
          const pair=summary['top'+n], valid=summary.total>0;
          const share=valid ? 100*pair.after/summary.total : 0;
          const compare=summary.comparable && pair.before!=null;
          const delta=compare ? pair.after-pair.before : null;
          const difference=compare ? `<span class="${delta>0?'up':delta<0?'down':''}">${delta>0?'+':''}${delta}</span>` : '';
          const previous=compare ? `<span aria-label="${M.monthLabel(view.before.date.slice(0,7))}, ${pair.before}">${pair.before}</span>${ico('right')}` : '';
          return `<div class="placement">
            <div class="pair-label"><span>Топ-${n}</span>${difference}</div>
            <div class="pair-values">${previous}<b aria-label="${M.monthLabel(view.after.date.slice(0,7))}, ${valid?pair.after:'нет замера'}">${valid?pair.after:'—'}</b></div>
            <div class="share-row"><span class="share-track"><i style="width:${share}%"></i></span><span title="${valid?pair.after+' из '+queryCount(summary.total):'Нет замера'}">${valid?fmt(share)+'%':'—'}</span></div>
          </div>`;
        }).join('');
        return `<section class="engine-pair ${k}"><h3>${name}</h3><div class="pair-grid">${cells}</div></section>`;
      }).join('');
    }
    function comparison(view, best) {
      const after=view.after.date.slice(0,7), before=view.before?.date.slice(0,7);
      const showYear=Boolean(before && before.slice(0,4)!==after.slice(0,4));
      const compare=before && M.ENGINES.some(k=>view.stats[k].comparable);
      const old=compare ? M.monthLabel(before,showYear)+' '+ico('right')+' ' : '';
      const days=M.ENGINES.map(k=>M.snapshotDate(view.after,k));
      const caption=days[0]===days[1]
        ? (best?'Лучшие позиции за ':'Замер ')+nameDate(days[0])
        : (best?'Лучшие позиции · ':'')+M.ENGINES.map((k,i)=>engines[k]+' — '+nameDate(days[i])).join(' · ');
      return `<div class="comp">
        <div class="comp-head"><span>Позиции в поиске</span><span>${old}${M.monthLabel(after,showYear)}</span></div>
        ${ranks(view)}
        <div class="sample">${caption} · ${queryCount(view.after.rows.length)}</div>
      </div>`;
    }
    function periodsFor(traffic) {
      if (!traffic) return [];
      const toPeriod=(range,visits,role)=>({...range,visits,
        google:traffic.engines.google[role],yandex:traffic.engines.yandex[role]});
      return [{
        previous:toPeriod(traffic.comparisonPeriod,traffic.previousVisits,'previous'),
        current:toPeriod(traffic.period,traffic.visits,'current')
      },traffic.afterOutage || traffic.additionalPeriod].filter(Boolean);
    }
    function visitCards({current, previous}) {
      return ['visits','google','yandex'].map(k=>{
        const value=current[k], prev=previous[k];
        const change=prev ? Math.round(100*(value-prev)/prev) : null;
        const delta=change===null ? '' : `<span class="${change>0?'up':change<0?'down':''}">${change>0?'+':change<0?'−':''}${Math.abs(change)}%</span>`;
        return `<div class="visits-source"><h3>${engines[k]||'Все поисковики'}</h3>
          <div class="visits-sum"><b>${value}</b><small>${visitsWord(value)}</small>${delta}</div>
          <div class="prior-visits">${prev} за ${dateRange(previous)}</div></div>`;
      }).join('');
    }
    function volume(traffic,notes) {
      if (!traffic && !notes) return '';
      const periods=periodsFor(traffic);
      const ranges=periods.length>1
        ? `<div class="ranges" role="group" aria-label="Период сравнения с предыдущим месяцем">${periods.map(({current},i)=>`<button type="button" data-range="${i}" aria-pressed="${i===0}" aria-controls="visits-metrics">${dateRange(current)}</button>`).join('')}</div>`
        : periods.length ? `<span class="selected-period">${dateRange(periods[0].current)}</span>` : '';
      const graph=traffic?.weekly?.length ? `<figure class="traffic-figure"><figcaption>Поисковый трафик по неделям</figcaption>
        <div class="chart-area"><div class="week-canvas"></div><div class="week-tip" hidden></div></div></figure>` : '';
      return `<section class="paper volume">
        <div class="volume-heading"><h2>Поисковый трафик</h2>${ranges}</div>
        ${periods.length?`<div class="visits-metrics" id="visits-metrics" aria-live="polite">${visitCards(periods[0])}</div>`:''}
        ${graph||notes?`<div class="traffic-reading${graph&&notes?'':' single'}">${graph}${notes?`<div class="interpretation">${notes}</div>`:''}</div>`:''}
      </section>`;
    }
    function render(report,view,queries) {
      const paragraphs=items=>copy(items,report.highlights);
      const story=paragraphs(report.intro), works=paragraphs(report.worksIntro);
      const positions=view?comparison(view,report.bestPositions):'';
      return `<div class="monthly-view">
        <div class="report-line"><h2>Результаты за ${M.monthLabel(report.month).toLowerCase()}</h2></div>
        ${story||positions?`<section class="paper review${story&&positions?'':' single'}" aria-label="Позиции в поисковых системах">
          ${story?`<div class="story">${story}</div>`:''}${positions}
        </section>`:''}
        ${volume(report.traffic,paragraphs(report.trafficIntro))}
        ${works?`<section class="paper delivered"><div>${works}</div>${report.works.length?`<button type="button" id="work-link">Работы${ico('right')}</button>`:''}</section>`:''}
        ${report.conclusions?.length?`<section class="paper">${paragraphs(report.conclusions)}</section>`:''}
        ${queries}
      </div>`;
    }
    function chart(container,{weekly,events=[]}) {
      const crossYear=weekly[0].from.slice(0,4)!==weekly.at(-1).to.slice(0,4);
      const canvas=container.querySelector('.week-canvas'),tip=container.querySelector('.week-tip');
      const label=w=>dateRange(w,crossYear)+' · '+w.visits+' '+visitsWord(w.visits);
      const maximum=Math.max(...weekly.map(w=>w.visits));
      const step=Math.max(45, Math.ceil(maximum/20)*5);
      const markers=events.map(event=>({...event,index:weekly.findIndex(w=>event.from<=w.to && event.to>=w.from)}))
        .filter(e=>e.index>=0);
      const description=markers.map(e=>esc(e.label)+' '+dateRange(e,crossYear)+'.').join(' ');
      let active=-1,points=[],width=0,limit=weekly.length-1;
      function highlight(i){
        if(i===active||!points[i])return;
        reset();
        active=i;
        const p=points[i],point=canvas.querySelector('[data-i="'+i+'"]');
        point.classList.add('lit');tip.textContent=label(weekly[i]);tip.hidden=false;
        tip.style.top=Math.max(1,p.y-49)+'px';
        tip.style.left=Math.min(Math.max(0,p.x-tip.offsetWidth/2),width-tip.offsetWidth)+'px';
      }
      function reset(){
        canvas.querySelector('.lit')?.classList.remove('lit');active=-1;tip.hidden=true;
      }
      function redraw(){
        const w=width=canvas.clientWidth,h=canvas.clientHeight;
        if(!w||!h)return;
        reset();
        const small=w<480,left=small?28:34,right=w-(small?10:15),bottom=h-33,top=18;
        const x=i=>left+(right-left)*i/Math.max(1,limit);
        const y=v=>bottom-(bottom-top)*v/(step*4);
        const axis=[0,step,2*step,3*step,4*step].map(t=>`<line class="rule" x1="${left}" x2="${right}" y1="${y(t)}" y2="${y(t)}"/><text x="${left-9}" y="${y(t)+4}" text-anchor="end">${t}</text>`).join('');
        const months=[];
        weekly.forEach(({from},i)=>{
          const id=from.slice(0,7);
          if (months.at(-1)?.id!==id) months.push({id,index:i});
        });
        // Limit tick density as the timeline grows. Use the year as part of the month key.
        const slots=Math.min(months.length,1+Math.max(1,Math.floor((right-left)/(small?(crossYear?59:39):87))));
        let labelEnd=-Infinity;
        const ticks=Array.from({length:slots},(_,i)=>{
          const bucket=months[Math.round(i*(months.length-1)/Math.max(1,slots-1))];
          const name=M.monthLabel(bucket.id,false);
          const year=crossYear && (i===0 || i===slots-1 || bucket.id.endsWith('-01'));
          const short=small||crossYear;
          const title=(short?name.slice(0,3):name)+(year?' '+bucket.id.slice(2,4):'');
          const last=i===slots-1 && i>0;
          const center=last?right:x(bucket.index);
          const size=title.length*(small?6:8);
          if (i && !last && (center-size/2<labelEnd+3 || center+size/2>right-(small?(crossYear?38:22):(crossYear?54:72))-3)) return '';
          labelEnd=center+(i===0?size:size/2);
          return `<text x="${center}" y="${h-7}" text-anchor="${i===0?'start':last?'end':'middle'}">${title}</text>`;
        }).join('');
        const low=markers.map(event=>{
          const minX=x(event.index),minY=y(weekly[event.index].visits),dy=bottom-(bottom-top)*.28;
          const side=minX-left>=(right-left)/2 ? -1:1, anchor=side<0?'end':'start';
          const band=Math.max(3,Math.min(24,(x(1)-left)*.41));
          return `<rect class="break" x="${minX-band}" width="${band*2}" y="${top}" height="${bottom-top}"/>
            <path class="guide" d="M${minX+side*7} ${minY-6} L${minX+side*31} ${dy+11} h${side*12}"/>
            <text class="dip-tag" x="${minX+side*48}" y="${dy+6}" text-anchor="${anchor}">${esc(event.label)}</text>
            <text class="dip-period" x="${minX+side*48}" y="${dy+22}" text-anchor="${anchor}">${dateRange(event, crossYear && !small)}</text>`;
        }).join('');
        points=weekly.map((d,i)=>({x:x(i),y:y(d.visits)}));
        const path=points.map((p,i)=>(i?'L':'M')+p.x+','+p.y).join(' ');
        const line=`<path class="volume-fill" d="${path} L${right},${bottom} L${left},${bottom} Z"/><path d="${path}" class="volume-line"/>`;
        const dots=points.map((p,i)=>`<g data-i="${i}" class="spot${markers.some(e=>e.index===i)?' low':''}"><circle cx="${p.x}" cy="${p.y}" r="${small?2.4:3.7}"/><title>${label(weekly[i])}</title></g>`).join('');
        const end=points[limit],peak=weekly.findIndex(w=>w.visits===maximum);
        const note=`<text class="end-count" x="${end.x}" y="${Math.max(12,small ? end.y-31 : end.y-11)}" text-anchor="end">${weekly[limit].visits}</text>`+
          (!small && x(limit)-x(peak)>40?`<text class="end-count" text-anchor="middle" x="${x(peak)}" y="${points[peak].y-11}">${weekly[peak].visits}</text>`:'');
        canvas.innerHTML=`<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Визиты из поиска по неделям за ${dateRange({from:weekly[0].from,to:weekly[limit].to},crossYear)}. ${description}"><defs><linearGradient id="wash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6254d6" stop-opacity=".14"/><stop offset="1" stop-color="#6254d6" stop-opacity=".015"/></linearGradient></defs>${axis}${ticks}${line}${low}${dots}${note}</svg>`;
      }
      const pick=e=>{
        const r=canvas.getBoundingClientRect();
        if(points.length===1)return highlight(0);
        if(!points.length)return;
        const pos=Math.round((e.clientX-r.left-points[0].x)/(points[1].x-points[0].x));
        highlight(Math.max(0,Math.min(limit,pos)));
      };
      canvas.tabIndex=0;
      canvas.setAttribute('aria-label','Недельные визиты. Используйте стрелки влево и вправо для выбора недели.');
      tip.setAttribute('role','status');
      canvas.addEventListener('pointermove',pick);
      canvas.addEventListener('click',pick);
      canvas.addEventListener('pointerleave',e=>{if(e.pointerType!=='touch')reset()});
      canvas.addEventListener('blur',reset);
      canvas.addEventListener('keydown',e=>{
        if(e.key==='Escape')reset();
        else if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
          e.preventDefault();
          highlight(e.key==='End'?limit:e.key==='Home'?0:Math.max(0,Math.min(limit,active+(e.key==='ArrowLeft'?-1:1))));
        }
      });
      redraw();
      const obs=new ResizeObserver(redraw);
      obs.observe(canvas);
      return () => obs.disconnect();
    }

    function bind(root,report) {
      document.documentElement.classList.add('monthly-layout');
      const picker=document.querySelector('.month-picker .select-wrap');
      picker.insertAdjacentHTML('afterbegin','<span class="cal">'+ico('calendar')+'</span>');
      const buttons=root.querySelectorAll('[data-range]'), periods=periodsFor(report.traffic);
      for(const button of buttons)button.addEventListener('click',()=>{
        for(const item of buttons)item.setAttribute('aria-pressed',String(item===button));
        root.querySelector('#visits-metrics').innerHTML=visitCards(periods[Number(button.dataset.range)]);
      });
      root.querySelector('#work-link')?.addEventListener('click',()=>{
        navigate({tab:'works',detail:null},{focusTab:true});
        window.scrollTo(0,0);
      });
      const area=root.querySelector('.chart-area');
      const dispose=area && chart(area,report.traffic);
      return ()=>{
        dispose?.();
        document.documentElement.classList.remove('monthly-layout');
        picker.querySelector('.cal')?.remove();
      };
    }
    return {render, bind, searchIcon:ico('search')};
  })();

  function queryTableHTML(dashboard = false) {
    if (!report.archive && !view) return '';
    const archive = report.archive, rows = archive ? archive.rows : view.rows;
    const directions = [...new Set(rows.map(r => r.direction).filter(Boolean))].sort((a,b) => a.localeCompare(b,'ru'));
    positionColumns = Object.fromEntries(M.ENGINES.map(engine => [engine, archive ? archive.dates[engine].map((d,i,dates) => ({...d,key:i,role:i === dates.length - 1 ? 'after' : i === 0 ? 'start' : 'before'})) :
      ['start','before','after'].filter(role => view[role] && (role !== 'start' || M.snapshotDate(view.start,engine) !== M.snapshotDate(view.after,engine))).map(role => ({key:role,role,date:M.snapshotDate(view[role],engine)}))]));
    const counts = Object.fromEntries(M.ENGINES.map(e => [e,positionColumns[e].length]));
    const separateChanges = Boolean(report.calendarEnabled && view?.before);
    const selected = M.filterRows(rows,state.filters,report.rankings?.cohorts,report.directionGroups);
    const heading = engine => positionColumns[engine].map((column,i) => {
      const share = archive ? null : M.topShare(selected,engine,column.key), shareId = `rank-share-${engine}-${column.key}`;
      const metric = archive ? '' : `<span class="rank-header-share"><span class="rank-header-range" aria-hidden="true">1–10</span><span id="${shareId}" class="rank-header-percent" aria-label="${topShareLabel(share)}" title="${topShareLabel(share)}">${topShareText(share)}</span></span>`;
      const month=M.monthLabel(column.date.slice(0,7),false);
      const otherYear=column.date.slice(0,4)!==state.month.slice(0,4);
      const full=report.calendarEnabled ? month+(otherYear?' '+column.date.slice(0,4):'') : dateLabel(column.date);
      const short=report.calendarEnabled ? month.slice(0,3)+(otherYear?' '+column.date.slice(2,4):'') : dateLabel(column.date).slice(0,5);
      const exact=report.calendarEnabled ? new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(column.date+'T12:00:00Z')) : dateLabel(column.date);
      return `<th id="rank-${engine}-${column.key}" scope="col" class="engine-${engine} period-${column.role} ${i === 0 ? 'engine-start' : ''} ${column.role === 'after' ? 'current' : ''}" aria-label="${exact}"${archive ? '' : ` aria-describedby="${shareId}"`}><time datetime="${column.date}" aria-label="${exact}"${report.calendarEnabled?` title="Замер ${exact}"`:''}><span class="rank-date-full">${full}</span><span class="rank-date-short" aria-hidden="true">${short}</span></time>${metric}</th>`;
    }).join('');
    const rankColumns = engine => positionColumns[engine].map(() => `<col class="rank-col engine-${engine}">`).join('')+
      (separateChanges?`<col class="rank-change-col engine-${engine}">`:'');
    const changeHeading = engine => separateChanges ? `<th id="rank-${engine}-change" class="engine-${engine} rank-change-heading" scope="col" title="Изменение позиции к предыдущему месяцу" aria-label="Изменение позиции к предыдущему месяцу"><span class="rank-change-full">Изменение</span><span class="rank-change-short" aria-hidden="true">±</span></th>` : '';
    const columns = dashboard
      ? `<colgroup><col class="query-col"></colgroup>
         ${M.ENGINES.map(engine => `<colgroup class="engine-${engine}">${rankColumns(engine)}</colgroup>`)
           .join('<colgroup class="rank-engine-gap"><col></colgroup>')}`
      : `<colgroup><col class="query-col">${M.ENGINES.map(rankColumns).join('')}</colgroup>`;
    const engineTitles = M.ENGINES.map(engine => `<th id="engine-${engine}" colspan="${counts[engine]+Number(separateChanges)}" scope="colgroup" class="engine-${engine} engine-title engine-start">${engineLabelHTML(engine,dashboard)}</th>`)
      .join(dashboard ? '<td class="rank-engine-gap" rowspan="2" aria-hidden="true"></td>' : '');
    const cohorts = report.rankings?.cohorts || [], downloads = report.rankings?.downloads || [];
    if (report.calendarEnabled) {
      const options = (items,current) => items.map(([value,label]) => `<option value="${esc(value)}"${value===current?' selected':''}>${esc(label)}</option>`).join('');
      const groups=(report.directionGroups || []).map((g,i)=>['section:'+i,g.label]);
      const engines=M.ENGINES.map(e=>`<button type="button" data-engine="${e}" aria-pressed="${state.engine===e}" class="${state.engine===e?'active':''}">${engineLabelHTML(e,true)}</button>`).join('');
      const preset=cohorts.length?`<select id="cohort-filter" aria-label="Выборка запросов">${options([['all','Все '+rows.length+' запросов'],...cohorts.filter(c=>c.id!=='all').map(c=>[c.id,c.label])],state.filters.cohort)}</select>`:'';
      const trend=view.before?`<select id="trend-filter" aria-label="Динамика за месяц">${options([['all','Все изменения'],['up','Рост'],['down','Снижение'],['same','Без изменений']],state.filters.trend)}</select>`:'';
      return `<article class="card panel wide jump" id="positions" aria-labelledby="positions-title">
        <div class="section-head"><h2 id="positions-title" tabindex="-1">Позиции поисковых запросов</h2></div>
        <form class="filterbar" id="query-filters" role="search" aria-label="Фильтры запросов">
          <input id="query-search" type="search" aria-label="Найти запрос" placeholder="Найти запрос…" value="${esc(state.filters.search)}">
          <select id="direction-filter" aria-label="Направление"><option value="">Все направления</option>
            ${groups.length?'<optgroup label="Направления клиники">'+options(groups,state.filters.direction)+'</optgroup>':''}
            <optgroup label="Группы запросов">${options(directions.map(d=>[d,d]),state.filters.direction)}</optgroup></select>
          ${trend}${preset}<button type="reset" id="reset-query-filters">Сбросить</button></form>
        <div class="controls mobile-engine" role="group" aria-label="Поисковик в таблице">${engines}</div>
        <div class="table-scroll" id="positions-wrap" data-engine="${state.engine}" role="region" tabindex="0" aria-label="Позиции запросов">
          <table class="rank-table snapshot-positions engine-blocks"><caption class="sr-only">Позиции запросов за ${esc(M.monthLabel(state.month).toLowerCase())}</caption>
          ${columns}<thead><tr><th id="query-heading" rowspan="2" scope="col">Запрос</th>${engineTitles}</tr><tr>${M.ENGINES.map(e=>heading(e)+changeHeading(e)).join('')}</tr></thead><tbody id="query-rows"></tbody></table></div>
        <p id="query-empty" class="small" hidden>Запросы не найдены. Измените поиск или фильтры.</p>
        <div class="landing-footer"><span class="small" id="query-count" role="status" aria-live="polite"></span><button type="button" class="links-btn" id="show-more">Показать ещё 25 ↓</button></div>
        </article>`;
    }
    const trends = [['all','Все изменения'],['up','Рост'],['down','Снижение'],['same','Без изменений']];
    if (state.month < '2026-11') trends.push(['new','Новые запросы']);
    const compactFilters = usesMonthlyLayout();
    const cohortFilter = !compactFilters && cohorts.length ? `<div class="filter-field cohort"><label for="cohort-filter">Выборка запросов</label><div class="select-wrap"><select id="cohort-filter"><option value="all">Все ${rows.length} запросов</option>${cohorts.filter(c => c.id !== 'all').map(c => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('')}</select>${icon('chevron')}</div></div>` : '';
    const legend = `<div class="rank-legend" aria-label="Обозначения текущих позиций"><span>Текущие позиции:</span><span><i class="rank-key rank-top3" aria-hidden="true"></i>Топ-3</span><span><i class="rank-key rank-top10" aria-hidden="true"></i>4–10</span><span><i class="rank-key rank-top30" aria-hidden="true"></i>11–30</span><span><i class="rank-key rank-other" aria-hidden="true"></i>31 и ниже</span></div>`;
    const filters = `<div class="filter-field search"><label for="query-search">Найти запрос</label>${compactFilters ? MonthlyOverview.searchIcon : ''}<input id="query-search" type="search" placeholder="${compactFilters ? '' : 'Например, '}косметология Сургут" value="${esc(state.filters.search)}"></div>${cohortFilter}
      <div class="filter-field direction"><label for="direction-filter">Направление</label><div class="select-wrap"><select id="direction-filter"><option value="">Все направления</option>${directions.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('')}</select>${icon('chevron')}</div></div>
      ${!compactFilters && !archive && view.before ? `<div class="filter-field trend"><label for="trend-filter">Динамика за месяц</label><div class="select-wrap"><select id="trend-filter">${trends.map(([v,label]) => `<option value="${v}">${label}</option>`).join('')}</select>${icon('chevron')}</div></div>` : ''}`;
    const controls = dashboard
      ? `<form class="table-filters" id="query-filters" role="search" aria-label="Фильтры запросов">${filters}</form>
        <div class="query-tools">${legend}<button type="reset" form="query-filters" id="reset-query-filters" hidden>Сбросить фильтры</button></div>`
      : `<div class="table-filters">${filters}</div>${compactFilters ? '' : legend}`;
    const title = dashboard ? '<h3 id="positions-title" tabindex="-1">Позиции запросов</h3>' : '<h2>Позиции запросов</h2>';
    return `<section class="queries-card surface"${dashboard ? ' aria-labelledby="positions-title"' : ''}>
      <div class="section-heading">${title}${compactFilters ? legend : ''}${downloads.length ? `<div class="ranking-downloads">${downloads.map(linkHTML).join('')}</div>` : ''}</div>
      ${controls}
      <div class="mobile-engine" role="group" aria-label="Поисковик в таблице">${M.ENGINES.map(engine => `<button type="button" data-engine="${engine}" aria-pressed="${state.engine === engine}">${engineLabelHTML(engine,dashboard)}</button>`).join('')}</div>
      ${dashboard ? '' : '<p class="table-scroll-hint">Проведите по таблице влево, чтобы увидеть текущие позиции.</p>'}
      <div class="table-scroll" id="positions-wrap" data-engine="${state.engine}" role="region" tabindex="0" aria-label="Позиции запросов">
        <table class="positions-table snapshot-positions" style="--rank-columns:${counts.yandex + counts.google};--yandex-columns:${counts.yandex};--google-columns:${counts.google}">
          <caption class="sr-only">Позиции запросов за ${esc(M.monthLabel(state.month).toLowerCase())}</caption>
          ${columns}
          <thead><tr><th id="query-heading" rowspan="2" scope="col" class="query-heading">Запрос</th>${engineTitles}</tr><tr>${M.ENGINES.map(heading).join('')}</tr></thead>
          <tbody id="query-rows"></tbody>
        </table>
      </div>
      <p id="query-empty" class="query-empty" hidden>Запросы не найдены. Измените поиск или фильтры.</p>
      <div class="table-footer"><span id="query-count" role="status" aria-live="polite"></span><button type="button" class="button-secondary" id="show-more">Показать ещё 25</button></div>
    </section>`;
  }
  function monthlyChange(change) {
    if (change && ['up','down'].includes(change.kind)) return deltaHTML(change);
    if (change?.kind==='appeared' || change?.kind==='lost') {
      const appeared=change.kind==='appeared';
      const label=appeared?'Появился в проверенной выдаче':'В текущем замере сайт не найден';
      return `<span class="delta ${appeared?'positive':'negative'}" title="${label}" aria-label="${label}"><span class="rank-state-full" aria-hidden="true">${appeared?'Появился':'↓'}</span><span class="rank-state-short" aria-hidden="true">${appeared?'↑':'↓'}</span></span>`;
    }
    const label=change?.kind==='same'?'Без изменений':'Нет сопоставимого замера';
    return `<span class="rank-steady" title="${label}" aria-label="${label}">—</span>`;
  }
  function renderQueries() {
    if (!$('query-rows')) return;
    const archive = report.archive, allRows = archive ? archive.rows : view.rows;
    const filtered = M.filterRows(allRows,state.filters,report.rankings?.cohorts,report.directionGroups), visible = filtered.slice(0,state.limit);
    const dashboard = !archive && !report.classicLayout && (report.calendarEnabled || state.month >= '2026-12');
    const gap = dashboard ? '<td class="rank-engine-gap" aria-hidden="true"></td>' : '';
    for (const engine of M.ENGINES) for (const column of positionColumns[engine]) {
      const element = $(`rank-share-${engine}-${column.key}`);
      if (!element) continue;
      const share = M.topShare(filtered,engine,column.key,{archive:!!archive});
      element.textContent = topShareText(share);
      element.title = topShareLabel(share);
      element.setAttribute('aria-label',topShareLabel(share));
    }
    $('query-rows').innerHTML = visible.map((row,rowIndex) => `<tr><th id="query-${rowIndex}" scope="row" class="query-name">${esc(row.query)}</th>${M.ENGINES.map(engine => positionColumns[engine].map((column,i) => {
      const value = row[engine][column.key], change = !archive && !row.baselineOutside && column.role === 'after' && row[engine].change;
      const showMovement = change && (
        ['up','down','appeared'].includes(change.kind) ||
        (change.kind === 'lost' && !dashboard && !report.classicLayout) ||
        (change.kind === 'new' && state.month < '2026-11')
      );
      const inlineMovement = !report.calendarEnabled && showMovement ? `<span class="rank-movement">${deltaHTML(change)}</span>` : '';
      const changeCell=report.calendarEnabled && view.before && column.role==='after'
        ? `<td headers="query-${rowIndex} engine-${engine} rank-${engine}-change" class="engine-${engine} rank-change-cell"><span class="rank-movement">${monthlyChange(change)}</span></td>` : '';
      const record = row[engine].observations?.[column.role];
      return `<td headers="query-${rowIndex} engine-${engine} rank-${engine}-${column.key}" class="engine-${engine} period-${column.role} ${i === 0 ? 'engine-start' : ''} ${column.role === 'after' ? 'current' : ''}">${rankCell(value,!!archive,record)}${inlineMovement}</td>${changeCell}`;
    }).join('')).join(gap)}</tr>`).join('');
    $('positions-wrap').hidden = filtered.length === 0; $('query-empty').hidden = filtered.length !== 0;
    $('query-count').textContent = `Показано: ${visible.length} из ${filtered.length}${filtered.length === allRows.length ? '' : ` · всего ${allRows.length} запросов`}`; $('show-more').hidden = state.limit >= filtered.length;
    const reset = $('reset-query-filters');
    if (reset) {
      const {search,direction,trend,cohort} = state.filters;
      reset.hidden = !report.calendarEnabled && !search && !direction && trend === 'all' && cohort === 'all';
    }
  }
  function resultsHTML() {
    view = M.rankingsView(report.rankings);
    if (usesMonthlyLayout()) return MonthlyOverview.render(report,view,view ? queryTableHTML() : pendingHTML('results'));
    if (report.calendarEnabled) {
      const editorial = [...report.intro,...report.conclusions].map(detailParagraphsHTML).join('');
      return window.MonthlyReport.render(report,view,view ? queryTableHTML(true) : pendingHTML('results'),editorial);
    }
    const introBody = report.intro.map(report.archive ? paragraphsHTML : detailParagraphsHTML).join('');
    let intro = introBody && !report.archive ? `<div class="results-intro">${introBody}</div>` : introBody;
    if (report.conclusions.length) intro += '<p class="archive-conclusion-title">Выводы</p>' + report.conclusions.map(paragraphsHTML).join('');
    const heading = `<div class="results-heading"><h2>Результаты за ${M.monthLabel(state.month).toLowerCase()}</h2>${intro}</div>`;
    if (report.classicLayout) {
      const positions = view ? engineKpisHTML() + rankCharts() + queryTableHTML() : pendingHTML('results');
      return `<div class="classic-results">${heading}${trafficHTML()}${positions}</div>`;
    }
    if (!report.archive && state.month >= '2026-12') {
      return `<div class="results-dashboard">${heading}${view ? rankOverviewHTML() : ''}${trafficHTML()}${view ? queryTableHTML(true) : pendingHTML('results')}</div>`;
    }
    if (!report.archive && state.month >= '2026-11') {
      return `${heading}<div class="monthly-results">${trafficHTML()}${view ? engineKpisHTML(true) + queryTableHTML() : pendingHTML('results')}</div>`;
    }
    return heading + (report.archive || view ? engineKpisHTML() + rankCharts() + trafficHTML() + queryTableHTML() : trafficHTML() + pendingHTML('results'));
  }
  function worksHTML() {
    if (!report.works.length) return pendingHTML('works');
    const details = hasWorkDetails(state.month);
    return `<div class="works-heading"><h2>Работы за ${M.monthLabel(state.month).toLowerCase()}</h2></div><section class="surface"><table class="works-table${details ? '' : ' without-details'}"><thead><tr><th scope="col">Что сделали</th><th scope="col">Краткое описание</th><th scope="col">Для чего это нужно</th>${details ? '<th scope="col">Подробнее</th>' : ''}</tr></thead><tbody>${report.works.map(work => `<tr><td><h3 class="work-name">${esc(work.title)}</h3></td><td class="work-summary">${esc(work.summary)}</td><td data-label="Для чего это нужно">${work.why ? paragraphsHTML(work.why) : '—'}</td>${details ? `<td><button type="button" class="work-open" data-work="${esc(work.id)}" aria-label="Подробнее: ${esc(work.title)}">Подробнее${icon('arrow')}</button></td>` : ''}</tr>`).join('')}</tbody></table></section>`;
  }
  function tableHTML(item, inline = false) {
    const isUrlMap = item.rows.length > 0 && item.rows.every(row => row.length === 3 && [row[1],row[2]].every(value => typeof value === 'string' && value.startsWith('/')));
    const byPage = inline && item.groupByPage;
    const content = inline ? strongHTML : esc;
    const cellHTML = (value,i) => {
      if (inline && value && typeof value === 'object') return linkHTML(value);
      const text = content(value);
      return isUrlMap && i > 0 ? text.replaceAll('/','/<wbr>').replaceAll('-','-<wbr>') : text;
    };
    let rowGroups = [item.rows];
    if (byPage) {
      const groups = new Map();
      for (const row of item.rows) {
        const url = M.safeHref(row[0].url);
        if (!groups.has(url)) groups.set(url,[]);
        groups.get(url).push(row);
      }
      rowGroups = [...groups.values()];
    }
    const cells = item.columns.slice(byPage ? 1 : 0);
    const bodies = rowGroups.map(rows => {
      const pageHeader = byPage
        ? `<tr role="row"><th class="evidence-page-name" scope="rowgroup" role="rowheader" colspan="${cells.length}">${cellHTML(rows[0][0],0)}</th></tr>`
        : '';
      return `<tbody role="rowgroup">${pageHeader}${rows.map(row => `<tr role="row">${cells.map((column,columnIndex) => {
        const i = byPage ? columnIndex + 1 : columnIndex;
        return `<td data-label="${esc(column)}" role="cell">${cellHTML(row[i],i)}</td>`;
      }).join('')}</tr>`).join('')}</tbody>`;
    }).join('');
    return `<div class="table-scroll" role="region" aria-label="${esc(item.label)}"${isUrlMap ? '' : ' tabindex="0"'}><table class="evidence-table${isUrlMap ? ' evidence-url-map' : ''}${byPage ? ' evidence-by-page' : ''}" role="table"><thead role="rowgroup"><tr role="row">${cells.map(c => `<th scope="col" role="columnheader">${content(c)}</th>`).join('')}</tr></thead>${bodies}</table></div>`;
  }
  function evidenceHTML(item) {
    if (item.type === 'link') return `<p class="detail-resource">${linkHTML(item)}</p>`;
    let body = '';
    const hasImages = item.type === 'comparison' && M.safeImageHref(item.beforeImage) && M.safeImageHref(item.afterImage);
    if (item.type === 'comparison') {
      const sideHTML = (side,label) => `<div><h4>${label}</h4>${item[side] ? `<p>${esc(item[side])}</p>` : ''}${hasImages ? `<figure class="comparison-screenshot"><a href="${esc(item[side + 'Image'])}" target="_blank" rel="noopener noreferrer"${imageTrigger(label)} aria-label="Увеличить снимок «${label}»"><img src="${esc(item[side + 'Image'])}" alt="${esc(item[side + 'Alt'])}" loading="lazy" decoding="async"></a><figcaption>Нажмите на снимок, чтобы увеличить его.</figcaption></figure>` : ''}</div>`;
      body = `<div class="comparison-grid${hasImages ? ' has-images' : ''}">${sideHTML('before','Было')}${sideHTML('after','Стало')}</div>`;
    }
    if (item.type === 'table') body = tableHTML(item);
    return `<details class="evidence-block"${hasImages || item.type === 'table' ? ' open' : ''}><summary>${esc(item.label)}</summary><div class="evidence-content">${body}</div></details>`;
  }
  function sectionHTML(section) {
    return `<section class="detail-section">${section.title?.trim() ? `<h3>${esc(section.title)}</h3>` : ''}${detailParagraphsHTML(section.text)}${section.bullets?.length ? `<ul>${section.bullets.map(b => `<li>${strongHTML(b)}</li>`).join('')}</ul>` : ''}${section.table ? tableHTML({...section.table,label:section.table.label || section.title || 'Таблица'},true) : ''}${detailParagraphsHTML(section.afterText)}${section.links?.length ? `<ul class="detail-links">${section.links.map(l => `<li>${linkHTML(l)}</li>`).join('')}</ul>` : ''}</section>`;
  }
  function renderDetail() {
    const work = state.tab === 'works' && hasWorkDetails(state.month) && report.works.find(w => w.id === state.detail);
    const key = work ? `${state.month}:${work.id}` : null;
    if (key && key === currentDetail && dialog.open) return;
    if (imageDialog?.open) imageDialog.close();
    if (!work) {
      if (dialog.open) { dialog.close(); document.body.classList.remove('dialog-open'); (lastOpener?.isConnected ? lastOpener : $('tab-' + state.tab)).focus({preventScroll:true}); }
      currentDetail = null; return;
    }
    dialog.dataset.reportView = 'works'; $('detail-title').textContent = work.title; $('detail-meta').hidden = true;
    const sections = (work.sections || []).map(sectionHTML).join('');
    const why=report.calendarEnabled && work.why ? '<h3>Для чего это нужно</h3>'+paragraphsHTML(work.why) : '';
    $('detail-body').innerHTML = `<section class="actual-result"><h3>Что сделали</h3>${detailParagraphsHTML(work.result)}${work.resultBullets?.length ? `<ul class="result-bullets">${work.resultBullets.map(b => `<li>${strongHTML(b)}</li>`).join('')}</ul>` : ''}${why}${sections}${(work.evidence || []).map(evidenceHTML).join('')}</section>`;
    if (!dialog.open) { dialog.showModal(); document.body.classList.add('dialog-open'); }
    $('detail-body').scrollTop = 0; $('close-detail').focus({preventScroll:true}); currentDetail = key;
  }
  function render() {
    report = M.getReport(data,state.month); $('report-month').value = state.month;
    if (renderedMonth !== state.month) {
      unbindMonthly?.();
      const modern = Boolean(report.calendarEnabled);
      setReportTheme(modern);
      $('heading-prefix').hidden = modern;
      $('heading-tail').hidden = !modern;
      $('report-client').textContent = modern ? data.project.name : `«${data.project.name}»`;
      $('works-label').textContent = modern && report.plan?.length ? 'Работы и план' : 'Работы';
      $('panel-results').innerHTML = resultsHTML();
      $('panel-works').innerHTML = modern ? window.MonthlyReport.works(report,paragraphsHTML) : worksHTML();
      unbindMonthly = usesMonthlyLayout() ? MonthlyOverview.bind($('panel-results'),report) :
        modern ? window.MonthlyReport.bind($('panel-results'),report.calendar) : null;
      renderedMonth = state.month;
    }
    for (const tab of tabs) {
      const button=$('tab-'+tab), selected=state.tab===tab;
      button.setAttribute('aria-selected',String(selected));
      button.classList.toggle('active',Boolean(report.calendarEnabled && selected));
      button.tabIndex=selected?0:-1; $('panel-'+tab).hidden=!selected;
    }
    $('work-count').hidden = !report.works.length; $('work-count').textContent = report.works.length;
    document.title = `Отчёт по продвижению сайта «${data.project.name}» — ${M.monthLabel(state.month)}`;
    renderQueries(); renderDetail();
  }
  $('report-client').textContent = `«${data.project.name}»`;
  $('site-link').href = M.safeHref(data.project.website); $('site-link').innerHTML = esc(new URL(data.project.website).hostname) + icon('external');
  $('period-label').textContent = `${M.monthLabel(months[0])} — ${M.monthLabel(months.at(-1)).toLowerCase()}`;
  $('report-month').innerHTML = months.map(month => `<option value="${month}">${M.monthLabel(month)}</option>`).join('');
  $('report-month').addEventListener('change',event => { navigate({month:event.target.value,detail:null}); $('announcement').textContent = `Выбран ${M.monthLabel(state.month)}.`; });
  tabs.forEach((tab,index) => {
    $('tab-' + tab).addEventListener('click',() => navigate({tab,detail:null}));
    $('tab-' + tab).addEventListener('keydown',event => {
      if (event.ctrlKey || event.metaKey || event.altKey || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault(); const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      navigate({tab:tabs[next],detail:null},{focusTab:true});
    });
  });
  $('panel-works').addEventListener('click',event => {
    const opener = event.target.closest('button[data-work]');
    if (!opener) return;
    lastOpener = opener;
    navigate({detail:opener.dataset.work});
  });
  document.addEventListener('click',event => {
    const groupLink=event.target.closest('[data-direction-group]');
    if (groupLink) {
      state.filters={...defaultFilters(),direction:'section:'+groupLink.dataset.directionGroup};
      state.limit=25;
      $('query-search').value='';
      if ($('trend-filter')) $('trend-filter').value='all';
      if ($('cohort-filter')) $('cohort-filter').value='all';
      $('direction-filter').value=state.filters.direction;
      renderQueries();
    }
    if (groupLink || event.target.closest('#jump-to-positions')) {
      const title = $('positions-title');
      title.focus({preventScroll:true});
      title.scrollIntoView({block:'start'});
      return;
    }
    const engine = event.target.closest('button[data-engine]');
    if (engine) { state.engine = engine.dataset.engine; $('positions-wrap').dataset.engine = state.engine; document.querySelectorAll('button[data-engine]').forEach(b => {const active=b.dataset.engine===state.engine; b.setAttribute('aria-pressed',String(active)); b.classList.toggle('active',!!report.calendarEnabled && active);}); return; }
    if (event.target.closest('#show-more')) { state.limit += 25; renderQueries(); }
  });
  document.addEventListener('input',event => { if (event.target.id === 'query-search') { state.filters.search = event.target.value; state.limit = 25; renderQueries(); } });
  document.addEventListener('change',event => {
    if (event.target.id === 'direction-filter') state.filters.direction = event.target.value;
    else if (event.target.id === 'trend-filter') state.filters.trend = event.target.value;
    else if (event.target.id === 'cohort-filter') state.filters.cohort = event.target.value; else return;
    state.limit = 25; renderQueries();
  });
  $('panel-results').addEventListener('submit',event => {
    if (event.target.id === 'query-filters') event.preventDefault();
  });
  $('panel-results').addEventListener('reset',event => {
    if (event.target.id !== 'query-filters') return;
    state.filters = defaultFilters();
    state.limit = 25;
    renderQueries();
    $('query-search').focus();
  });
  $('detail-body').addEventListener('click',event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[data-image-title]');
    if (!link || typeof imageDialog?.showModal !== 'function') return;
    const href = M.safeImageHref(link.getAttribute('href'));
    if (!href) return;
    event.preventDefault();
    imageOpener = link;
    $('image-title').textContent = link.dataset.imageTitle;
    evidenceImage.alt = link.querySelector('img')?.alt || link.dataset.imageTitle;
    evidenceImage.src = href;
    imageDialog.showModal();
  });
  $('close-image')?.addEventListener('click',() => imageDialog.close());
  imageDialog?.addEventListener('pointerdown',event => { pressedBackdrop = event.target === imageDialog; });
  imageDialog?.addEventListener('click',event => {
    if (pressedBackdrop && event.target === imageDialog) imageDialog.close();
    pressedBackdrop = false;
  });
  imageDialog?.addEventListener('close',() => {
    if (imageDialog.open) return;
    evidenceImage.removeAttribute('src');
    if (dialog.open && imageOpener?.isConnected) imageOpener.focus({preventScroll:true});
    imageOpener = null;
    pressedBackdrop = false;
  });
  $('close-detail').addEventListener('click',() => navigate({detail:null}));
  dialog.addEventListener('cancel',event => { event.preventDefault(); navigate({detail:null}); });
  dialog.addEventListener('click',event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) navigate({detail:null}); } });
  function restoreRoute() { navigate(readRoute(),{replace:true}); }
  window.addEventListener('popstate',restoreRoute); window.addEventListener('hashchange',restoreRoute);
  navigate(readRoute(),{replace:true});
})();
