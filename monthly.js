(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./model.js'));
  else root.MonthlyReport = factory(root.ReportModel);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (M) {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number = n => n.toLocaleString('ru-RU',{maximumFractionDigits:1});
  const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + number(Math.abs(n));
  const percentChange = (current,previous) => previous ? (current - previous) / previous * 100 : null;
  const tone = n => n > 0 ? 'up' : n < 0 ? 'down' : 'muted';
  const engines = {yandex:'Яндекс',google:'Google',other:'Другие',visits:'Все поисковики'};
  const monthNames = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
  const monthsDative = ['январю','февралю','марту','апрелю','маю','июню','июлю','августу','сентябрю','октябрю','ноябрю','декабрю'];
  const dateText = d => Number(d.slice(8)) + ' ' + monthNames[Number(d.slice(5,7)) - 1];
  const shortDate = d => d.slice(8) + '.' + d.slice(5,7);
  const periodName = p => p.from === p.to ? dateText(p.to) : Number(p.from.slice(8)) + '–' + dateText(p.to);
  const word = (n,one,few,many) => n % 100 >= 11 && n % 100 <= 14 ? many : n % 10 === 1 ? one : n % 10 >= 2 && n % 10 <= 4 ? few : many;
  const visits = n => number(n) + ' ' + word(n,'визит','визита','визитов');
  const compareLabel = data => data.complete ? 'к ' + monthsDative[Number(data.previous.from.slice(5,7))-1] : 'к ' + periodName(data.previous);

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

  const palette = {visits:'#2c7d65',yandex:'#b96c35',google:'#416eaa'};
  const shortNames = ['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];
  const engineDot = e => `<i class="engine-dot ${e==='yandex'?'y':'g'}" aria-hidden="true"></i>`;
  const formatShare = n => n.toLocaleString('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1});
  const queries = n => word(Math.abs(n),'запрос','запроса','запросов');
  const changeMarkup = (n,suffix='') => n === null ? '' : `<span class="${tone(n)}">${signed(n)}${suffix}</span>`;

  function kpi(label,value,denom,comparison,baseline) {
    return `<article class="card kpi"><div class="kpi-label">${label}</div>
      <div class="kpi-value">${value}${denom?' <span class="denom">'+denom+'</span>':''}</div>
      ${comparison?'<div class="kpi-compare">'+comparison+'</div>':''}
      ${baseline?'<div class="kpi-baseline">'+baseline+'</div>':''}</article>`;
  }
  function cards(data,view) {
    const items=[];
    if (data) {
      const change=percentChange(data.current.visits,data.previous.visits);
      const prior=data.complete ? compareLabel(data)+' · '+number(data.previous.visits) : visits(data.previous.visits)+' за '+periodName(data.previous);
      const july=data.series[0].visits, since=percentChange(data.current.visits,july);
      const movement=change===null ? '' : `<span class="${tone(change)}">${change>0?'↑ ':change<0?'↓ ':''}${number(Math.abs(change))}%</span> `;
      const baseline=data.complete ? `К июлю ${since===null?'':`<b class="${tone(since)}">${signed(since)}%</b>`} · ${number(july)}` : '';
      items.push(kpi('Визиты из поиска',number(data.current.visits),'',movement+'<span class="muted">'+prior+'</span>',baseline));
    }
    if (view) for (const e of M.ENGINES) {
      const ranks=rankValues(view,view.rows,e);
      const change=ranks.change === null ? '' : changeMarkup(ranks.change,' '+queries(ranks.change))+
        ` <span class="muted">к ${shortDate(M.snapshotDate(view.before,e))} · ${number(ranks.prior)}</span>`;
      const baseline=ranks.startMeasured ? `На ${shortDate(M.snapshotDate(view.start,e))} в топ-10 <b>${number(ranks.start)}</b>` : '';
      items.push(kpi(engineDot(e)+engines[e]+' · топ-10',ranks.count===null?'—':number(ranks.count),'из '+view.rows.length,change,baseline));
    }
    return `<div class="kpis">${items.join('')}</div>`;
  }

  function choice(attr,key,text,selected) {
    return `<button type="button" data-${attr}="${key}" aria-pressed="${selected}"${selected?' class="active"':''}>${text}</button>`;
  }
  function chartPanel(data) {
    const ranges=[3,6];
    if (data.series.length>6) ranges.push(0);
    const periods=ranges.map(n=>choice('range',n,n?n+' мес.':'Весь период',n===6)).join('');
    return `<article class="card panel"><div class="section-head"><div><h2>Динамика поискового трафика</h2><p>Визиты по месяцам</p></div>
      <div class="controls" id="chart-period" role="group" aria-label="Период графика">${periods}</div></div>
      <div class="controls" id="chart-series" role="group" aria-label="Данные графика">${choice('series','total','Все',true)}${choice('series','split','По поисковикам',false)}</div>
      <svg id="traffic-chart" class="chart" viewBox="0 0 600 215" role="img" aria-label="Поисковые визиты по месяцам"></svg>
      <div id="chart-legend" class="legend"></div><p class="chart-note">${chartNote(data)}</p></article>`;
  }
  function chartNote(data) {
    const month=M.monthLabel(data.current.from.slice(0,7),false).toLowerCase();
    const parts=M.ENGINES.map(e=>{
      const diff=percentChange(data.current[e],data.previous[e]);
      return `${engines[e]} <b>${number(data.current[e])}</b>${diff===null?'':' ('+changeMarkup(diff,'%')+')'}`;
    });
    return `За ${data.complete?month:periodName(data.current)} · ${parts.join(', ')}${data.current.other?', другие — '+number(data.current.other):''}.`;
  }
  function drawChart(svg,legend,data,range,mode) {
    const points=range?data.series.slice(-range):data.series;
    const keys=mode==='total'?['visits']:M.ENGINES;
    const peak=Math.max(1,...points.flatMap(p=>keys.map(k=>p[k])));
    const intervals=mode==='total'?3:4;
    const magnitude=10**Math.floor(Math.log10(Math.max(1,peak/intervals)));
    const roundStep=[1,2,2.5,4,5,10].find(v=>v*magnitude>=peak/intervals) || 10;
    const step=Math.max(1,Math.ceil(roundStep*magnitude)), max=intervals*step;
    const last=points.length-1;
    const x=i=>last?47+i/last*512:303;
    const y=n=>181-n/max*163;
    const parts=[];
    const incomplete=!data.complete;
    if (incomplete && last>0) {
      const boundary=(x(last-1)+x(last))/2;
      parts.push(`<rect x="${boundary}" y="18" width="${571-boundary}" height="163" fill="#f7f8f7"/>`);
    }
    for (let i=0;i<=intervals;i++) {
      const n=i*step;
      parts.push(`<line x1="47" x2="571" y1="${y(n)}" y2="${y(n)}" stroke="#e7eae8"/><text x="38" y="${y(n)+4}" text-anchor="end">${number(n)}</text>`);
    }
    const every=Math.max(1,Math.ceil(points.length/9));
    points.forEach((p,i)=>{
      if (i!==last && (i%every || (last-i)<every/2)) return;
      const name=shortNames[Number(p.from.slice(5,7))-1];
      const label=incomplete && i===last?'1–'+Number(p.to.slice(8))+' '+name.toLowerCase():name;
      parts.push(`<text x="${x(i)}" y="204" text-anchor="middle">${label}</text>`);
    });
    const plotted=incomplete ? points.slice(0,-1) : points;
    const labelYs=keys.map(k=>Math.max(12,y(points[last][k])-10));
    if (keys.length===2 && Math.abs(labelYs[0]-labelYs[1])<14) {
      const higher=labelYs[0]<=labelYs[1]?0:1;
      labelYs[higher]=Math.max(12,labelYs[1-higher]-14);
      labelYs[1-higher]=labelYs[higher]+14;
    }
    keys.forEach((k,idx)=>{
      const color=palette[k], name=k==='visits'?'Визиты из поиска':engines[k];
      const coords=plotted.map((p,i)=>x(i)+','+y(p[k])).join(' ');
      if (k==='visits' && plotted.length>1) parts.push(`<polygon points="${x(0)},181 ${coords} ${x(plotted.length-1)},181" fill="#e6f1eb"/>`);
      if (plotted.length>1) parts.push(`<polyline points="${coords}" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`);
      points.forEach((p,i)=>{
        const label=periodName(p)+' · '+name+' — '+visits(p[k]);
        parts.push(`<circle class="chart-point" cx="${x(i)}" cy="${y(p[k])}" r="4" fill="white" stroke="${color}" stroke-width="2" tabindex="0" aria-label="${esc(label)}"><title>${esc(label)}</title></circle>`);
      });
      parts.push(`<text class="last" x="${x(last)-3}" y="${labelYs[idx]}" text-anchor="end">${number(points[last][k])}</text>`);
    });
    svg.innerHTML=parts.join('');
    legend.innerHTML=keys.map(k=>`<span><i class="swatch" style="background:${palette[k]}"></i>${k==='visits'?'Визиты из поиска':engines[k]}</span>`).join('');
  }

  function positionSummary(view) {
    const bands=['1–3','4–10','11–30','31+','Нет данных'];
    let unknown=false;
    const rows=M.ENGINES.map(e=>{
      const counts=[0,0,0,0,0];
      for (const row of view.rows) {
        const o=row[e].observations.after;
        if (o.status==='found') counts[o.value<=3?0:o.value<=10?1:o.value<=30?2:3]++;
        else if (o.status==='not_found' && o.depth>=30) counts[3]++;
        else counts[4]++;
      }
      if (counts[4]) unknown=true;
      const total=view.rows.length, top10=rankValues(view,view.rows,e);
      const share=total && top10.count!==null ? number(top10.count/total*100)+'%' : '—';
      const bar=counts.map((n,i)=>{
        if (!n) return '';
        const width=n/total*100;
        return `<span class="c${i+1}" style="width:${width}%" title="${bands[i]} · ${n}">${width>=5?number(n):''}</span>`;
      }).join('');
      const metrics=[3,10].map(top=>{
        const r=top===10?top10:rankValues(view,view.rows,e,top);
        return `<div><span>Топ-${top}</span><strong>${r.count??'—'}</strong>${r.change===null?'':`<small class="${tone(r.change)}">${signed(r.change)}</small>`}</div>`;
      }).join('');
      return `<div class="dist-row"><div class="dist-head"><span>${engineDot(e)} ${engines[e]}</span><span>${share} в топ-10</span></div>
        <div class="bar" role="img" aria-label="${esc(bands.map((b,i)=>b+' — '+counts[i]).join(', '))}">${bar}</div><div class="dist-metrics">${metrics}</div></div>`;
    });
    const legend=bands.slice(0,unknown?5:4).map((b,i)=>`<span><i class="swatch c${i+1}"></i>${b}</span>`).join('');
    return `<article class="card panel"><div class="section-head"><div><h2>Позиции сайта в поиске</h2><p>${number(view.rows.length)} ${queries(view.rows.length)} под наблюдением</p></div>
      <button type="button" class="links-btn" id="jump-to-positions">К запросам ↓</button></div><div class="distribution">${rows.join('')}<div class="dist-legend">${legend}</div>
      ${view.before?'<p class="chart-note">Изменения к предыдущему замеру. Топ-10 включает топ-3.</p>':''}</div></article>`;
  }
  function directions(view,groups) {
    const byId=new Map(view.rows.map(r=>[r.id,r]));
    const rows=groups.map((group,index)=>{
      const selected=group.ids.map(id=>byId.get(id)).filter(Boolean), total=selected.length;
      if (!total) return '';
      const cells=M.ENGINES.map(e=>{
        const v=rankValues(view,selected,e);
        if (v.count===null) return '<td class="right direction-cell">—</td>';
        const share=v.count/total*100, d=v.change===null?null:v.change/total*100;
        const change=d===null?'':`<span class="direction-delta ${tone(d)}">${d>0?'+':d<0?'−':''}${formatShare(Math.abs(d))} п. п.</span>`;
        return `<td class="right direction-cell"><span class="direction-share">${formatShare(share)}%</span><span class="direction-base">${v.count} из ${total}</span>${change}<span class="mini-bar"><i style="width:${share}%"></i></span></td>`;
      }).join('');
      return `<tr><td><button type="button" class="links-btn dir-name" data-direction-group="${index}">${esc(group.label)} <span class="muted" aria-hidden="true">↘</span></button></td><td class="right">${total}</td>${cells}</tr>`;
    }).join('');
    return `<article class="card panel wide"><div class="section-head"><div><h2>Результаты по направлениям</h2><p>Доля запросов в топ-10${view.before?' и изменение с прошлого замера':''}</p></div></div>
      <div class="table-scroll"><table class="direction-table"><thead><tr><th scope="col">Направление</th><th class="right" scope="col">Запросов</th>
      <th class="right dir-heading" scope="col">Яндекс · топ-10</th><th class="right dir-heading" scope="col">Google · топ-10</th></tr></thead><tbody id="direction-rows">${rows}</tbody></table></div></article>`;
  }

  function landingPanel(data) {
    const compare=data.complete?('К '+monthsDative[Number(data.previous.from.slice(5,7))-1]):'Изменение';
    return `<article class="card panel landing-card"><div class="section-head"><div><h2>На какие страницы переходят из поиска</h2></div></div>
      <div class="page-controls"><div class="controls" id="page-filter" role="group" aria-label="Группа страниц">
      ${choice('pagefilter','all','Все страницы',true)}${choice('pagefilter','created','Новые',false)}${choice('pagefilter','updated','Обновлённые',false)}</div>
      <select id="page-sort" aria-label="Сортировка страниц"><option value="visits">По визитам</option><option value="change">По приросту</option></select></div>
      <div class="table-scroll"><table class="landing-table"><thead><tr><th scope="col">Страница</th><th class="right" scope="col">Визиты</th>
      <th class="right" scope="col" title="Изменение относительно ${periodName(data.previous)}">${compare}</th></tr></thead><tbody id="landing-rows"></tbody></table></div>
      <div class="landing-footer"><span class="small" id="landing-count" role="status"></span><button class="links-btn" type="button" id="landing-more">Показать все ↓</button></div></article>`;
  }
  function pageStats(data,kind) {
    const selected=data.entries.filter(e=>e.kind===kind), active=selected.filter(e=>e.current>0).length;
    const total=selected.reduce((s,e)=>s+e.current,0), previous=selected.reduce((s,e)=>s+e.previous,0);
    const share=data.current.visits?total/data.current.visits*100:null, change=percentChange(total,previous);
    const created=kind==='created';
    const when=data.complete?M.monthLabel(data.current.from.slice(0,7),false).toLowerCase():periodName(data.current);
    const comparison=data.complete?compareLabel(data)+' · '+number(previous):visits(previous)+' за '+periodName(data.previous);
    return `<div class="created-main"><div><div class="small">Визиты из поиска за ${when}</div><strong class="created-total">${number(total)}</strong></div>
      <div class="created-delta">${changeMarkup(change,'%')}<span class="small">${comparison}</span></div></div>
      <div class="created-stats"><div><strong>${selected.length}</strong><span class="small">${created?'Страниц опубликовано':'Страниц обновлено'}</span></div>
      <div><strong>${active} <span class="denom">из ${selected.length}</span></strong><span class="small">Получают трафик из поиска</span></div></div>
      <div class="created-share"><div class="dist-head"><span>Доля всего поискового трафика</span><strong>${share===null?'—':formatShare(share)+'%'}</strong></div>
      <div class="share-bar" aria-hidden="true"><span style="width:${share??0}%"></span></div><p class="small share-caption">${number(total)} из ${number(data.current.visits)} ${word(data.current.visits,'визита','визитов','визитов')}</p></div>
      <button class="links-btn created-link" type="button" id="show-created">Посмотреть ${created?'новые':'обновлённые'} страницы →</button>`;
  }
  function contentPanel(data) {
    return `<article class="card panel created-card"><div class="section-head"><div><h2>Результаты работы со страницами</h2></div>
      <div class="controls" role="group" aria-label="Результаты по типу страницы">${choice('content-kind','created','Новые',true)}${choice('content-kind','updated','Обновлённые',false)}</div></div>
      <div id="content-stats">${pageStats(data,'created')}</div></article>`;
  }
  function landingRows(data,filter,sort) {
    return data.entries.filter(e=>filter==='all' ? e.current || e.previous : e.kind===filter).slice().sort((a,b)=>
      (sort==='change' ? (b.current-b.previous)-(a.current-a.previous) : 0) || b.current-a.current || a.title.localeCompare(b.title,'ru'));
  }
  function render(report,view,queryHTML,editorial='') {
    const data=report.calendar;
    let intro=editorial;
    if (!intro) {
      const text=data?summary(data,view):'Данные о трафике появятся после выгрузки завершённых дней месяца.';
      intro='<p>'+esc(text).replace(/(на )(\d+(?:,\d+)?%)/,'$1<strong>$2</strong>')+'</p>';
    }
    const heading=`<div class="summary result-summary"><div><h2>Итоги ${monthNames[Number(report.month.slice(5))-1]}</h2>${intro}</div></div>`;
    return `<div class="month-report">${heading}${cards(data,view)}
      ${data||view?`<div class="two">${data?chartPanel(data):''}${view?positionSummary(view):''}</div>`:''}
      ${view && report.directionGroups?.length?directions(view,report.directionGroups):''}
      ${data?`<div class="split pages-grid">${landingPanel(data)}${contentPanel(data)}</div>`:''}${queryHTML}</div>`;
  }
  function bind(panel,data) {
    if (!data) return;
    const find=id=>panel.querySelector('#'+id);
    let range=6, series='total', filter='all', kind='created', allPages=false;
    function activate(selector,key,value) {
      for (const button of panel.querySelectorAll(selector)) {
        const active=button.dataset[key]===String(value);
        button.classList.toggle('active',active); button.setAttribute('aria-pressed',String(active));
      }
    }
    function paintChart() { drawChart(find('traffic-chart'),find('chart-legend'),data,range,series); }
    function paintPages() {
      const rows=landingRows(data,filter,find('page-sort').value), visible=allPages?rows:rows.slice(0,5);
      const max=Math.max(1,...rows.map(row=>row.current));
      find('landing-rows').innerHTML=visible.map(row=>{
        const title=esc(row.title), d=row.current-row.previous;
        const name=row.path && !row.retired?`<a class="landing-name" href="${esc('https://molekula.center'+row.path)}" target="_blank" rel="noopener noreferrer">${title}</a>`:`<span class="landing-name">${title}</span>`;
        return `<tr><td>${name}<div class="landing-mini" aria-hidden="true"><span style="width:${row.current/max*100}%"></span></div></td>
          <td class="right"><b>${number(row.current)}</b></td><td class="right ${tone(d)}" title="${visits(row.previous)} за ${periodName(data.previous)}">${signed(d)}</td></tr>`;
      }).join('') || '<tr><td colspan="3">Нет страниц за этот период.</td></tr>';
      find('landing-count').textContent=`Показано ${visible.length} из ${rows.length}`;
      const more=find('landing-more');more.hidden=rows.length<=5;
      more.textContent=allPages?'Свернуть ↑':'Показать все ↓';more.setAttribute('aria-expanded',String(allPages));
    }
    function selectKind(value) {
      kind=value;
      activate('[data-content-kind]','contentKind',kind);
      find('content-stats').innerHTML=pageStats(data,kind);
    }
    function selectFilter(value) {
      filter=value;allPages=false;activate('[data-pagefilter]','pagefilter',filter);
      if (filter!=='all') selectKind(filter);
      paintPages();
    }
    function onClick(event) {
      const button=event.target.closest('button');
      if (!button) return;
      const {dataset}=button;
      if (dataset.range!==undefined) {range=Number(dataset.range);activate('[data-range]','range',range);paintChart();}
      else if (dataset.series) {series=dataset.series;activate('[data-series]','series',series);paintChart();}
      else if (dataset.pagefilter) selectFilter(dataset.pagefilter);
      else if (dataset.contentKind) selectKind(dataset.contentKind);
      else if (button.id==='landing-more') {allPages=!allPages;paintPages();}
      else if (button.id==='show-created') {
        selectFilter(kind);
        const target=panel.querySelector('.landing-card');
        target.scrollIntoView({block:'start'}); find('page-filter').querySelector('[aria-pressed=true]').focus({preventScroll:true});
      }
    }
    panel.addEventListener('click',onClick);
    find('page-sort').onchange=()=>{allPages=false;paintPages();};
    paintChart();paintPages();
    return ()=>panel.removeEventListener('click',onClick);
  }
  function works(report,paragraphsHTML) {
    const groups=new Map();
    report.works.forEach((work,i)=>{
      const group=work.group || 'Выполненные работы';
      if (!groups.has(group)) groups.set(group,[]);
      groups.get(group).push({work,i});
    });
    const count=report.works.length, published=report.calendar?.published;
    const redirects=report.works.filter(w=>Number.isInteger(w.redirectCount));
    const stats=[];
    if (published) stats.push(['Новые страницы',published.created,'опубликовано'],['Страницы услуг',published.updated,'обновлено']);
    if (redirects.length) stats.push(['Старые адреса',redirects.reduce((n,w)=>n+w.redirectCount,0),'исправлено']);
    const heading=`<div class="summary"><div><h2>Работы за ${monthNames[Number(report.month.slice(5))-1]}</h2></div>
      <div class="summary-right"><div><span class="dot"></span>${count} ${word(count,'выполненная задача','выполненные задачи','выполненных задач')}</div></div></div>`;
    const overview=stats.length?`<div class="work-overview">${stats.map(([label,n,note])=>`<article class="card work-stat"><div class="small">${label}</div><strong>${number(n)}</strong><div class="small">${note}</div></article>`).join('')}</div>`:'';
    const list=[...groups].map(([label,items])=>`<article class="card panel work-section"><div class="section-head"><div><h2>${esc(label)}</h2></div></div>
      ${items.map(({work,i})=>`<div class="work-row"><span class="work-no">${String(i+1).padStart(2,'0')}</span>
        <div><h3>${esc(work.title)}</h3><p>${esc(work.summary)}</p></div>
        <div class="why">${work.why?'<b>Для чего это нужно</b>'+paragraphsHTML(work.why):''}</div>
        <button type="button" data-work="${esc(work.id)}" aria-label="Подробнее: ${esc(work.title)}">Подробнее →</button></div>`).join('')}</article>`).join('');
    const plan=report.plan?.length?`<article class="card panel wide"><div class="section-head"><h2>План на следующий месяц</h2></div>
      ${report.plan.map((item,i)=>`<div class="plan-row"><span class="small">${String(i+1).padStart(2,'0')}</span><strong>${esc(item.title)}</strong><div>${paragraphsHTML(item.text)}</div></div>`).join('')}</article>`:'';
    return heading+overview+list+plan;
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
  return {render,bind,works,csv,landingRows,summary,rankValues};
});
