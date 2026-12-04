(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./model.js'));
  else root.MonthlyReport = factory(root.ReportModel);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (M) {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number = n => n.toLocaleString('ru-RU',{maximumFractionDigits:1});
  const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + number(Math.abs(n));
  const percentChange = (current,previous) => previous ? (current - previous) / previous * 100 : null;
  const tone = n => n > 0 ? 'gain' : n < 0 ? 'decline' : 'steady';
  const engines = {yandex:'Яндекс',google:'Google',other:'Другие',visits:'Все поисковики'};
  const monthNames = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
  const monthsDative = ['январю','февралю','марту','апрелю','маю','июню','июлю','августу','сентябрю','октябрю','ноябрю','декабрю'];
  const dateText = d => Number(d.slice(8)) + ' ' + monthNames[Number(d.slice(5,7)) - 1];
  const shortDate = d => d.slice(8) + '.' + d.slice(5,7);
  const periodName = p => p.from === p.to ? dateText(p.to) : Number(p.from.slice(8)) + '–' + dateText(p.to);
  const shortMonth = p => new Intl.DateTimeFormat('ru-RU',{month:'short'}).format(new Date(p.from+'T12:00:00Z')).replace(/\.$/,'');
  const word = (n,one,few,many) => n % 100 >= 11 && n % 100 <= 14 ? many : n % 10 === 1 ? one : n % 10 >= 2 && n % 10 <= 4 ? few : many;
  const visits = n => number(n) + ' ' + word(n,'визит','визита','визитов');
  const compareLabel = data => data.complete ? 'к ' + monthsDative[Number(data.previous.from.slice(5,7))-1] : 'к ' + periodName(data.previous);
  const delta = (amount, suffix = '') => amount === null ? '' : '<strong class="'+tone(amount)+'">'+signed(amount)+suffix+'</strong>';

  function rankValues(view, rows, engine, top = 10) {
    const counts = {};
    for (const role of ['start','before','after']) counts[role] = M.topShare(rows,engine,role,{top});
    const measured = counts.after.measured > 0;
    const comparable = view.stats[engine].comparable && counts.before.measured === rows.length && counts.after.measured === rows.length;
    return {count:measured ? counts.after.count : null, prior:comparable ? counts.before.count : null, startMeasured:counts.start.measured,
      change:comparable ? counts.after.count-counts.before.count : null,
      start:counts.start.count};
  }

  function summary(data,view) {
    if (!data) return '';
    if (!data.complete) return 'За ' + periodName(data.current) + ' из поиска ' + (word(data.current.visits,'пришёл','пришло','пришло')) + ' ' + visits(data.current.visits) + '. За ' + periodName(data.previous) + ' — ' + visits(data.previous.visits) + '.';
    const diff = percentChange(data.current.visits,data.previous.visits);
    const traffic = diff === null ? 'Из поиска ' + visits(data.current.visits) + '.' : diff === 0 ? 'Поисковый трафик остался на уровне предыдущего месяца.' :
      'Поисковый трафик ' + (diff > 0 ? 'вырос' : 'снизился') + ' на ' + number(Math.abs(diff)) + '%.';
    if (!view) return traffic;
    const gains = M.ENGINES.map(e => rankValues(view,view.rows,e).change);
    if (gains.every(n => n !== null && n > 0)) return traffic + ' Запросов в топ-10 стало больше в обоих поисковиках.';
    if (gains.every(n => n !== null && n < 0)) return traffic + ' В обоих поисковиках стало меньше запросов в топ-10.';
    return traffic;
  }
  function kpi(label,value,denom,comparison,baseline) {
    return '<article class="month-kpi"><h3>'+label+'</h3><p class="month-value">'+value+(denom?' <small>'+denom+'</small>':'')+'</p><p class="month-change">'+comparison+'</p>'+(baseline?'<p class="month-base">'+baseline+'</p>':'')+'</article>';
  }
  function cards(data,view) {
    const result = [];
    if (data) {
      const diff = percentChange(data.current.visits,data.previous.visits), july = data.series[0].visits;
      const change = diff === null ? '' : delta(diff,'%');
      const comparison = data.complete ? change + ' ' + compareLabel(data) + ' · ' + number(data.previous.visits) :
        (change ? change+' · ' : '') + visits(data.previous.visits) + ' за ' + periodName(data.previous);
      const base = data.complete ? 'К июлю ' + delta(percentChange(data.current.visits,july),'%') + ' · ' + number(july) : '';
      result.push(kpi('Визиты из поиска',number(data.current.visits),'',comparison,base));
    }
    if (view) for (const e of M.ENGINES) {
      const v = rankValues(view,view.rows,e);
      const start = v.startMeasured ? shortDate(M.snapshotDate(view.start,e)) + ' · в топ-10 было ' + number(v.start) : '';
      const prior = v.change === null ? '' : delta(v.change) + ' к ' + shortDate(M.snapshotDate(view.before,e)) + ' · ' + number(v.prior);
      result.push(kpi(engines[e]+' · топ-10',v.count === null?'—':number(v.count),'из '+number(view.rows.length),prior,start));
    }
    return '<div class="month-kpis">'+result.join('')+'</div>';
  }

  function chartPanel() {
    return '<section class="month-panel search-chart"><div class="month-panel-head"><h3>Динамика поискового трафика</h3><div class="chart-controls"><label class="sr-only" for="chart-mode">Данные графика</label><select id="chart-mode"><option value="engines">По поисковикам</option><option value="all">Все визиты</option></select><label class="sr-only" for="chart-range">Период графика</label><select id="chart-range"><option value="0">Весь период</option><option value="3">3 месяца</option><option value="6">6 месяцев</option></select></div></div><div id="monthly-plot"></div><div id="chart-detail" class="chart-detail"></div></section>';
  }
  function chartDetail(p, keys, partial) {
    const label = partial ? periodName(p) : M.monthLabel(p.from.slice(0,7));
    return '<b>'+label+'</b>'+keys.map(k => '<span><i class="plot-key key-'+k+'"></i>'+engines[k]+' <strong>'+number(p[k])+'</strong></span>').join('');
  }
  function chartSVG(series,keys,width,partial) {
    const height = 182, left = 34, right = 16, top = 14, bottom = height-32;
    const peak = Math.max(1,...series.flatMap(p => keys.map(k => p[k])));
    const magnitude = 10 ** Math.floor(Math.log10(Math.max(1,peak/4)));
    const step = Math.max(1,([1,2,2.5,5,10].find(n=>n*magnitude>=peak/4) || 10)*magnitude);
    const tickCount = Math.ceil(peak/step), max = step*tickCount;
    const x = i => series.length === 1 ? (left+width-right)/2 : left+(width-left-right)*i/(series.length-1);
    const y = n => bottom-(bottom-top)*n/max;
    const lines = [];
    if (partial && series.length>1) {
      const separator = (x(series.length-2)+x(series.length-1))/2;
      lines.push('<rect class="plot-incomplete" x="'+separator+'" y="'+top+'" width="'+(width-separator)+'" height="'+(bottom-top)+'"/>');
    }
    for (let i=0;i<=tickCount;i++) lines.push('<line class="plot-grid" x1="'+left+'" x2="'+(width-right)+'" y1="'+y(step*i)+'" y2="'+y(step*i)+'"/><text class="plot-tick" x="'+(left-6)+'" y="'+(y(step*i)+4)+'" text-anchor="end">'+number(step*i)+'</text>');
    const every = Math.max(1,Math.ceil(series.length/(width/58)));
    series.forEach((p,i) => {
      const last = i===series.length-1;
      const label = partial && last ? '1–'+Number(p.to.slice(8))+' '+shortMonth(p) : shortMonth(p);
      if (last || (i%every === 0 && (!partial || i===0 || x(series.length-1)-x(i)>62))) lines.push('<text class="plot-tick" text-anchor="'+(i===0?'start':last?'end':'middle')+'" x="'+x(i)+'" y="'+(height-9)+'">'+label+'</text>');
    });
    for (const k of keys) {
      const points = series.map((p,i) => x(i)+','+y(p[k]));
      lines.push('<polyline class="plot-line plot-'+k+'" points="'+(partial?points.slice(0,-1):points).join(' ')+'"/>');
      series.forEach((p,i) => lines.push('<circle class="plot-dot plot-'+k+(partial && i===series.length-1?' incomplete':'')+'" cx="'+x(i)+'" cy="'+y(p[k])+'" r="3.4"/>'));
    }
    const half = (width-left-right)/Math.max(1,series.length-1)/2;
    series.forEach((p,i) => {
      const detail = periodName(p)+'. '+keys.map(k => engines[k]+' '+number(p[k])).join(', ');
      lines.push('<g tabindex="0" role="img" aria-label="'+esc(detail)+'" data-point="'+i+'"><title>'+esc(detail)+'</title><rect class="plot-hit" x="'+Math.max(0,x(i)-half)+'" y="0" width="'+(Math.min(width,x(i)+half)-Math.max(0,x(i)-half))+'" height="'+bottom+'"/></g>');
    });
    return '<svg viewBox="0 0 '+width+' '+height+'" aria-label="Поисковые визиты по месяцам" role="group">'+lines.join('')+'</svg>';
  }
  function distribution(view) {
    const bands = ['1–3','4–10','11–30','За топ-30','Нет данных'];
    const list = M.ENGINES.map(e => {
      const ranks = [0,0,0,0,0];
      for (const row of view.rows) {
        const {status,value,depth} = row[e].observations.after;
        const bucket = status === 'found' ? (value<=3?0:value<=10?1:value<=30?2:3) :
          status==='not_found' && depth>=30 ? 3 : 4;
        ranks[bucket]++;
      }
      const total = view.rows.length, score = rankValues(view,view.rows,e);
      const percentage = score.count === null ? '—' : number(score.count/total*100)+'%';
      const bar = ranks.map((n,i) => n ? '<span class="band-'+i+'" style="width:'+n/total*100+'%" title="'+bands[i]+': '+n+'">'+(n/total>.09?number(n):'')+'</span>' : '').join('');
      return '<div class="rank-strip"><div><strong>'+engines[e]+'</strong><span>'+percentage+' в топ-10</span></div><div class="dist-bar" role="img" aria-label="'+esc(bands.map((b,i)=>b+' — '+ranks[i]).join(', '))+'">'+bar+'</div><p>Топ-3 <b>'+ranks[0]+'</b><span>Топ-10 <b>'+(score.count??'—')+'</b></span></p></div>';
    }).join('');
    const unknown = view.rows.some(r => M.ENGINES.some(e => {const o=r[e].observations.after;return o.status!=='found' && !(o.status==='not_found' && o.depth>=30);}));
    return '<section class="month-panel"><div class="month-panel-head"><h3>Позиции сайта в поиске</h3><button type="button" class="text-control" id="jump-to-positions">К запросам ↓</button></div>'+list+'<div class="dist-key">'+bands.slice(0,unknown?5:4).map((b,i)=>'<span><i class="band-'+i+'"></i>'+b+'</span>').join('')+'</div></section>';
  }
  function directions(view,groups) {
    const byId = new Map(view.rows.map(r => [r.id,r]));
    const rows = groups.map(group => {
      const selection = group.ids.map(id => byId.get(id)).filter(Boolean);
      if (!selection.length) return '';
      const cells = M.ENGINES.map(e => {
        const rank = rankValues(view,selection,e);
        if (rank.count === null) return '<td>—</td>';
        const share = rank.count/selection.length*100;
        return '<td><strong>'+number(share)+'%</strong><small>'+number(rank.count)+' из '+selection.length+'</small>'+
          (rank.change!==null?'<span class="dir-change">'+delta(rank.change)+'</span>':'')+'</td>';
      }).join('');
      return '<tr><th scope="row">'+esc(group.label)+'</th><td>'+selection.length+'</td>'+cells+'</tr>';
    }).join('');
    return '<section class="month-panel direction-panel"><div class="month-panel-head"><h3>Результаты по направлениям</h3></div><table class="month-table direction-table"><thead><tr><th scope="col">Направление</th><th scope="col">Запросов</th><th scope="col">Яндекс · топ-10</th><th scope="col">Google · топ-10</th></tr></thead><tbody>'+rows+'</tbody></table></section>';
  }
  function pageStats(data) {
    const rows = ['created','updated'].map(kind => {
      const selected = data.entries.filter(e => e.kind === kind), active = selected.filter(e=>e.current>0).length;
      const total = selected.reduce((s,e)=>s+e.current,0);
      const share = data.current.visits ? number(total/data.current.visits*100)+'%' : '—';
      return '<div class="page-stat"><h4>'+(kind==='created'?'Новые страницы':'Обновлённые страницы')+'</h4><p><strong>'+number(total)+'</strong> '+word(total,'визит','визита','визитов')+' · '+share+' поискового трафика</p><span>С переходами '+active+' из '+selected.length+' '+word(selected.length,'страницы','страниц','страниц')+'</span></div>';
    }).join('');
    const changes = [['created','создали'],['updated','обновили']].filter(([kind])=>data.published[kind]).map(([kind,verb])=>{
      const n=data.published[kind];return verb+' '+n+' '+word(n,'страницу','страницы','страниц');
    });
    return '<section class="month-panel content-stats"><h3>Новые и обновлённые страницы</h3>'+rows+
      (changes.length?'<p class="work-period">За '+periodName(data.current)+' '+changes.join(', ')+'.</p>':'')+'</section>';
  }
  function landingPanel(data) {
    const colTitle = data.complete ? compareLabel(data).replace(/^к /,'К ') : 'Изменение';
    return `<section class="month-panel landing-panel"><h3>На какие страницы переходят из поиска</h3>
      <div class="landing-controls"><label class="sr-only" for="landing-filter">Группа страниц</label>
        <select id="landing-filter"><option value="all">Все страницы</option><option value="created">Новые страницы</option><option value="updated">Обновлённые страницы</option></select>
        <label class="sr-only" for="landing-sort">Сортировка страниц</label><select id="landing-sort"><option value="visits">По визитам</option><option value="change">По приросту</option></select></div>
      <table class="month-table landing-table"><thead><tr><th scope="col">Страница</th><th scope="col">Визиты</th>
        <th scope="col" title="Изменение относительно ${periodName(data.previous)}">${colTitle}</th></tr></thead><tbody id="landing-rows"></tbody></table>
      <button type="button" class="text-control" id="landing-more"></button></section>`;
  }
  function landingRows(data,filter,sort) {
    return data.entries.filter(e => filter==='all' ? e.current || e.previous : e.kind===filter).slice().sort((a,b) =>
      (sort==='change' ? (b.current-b.previous)-(a.current-a.previous) : 0) || b.current-a.current || a.title.localeCompare(b.title,'ru'));
  }
  function render(report,view,queryHTML,editorial = '') {
    const data = report.calendar;
    const heading = '<div class="month-heading"><h2>Итоги '+monthNames[Number(report.month.slice(5))-1]+'</h2>'+(editorial || (data?'<p>'+summary(data,view)+'</p>':'<p>Данные о трафике появятся после выгрузки завершённых дней месяца.</p>'))+'</div>';
    return '<div class="results-dashboard month-report">'+heading+cards(data,view)+'<div class="month-columns">'+(data?chartPanel():'')+(view?distribution(view):'')+'</div>'+
      (data?'<div class="month-columns page-columns">'+landingPanel(data)+pageStats(data)+'</div>':'')+
      (view && report.directionGroups?.length ? directions(view,report.directionGroups):'')+queryHTML+'</div>';
  }

  function bind(panel, data) {
    if (!data) return () => {};
    const find = id => panel.querySelector('#'+id);
    let allPages = false, points = [], keys = [], width = 0;
    const plot = find('monthly-plot'), detail = find('chart-detail');
    function showPoint(index) { if (points[index]) detail.innerHTML = chartDetail(points[index],keys,!data.complete && index===points.length-1); }
    function paintChart() {
      const measured = Math.round(plot.getBoundingClientRect().width);
      if (measured <= 0) return;
      width=measured;
      const range = Number(find('chart-range').value);
      points = range ? data.series.slice(-range) : data.series;
      keys = find('chart-mode').value==='all' ? ['visits'] : ['yandex','google','other'];
      plot.innerHTML = chartSVG(points,keys,width,!data.complete);
      showPoint(points.length-1);
    }
    function paintPages() {
      const rows = landingRows(data,find('landing-filter').value,find('landing-sort').value);
      const visible = allPages?rows:rows.slice(0,6);
      find('landing-rows').innerHTML = visible.map(row => '<tr><th scope="row">'+(row.path && !row.retired?'<a target="_blank" rel="noopener noreferrer" href="'+esc('https://molekula.center'+row.path)+'">'+esc(row.title)+'</a>':esc(row.title))+'</th><td>'+number(row.current)+'</td><td>'+delta(row.current-row.previous)+'</td></tr>').join('') || '<tr><td colspan="3">Нет страниц за этот период.</td></tr>';
      const more=find('landing-more');more.hidden=rows.length<=6;more.setAttribute('aria-expanded',String(allPages));
      more.textContent=allPages?'Свернуть список ↑':'Показать все ('+rows.length+') ↓';
    }
    find('landing-more').onclick=()=>{allPages=!allPages;paintPages();};
    for (const id of ['landing-sort','landing-filter']) find(id).onchange=()=>{allPages=false;paintPages();};
    for (const id of ['chart-mode','chart-range']) find(id).onchange=paintChart;
    const activate = event => {const el=event.target.closest('[data-point]');if(el)showPoint(Number(el.dataset.point));};
    plot.addEventListener('pointerover',activate);plot.addEventListener('focusin',activate);
    plot.addEventListener('pointerleave',()=>showPoint(points.length-1));
    paintPages();paintChart();
    const observer = new ResizeObserver(()=>{if(Math.round(plot.getBoundingClientRect().width)!==width)paintChart();});
    observer.observe(plot);
    return () => observer.disconnect();
  }
  function csv(rows,columns) {
    const safeCell = raw => {
      const value = String(raw ?? '');
      return '"'+(/^[=+@\t\r-]/.test(value)?"'":'')+value.replaceAll('"','""')+'"';
    };
    const header=['Запрос',...M.ENGINES.flatMap(e=>columns[e].map(c=>engines[e]+' '+shortDate(c.date)+'.'+c.date.slice(0,4)))];
    const lines=rows.map(row=>[row.query,...M.ENGINES.flatMap(e=>columns[e].map(c=>{
      const o=row[e].observations[c.role];
      if(o.status==='error')return 'Ошибка замера';
      return o.status==='found'?o.value:101;
    }))]);
    return '\uFEFF'+[header,...lines].map(line=>line.map(safeCell).join(';')).join('\r\n')+'\r\n';
  }
  return {render,bind,csv,landingRows,summary,rankValues};
});
