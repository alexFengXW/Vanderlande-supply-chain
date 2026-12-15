/* Static renderer. The tracked SQLite file is canonical; intel.json is an export. */
(() => {
  const $ = id => document.getElementById(id);
  let supplyRows = [];   // 当前筛选后的供应链行，供导出复用
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safe = url => { const s=String(url==null?'':url).trim(); if(!s||/^(javascript|data|vbscript):/i.test(s)) return '#'; try { const u = new URL(s, location.href); return (u.protocol==='https:'||(u.protocol==='http:'&&u.origin===location.origin)) ? u.href : '#'; } catch { return '#'; } };
  const svgNS = 'http://www.w3.org/2000/svg';
  let data;
  // 地图只展示范德兰德已拿下的项目（已授标 / 实施中 / 已交付）；未定标的包保留在项目总台账的「在投」「待定标」「存量在位」里。
  const mapProjects = () => data.projects.filter(p => p.stage !== '阶段待核实');
  const market = { code: '全部', region: '全部', airport: null, group: null, scale: 1, center: [480,240] };
  let geography = null;
  let dragStart = null;
  let dragEndedAt = 0;
  const countries = () => [...new Map(mapProjects().map(p => [p.country_code,p.country])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'zh-CN'));
  const source = id => data.sources.find(s => s.id === id);
  const links = ids => `<div class="source-links">${ids.map(id => {const s=source(id);return s ? `<span class="source-pair"><a href="${safe(s.url)}" target="_blank" rel="noopener noreferrer" data-source-id="${esc(id)}">${esc(id)} · ${esc(s.publisher)}</a><button type="button" class="report-link" data-report-source="${esc(id)}" aria-label="报告 ${esc(id)} 链接失效或内容无关">报告问题</button></span>` : '';}).join('')}</div>`;
  const options = (el, values) => values.forEach(x => {const o=document.createElement('option');o.value=x;o.textContent=x;el.append(o);});
  const unique = values => [...new Set(values)];
  const compactMoney = value => Number(value).toLocaleString('en-US',{maximumFractionDigits:Number(value)<1?2:1});
  const fxNote = () => `按 ${esc(data.fx.asof)} 欧洲央行参考汇率换算：US$1 ≈ ¥${Number(data.fx.usd_jpy).toFixed(2)}；只作展示，不代表历史交易汇率。`;
  const money = p => p.money_display ? `<strong class="money-main">US$${compactMoney(p.money_display.usd_m)}m${p.money_display.qualifier}</strong><small class="money-secondary">≈ ¥${compactMoney(p.money_display.jpy_m)}m${p.money_display.qualifier} · ${esc(fxNote())}</small><p>${esc(p.amount_basis)}</p>` : '';
  const partnerMoney = p => p.money_display ? `<div class="partner-amount"><strong>US$${compactMoney(p.money_display.usd_m)}m</strong><small>≈ ¥${compactMoney(p.money_display.jpy_m)}m · ${esc(fxNote())}</small><small>${esc(p.amount_basis)}</small></div>` : '';
  // 签约别名判定：供应商表与账本共用，必须定义在模块作用域，放到 tracking() 里会让首页渲染直接报 ReferenceError。
  const isAlias = name => {
    const v = String(name || '').toLowerCase();
    if (!v) return false;
    return (data.entity_aliases || []).some(a => {
      const key = String(a.alias || '').toLowerCase();
      return key && v.includes(key.slice(0, Math.max(4, key.length - 2)));
    });
  };

  function reportMenu(id, anchor) {
    const s=source(id);if(!s)return;
    document.querySelector('.report-panel')?.remove();
    const panel=document.createElement('div');panel.className='report-panel';panel.setAttribute('role','dialog');panel.setAttribute('aria-label','报告资源链接问题');
    panel.innerHTML=`<b>报告 ${esc(id)} 的问题</b><small>${esc(s.title)}</small><div><button type="button" data-reason="invalid">链接失效</button><button type="button" data-reason="irrelevant">内容无关</button><button type="button" data-close="1">取消</button></div><p aria-live="polite"></p>`;
    document.body.append(panel);
    const rect=anchor.getBoundingClientRect();panel.style.top=`${Math.min(innerHeight-170,Math.max(8,rect.bottom+5))}px`;panel.style.left=`${Math.min(innerWidth-310,Math.max(8,rect.left))}px`;
    panel.querySelector('[data-close]').addEventListener('click',()=>panel.remove());
    panel.querySelectorAll('[data-reason]').forEach(btn=>btn.addEventListener('click',async()=>{
      panel.querySelectorAll('button').forEach(b=>b.disabled=true);
      const status=panel.querySelector('p');status.textContent='提交中…';
      try {
        const response=await fetch('/api/link-reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source_id:id,reason:btn.dataset.reason,context:`${location.pathname}${location.hash}`})});
        if(!response.ok)throw Error(`HTTP ${response.status}`);
        status.textContent='已写入待核查台账。核实后会替换有效出处，或撤下失去证据的线索。';
        refreshReportSummary();setTimeout(()=>panel.remove(),3500);
      } catch(err){status.textContent=`未成功入库（${err.message}），请稍后重试。`;panel.querySelectorAll('button').forEach(b=>b.disabled=false);}
    }));
    panel.querySelector('[data-reason]').focus();
  }
  function setupLinkReports() {
    document.addEventListener('click',e=>{
      const b=e.target.closest?.('[data-report-source]');if(b){e.preventDefault();reportMenu(b.dataset.reportSource,b);return;}
      if(!e.target.closest?.('.report-panel'))document.querySelector('.report-panel')?.remove();
    });
    document.addEventListener('contextmenu',e=>{
      const a=e.target.closest?.('a[href]');if(!a)return;
      const id=a.dataset.sourceId||data.sources.find(s=>s.url===a.href)?.id;
      if(id){e.preventDefault();reportMenu(id,a);}
    });
  }
  async function refreshReportSummary(){
    const el=$('report-stats');if(!el)return;
    try{const r=await fetch('/api/link-reports/summary',{cache:'no-store'});if(!r.ok)throw Error();const x=await r.json();
      el.textContent=`反馈 ${x.total} 条 · 待核查 ${x.pending} · 链接失效 ${x.invalid} · 内容无关 ${x.irrelevant} · 已替换 ${x.replaced} · 已撤下 ${x.removed}`;
    }catch{el.textContent='线上链接反馈统计暂不可用';}
  }

  function showProject(p) {
    $('detail-kind').textContent='PROJECT EVIDENCE';
    const body = $('dialog-body');
    const award=p.award_status?`<div class="award-detail"><b>机场项目获标记录 · ${esc(p.award_status)}</b><span>公告／授标时间：${esc(p.award_date)} · 当前项目阶段：${esc(p.stage)}</span><p>${esc(p.award_note)}</p><small>获标与交付是两件事；是否已验收以独立的交付证据为准。</small></div>`:'';
    body.innerHTML = `<div class="detail-meta">${esc(p.region)} · ${esc(p.country)} · ${esc(p.city)} · ${esc(p.category)} · ${esc(p.stage)}（截至 ${esc(p.stage_asof)}）</div><h2>${esc(p.name)}</h2><p>${esc(p.airport)}${p.iata ? ` / ${esc(p.iata)}` : ''}</p>${award}<h3>机场合同范围</h3><p>${esc(p.scope)}</p><h3>时间与指标</h3><p>${esc(p.milestone)}${p.metric ? ` · ${esc(p.metric)}` : ''}</p>${p.money_display ? `<h3>金额及口径</h3>${money(p)}` : ''}<h3>证据边界</h3><p>${esc(p.caveat || '尚须以业主验收和最新合同公告复核当前阶段。')}</p><h3>原始来源</h3>${links(p.source_ids)}`;
    $('detail-dialog').showModal();
  }
  function dialogSetup() {
    if (!$('detail-dialog')) return;
    $('dialog-close').addEventListener('click',()=> $('detail-dialog').close());
    $('detail-dialog').addEventListener('click',e=>{if(e.target===$('detail-dialog')) $('detail-dialog').close();});
  }

  function projectButton(p, compact=false) {
    const b=document.createElement('button');b.type='button';
    if (compact) {
      b.innerHTML=`<b>${esc(p.city)} · ${esc(p.name)}</b><span>${esc(p.category)} · ${esc(p.stage)}${p.award_status?` · ${esc(p.award_status)}`:''} · ${esc(p.stage_asof)}</span>`;
    } else {
      b.className='project-card';
      b.innerHTML=`<span class="project-meta">${esc(p.region)} / ${esc(p.country)} / ${esc(p.city)} / ${esc(p.iata)}</span><h3>${esc(p.name)}</h3><p>${esc(p.scope)}</p><div class="project-foot"><span>${esc(p.category)} · ${esc(p.stage_asof)}</span><b>${esc(p.award_status||p.stage)}</b></div>`;
    }
    b.addEventListener('click',()=>showProject(p));return b;
  }

  const position = ([lon,lat]) => [(lon+180)/360*960,(90-lat)/180*480];
  const airportKey = p => `${p.country_code}:${p.iata || `${p.latitude},${p.longitude}`}`;
  const airports = () => [...new Map(mapProjects().map(p => [airportKey(p),{key:airportKey(p),iata:p.iata,name:p.airport,city:p.city,code:p.country_code,region:p.region,point:position([p.longitude,p.latitude])}])).values()];
  const projectsAt = a => mapProjects().filter(p=>airportKey(p)===a.key);
  const svg = (tag,attrs={}) => {const e=document.createElementNS(svgNS,tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,String(v)));return e;};
  const clamp = (n,low,high) => Math.max(low,Math.min(high,n));
  function clampCenter() {
    // meet 模式下整幅世界地图都在视口内，缩放后按可视范围夹取中心
    const s=market.scale;
    market.center=[clamp(market.center[0],480/s,960-480/s),clamp(market.center[1],240/s,480-240/s)];
  }
  function pointerPoint(e) {
    const root=$('world-map'),p=root.createSVGPoint();p.x=e.clientX;p.y=e.clientY;
    const screen=root.getScreenCTM();return screen?p.matrixTransform(screen.inverse()):{x:480,y:240};
  }
  function setZoom(next,anchor={x:480,y:240}) {
    const old=market.scale,s=clamp(next,1,12);
    market.center=[market.center[0]+(anchor.x-480)*(1/old-1/s),market.center[1]+(anchor.y-240)*(1/old-1/s)];
    market.scale=s;clampCenter();updateMap();
  }
  let resizeTimer=null;
  function watchResize() {
    window.addEventListener('resize',()=>{
      clearTimeout(resizeTimer);
      resizeTimer=setTimeout(()=>{
        if(market){clampCenter();updateMap();}
        if(typeof renderCompanyMap==='function'){clampCompanyCenter();renderCompanyMap();}
      },160);
    });
  }

  function setupPanZoom() {
    const root=$('world-map');
    root.addEventListener('pointerdown',e=>{
      if(e.button!==0 || dragStart)return;
      dragStart={id:e.pointerId,point:pointerPoint(e),center:[...market.center],scale:market.scale,moved:false};
    });
    root.addEventListener('pointermove',e=>{
      if(!dragStart||e.pointerId!==dragStart.id)return;
      const point=pointerPoint(e),dx=point.x-dragStart.point.x,dy=point.y-dragStart.point.y;
      if(!dragStart.moved && Math.hypot(dx,dy)<5)return;
      if(!dragStart.moved){dragStart.moved=true;try{root.setPointerCapture(e.pointerId);}catch(err){root.classList.add('dragging');}}
      market.center=[dragStart.center[0]-dx/dragStart.scale,dragStart.center[1]-dy/dragStart.scale];
      clampCenter();updateMap();e.preventDefault();
    });
    const end=e=>{
      if(!dragStart||e.pointerId!==dragStart.id)return;
      if(dragStart.moved){dragEndedAt=performance.now();if(root.hasPointerCapture(e.pointerId))root.releasePointerCapture(e.pointerId);}
      root.classList.remove('dragging');dragStart=null;
    };
    root.addEventListener('pointerup',end);root.addEventListener('pointercancel',end);
    root.addEventListener('wheel',e=>{
      e.preventDefault();setZoom(market.scale*(e.deltaY<0?1.18:1/1.18),pointerPoint(e));
    },{passive:false});
  }
  function zoomTo(points) {
    if (!points.length) return;
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
    market.center=[(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2];
    market.scale=Math.max(1,Math.min(8,960/(Math.max(...xs)-Math.min(...xs)+180),480/(Math.max(...ys)-Math.min(...ys)+110)));
    clampCenter();
  }
  function drawMap(geo) {
    const root=$('world-map');root.replaceChildren(svg('title'));
    root.firstChild.textContent='范德兰德机场公开项目样本分布：世界区域聚合，可深入到机场';
    geography=svg('g');geography.id='map-geography';root.append(geography);
    const present=new Set(mapProjects().map(p=>p.country_code));
    const shape=poly=>poly.map(ring=>ring.map((pt,i)=>{const [x,y]=position(pt);return `${i?'L':'M'}${x.toFixed(1)},${y.toFixed(1)}`;}).join('')+'Z').join('');
    geo.features.forEach(f=>{
      const code=f.properties.iso_a3;
      const polygons=f.geometry.type==='MultiPolygon'?f.geometry.coordinates:f.geometry.type==='Polygon'?[f.geometry.coordinates]:[];
      const path=svg('path',{d:polygons.map(shape).join(''),class:'map-country'+(present.has(code)?' present':'')});path.dataset.country=code;
      const title=svg('title');title.textContent=f.properties.name;path.append(title);
      if(present.has(code)){
        path.addEventListener('click',()=>{if(performance.now()-dragEndedAt>350)selectMarket(code);});
      }
      geography.append(path);
    });
    root.append(svg('g',{id:'map-markers'}));
    setupPanZoom();
    watchResize();
    updateMap();
  }
  function selectRegion(region) {
    market.region=region;market.code='全部';market.airport=null;market.group=null;
    if(region==='全部'){market.scale=1;market.center=[480,240];}
    else zoomTo(airports().filter(a=>a.region===region).map(a=>a.point));
    $('map-region').value=region;updateMap();
  }
  function selectMarket(code) {
    const item=mapProjects().find(p=>p.country_code===code);if(!item)return;
    market.region=item.region;market.code=code;market.airport=null;market.group=null;
    zoomTo(airports().filter(a=>a.code===code).map(a=>a.point));
    $('map-region').value=market.region;updateMap();
  }
  function selectAirport(key) {
    const a=airports().find(x=>x.key===key);if(!a)return;
    market.region=a.region;market.code=a.code;market.airport=key;market.group=null;
    market.center=[...a.point];market.scale=Math.max(market.scale,7);clampCenter();
    $('map-region').value=a.region;updateMap();
  }
  function selectAirportGroup(items) {
    market.airport=null;market.code='全部';market.group=items.map(x=>x.a.key);
    market.center=[items.reduce((sum,x)=>sum+x.a.point[0],0)/items.length,items.reduce((sum,x)=>sum+x.a.point[1],0)/items.length];
    market.scale=Math.min(12,market.scale*1.8);clampCenter();updateMap();
  }
  function marker(x,y,label,count,kind,onClick) {
    const group=svg('g',{class:`map-cluster ${kind}`,role:'button',tabindex:'0','aria-label':`${label}，${count} 个项目，点击查看`});
    group.append(svg('circle',{cx:x,cy:y,r:kind==='region'?24:kind==='airport-group'?21:18}));
    const countText=svg('text',{x,y:y+5,'text-anchor':'middle',class:'cluster-count'});countText.textContent=count;group.append(countText);
    const caption=svg('text',{x,y:y+(kind==='region'?45:kind==='airport-group'?39:34),'text-anchor':'middle',class:'cluster-caption'});caption.textContent=label;group.append(caption);
    const title=svg('title');title.textContent=`${label} · ${count} 个项目`;group.append(title);
    group.addEventListener('click',e=>{e.stopPropagation();if(performance.now()-dragEndedAt>350)onClick();});
    group.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onClick();}});
    return group;
  }
  function updateMap() {
    if(!geography)return;
    const s=market.scale,[cx,cy]=market.center;
    geography.setAttribute('transform',`translate(480 240) scale(${s}) translate(${-cx} ${-cy})`);
    const regionProjects=mapProjects().filter(p=>market.region==='全部'||p.region===market.region);
    const available=new Set(regionProjects.map(p=>p.country_code));
    geography.querySelectorAll('.map-country.present').forEach(p=>{p.classList.toggle('selected',p.dataset.country===market.code);p.style.opacity=available.has(p.dataset.country)?'1':'.3';});
    const layer=$('map-markers');layer.replaceChildren();
    const screen=([x,y])=>[480+s*(x-cx),240+s*(y-cy)];
    if(market.region==='全部'){
      unique(mapProjects().map(p=>p.region)).forEach(region=>{
        const group=airports().filter(a=>a.region===region);
        const avg=[group.reduce((sum,a)=>sum+a.point[0],0)/group.length,group.reduce((sum,a)=>sum+a.point[1],0)/group.length];
        const [x,y]=screen(avg);layer.append(marker(x,y,region,mapProjects().filter(p=>p.region===region).length,'region',()=>selectRegion(region)));
      });
    } else {
      const cell=s<4?84:s<7?66:48,buckets=new Map();
      airports().filter(a=>a.region===market.region).forEach(a=>{
        const [x,y]=screen(a.point);if(x<-40||x>1000||y<-40||y>520)return;
        const key=`${Math.floor(x/cell)}:${Math.floor(y/cell)}`;
        if(!buckets.has(key))buckets.set(key,[]);
        buckets.get(key).push({a,x,y});
      });
      buckets.forEach(items=>{
        const x=items.reduce((sum,item)=>sum+item.x,0)/items.length;
        const y=items.reduce((sum,item)=>sum+item.y,0)/items.length;
        const count=items.reduce((sum,item)=>sum+projectsAt(item.a).length,0);
        const pin=items.length>1
          ?marker(x,y,`${items.length} 座机场`,count,'airport-group',()=>selectAirportGroup(items))
          :marker(x,y,items[0].a.city,count,'airport',()=>selectAirport(items[0].a.key));
        if(items.length===1){
          pin.setAttribute('aria-label',`${items[0].a.city} · ${items[0].a.iata||items[0].a.name}，${count} 个项目，点击查看`);
          if(market.airport===items[0].a.key)pin.classList.add('selected');
        }
        if(market.code!=='全部'&&items.every(item=>item.a.code!==market.code))pin.style.opacity='.34';
        layer.append(pin);
      });
    }
    let list=market.code==='全部'?regionProjects:regionProjects.filter(p=>p.country_code===market.code);
    if(market.airport)list=list.filter(p=>airportKey(p)===market.airport);
    else if(market.group)list=list.filter(p=>market.group.includes(airportKey(p)));
    const airport=airports().find(a=>a.key===market.airport);
    $('market-name').textContent=airport?(`${airport.city} · ${airport.iata} / ${airport.name}`):market.group?`${market.group.length} 座机场 · 城市列表可定位`:market.code!=='全部'?(countries().find(x=>x[0]===market.code)?.[1]||market.code):(market.region==='全部'?'全球项目样本':market.region);
    const airportCount=unique(list.map(airportKey)).length;
    const repeated=unique(list.map(airportKey))
      .map(key=>({airport:airports().find(a=>a.key===key),count:list.filter(p=>airportKey(p)===key).length}))
      .filter(item=>item.count>1);
    const sample=repeated.slice(0,3).map(item=>`${item.airport.city} ${item.airport.iata} 有 ${item.count} 条项目`).join('；');
    const repeats=repeated.length?`同一机场的多个项目共用一个坐标点${repeated.length>3?`，例如${sample}`:`：${sample}`}。点位数字是项目条数。`:'每座机场显示一个点位，点位数字是项目条数。';
    $('market-description').textContent=`${list.length} 条项目记录 · ${airportCount} 个机场点位。${repeats}拖动地图定位，滚轮或按钮缩放；点城市跳转机场。`;
    const tags=$('market-tags');tags.replaceChildren();
    countries().filter(x=>available.has(x[0])).forEach(([code,name])=>{
      const b=document.createElement('button');b.type='button';
      const countryProjects=regionProjects.filter(p=>p.country_code===code);
      b.textContent=`${name} ${unique(countryProjects.map(airportKey)).length} 机场 / ${countryProjects.length} 项目`;
      b.classList.toggle('selected',code===market.code);b.setAttribute('aria-pressed',String(code===market.code));
      b.addEventListener('click',()=>selectMarket(code));tags.append(b);
    });
    const cities=$('city-tags');cities.replaceChildren();
    if(market.region!=='全部'){
      airports().filter(a=>a.region===market.region&&(market.code==='全部'||a.code===market.code)&&(!market.group||market.group.includes(a.key)))
        .sort((a,b)=>a.city.localeCompare(b.city,'zh-CN')||a.iata.localeCompare(b.iata))
        .forEach(a=>{
          const b=document.createElement('button');b.type='button';b.textContent=`${a.city} · ${a.iata} ${projectsAt(a).length} 条项目`;
          b.title=a.name;b.classList.toggle('selected',market.airport===a.key);
          b.setAttribute('aria-pressed',String(market.airport===a.key));
          b.addEventListener('click',()=>selectAirport(a.key));cities.append(b);
        });
    }
    const projects=$('market-projects');projects.replaceChildren();list.forEach(p=>projects.append(projectButton(p,true)));
    $('map-zoom').textContent=`${s.toFixed(1)}×`;
    $('map-zoom-out').disabled=s<=1.01;
  }
  const companyMap={region:'全部',scale:1,center:[480,240],selected:null};
  let companyGeography=null, companyDrag=null, companyDraggedAt=0;
  const companyPoint=l=>position([l.longitude,l.latitude]);
  const companyOf=l=>data.companies.find(c=>c.id===l.company_id);
  function showCompany(l) {
    const c=companyOf(l), metrics=data.company_metrics.filter(m=>m.company_id===c.id);
    const metricsHtml=metrics.length?`<div class="entity-metrics">${metrics.map(m=>{
      const val=m.money_display,loss=val.usd_m<0,format=n=>Math.abs(n).toLocaleString('en-US',{maximumFractionDigits:Math.abs(n)<1?3:2});
      return `<div><span>${esc(m.period)} · ${esc(m.metric)}</span><b>${loss?'−':''}US$${format(val.usd_m)}m</b><small>≈ ${loss?'−':''}¥${format(val.jpy_m)}m · ${esc(m.note)}</small></div>`;
    }).join('')}</div>`:'<p class="entity-empty">未找到该法人可复核的单独营收和利润表。</p>';
    const locations=data.company_locations.filter(x=>x.company_id===c.id);
    // A company photo or consolidated balance sheet is not evidence about each branch.
    const own=l.photo_url, imgSrc=own||c.image_url, imgCap=own?(l.photo_caption||l.city):(c.image_caption||c.name), imgPage=own?l.photo_source_url:c.image_source_url;
    const photo=imgSrc?`<figure class="entity-photo"><img src="${safe(imgSrc)}" alt="${esc(imgCap)}" loading="lazy" referrerpolicy="no-referrer"><figcaption>${own?'':'<b class="entity-photo-tag">所属公司图片 · 非本地办公室实景</b> '}${esc(imgCap)} · <a href="${safe(imgPage)}" target="_blank" rel="noopener noreferrer">${own?'地点影像出处':'公司图片出处'} ↗</a></figcaption></figure>`:'<p class="entity-empty">该地点及其所属公司暂无可核实的图片。</p>';
    const airportRole=c.airport_business?`<h3>机场业务关联</h3><p>${esc(c.airport_business)}</p>`:'<p class="entity-disclosure">该公司列入范德兰德集团公司名录；本平台的项目线索只跟踪机场业务。</p>';
    $('detail-kind').textContent=`LOCAL DOSSIER · ${l.id}`;
    $('dialog-body').innerHTML=`<div class="detail-meta">${esc(l.country)} · ${esc(l.city)} · ${esc(l.location_type)} · 地点编号 ${esc(l.id)}</div><h2>${esc(l.city)} · ${esc(c.name)}</h2>${c.former_name?`<p>公司曾用名：${esc(c.former_name)}</p>`:''}${photo}<h3>此地点的业务与职责</h3><p>${esc(l.local_role)}</p><p><b>公开地址：</b>${esc(l.address||'未披露具体地址')}</p><p class="entity-disclosure">地点坐标是城市近似位置；仅将有此地点出处的信息写在本段。</p><h3>所属公司的主要业务</h3><p>${esc(c.business)}</p>${airportRole}<h3>所属公司经营情况（并非此办公室业绩）</h3><p>${esc(c.operations)}</p><p class="entity-disclosure">${esc(c.parent_note)}</p><h3>所属公司可查数字（非地点口径）</h3>${metricsHtml}<p class="entity-disclosure">此地点未披露单独营收或利润。${esc(c.disclosure_note)}</p><p class="entity-fx">${esc(fxNote())} 英国公司原始币种为英镑，日本公司为日元。</p><h3>同一法人其他地点（分别查看）</h3><div class="entity-location-chips">${locations.filter(x=>x.id!==l.id).map(x=>`<button type="button" data-location="${esc(x.id)}">${esc(x.city)} · ${esc(x.location_type)} · ${esc(x.id)}</button>`).join('')||'暂无其他地点'}</div><h3>该地点出处</h3>${links(l.source_ids)}<h3>公司信息出处</h3>${links(unique([...c.source_ids,...metrics.flatMap(m=>m.source_ids)]))}`;
    $('dialog-body').querySelectorAll('[data-location]').forEach(b=>b.addEventListener('click',()=>{const x=locations.find(a=>a.id===b.dataset.location);if(x)showCompany(x);}));
    companyMap.selected=l.id;renderCompanyMap();if(!$('detail-dialog').open)$('detail-dialog').showModal();
  }
  function clampCompanyCenter(){const s=companyMap.scale;companyMap.center=[clamp(companyMap.center[0],480/s,960-480/s),clamp(companyMap.center[1],240/s,480-240/s)];}
  function companyPointer(e){const root=$('company-world-map'),p=root.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const c=root.getScreenCTM();return c?p.matrixTransform(c.inverse()):{x:480,y:240};}
  function companyZoom(next,anchor={x:480,y:240}){
    const old=companyMap.scale,s=clamp(next,1,12);
    companyMap.center=[companyMap.center[0]+(anchor.x-480)*(1/old-1/s),companyMap.center[1]+(anchor.y-240)*(1/old-1/s)];
    companyMap.scale=s;clampCompanyCenter();renderCompanyMap();
  }
  function selectCompanyRegion(region){
    companyMap.region=region;companyMap.selected=null;
    if(region==='全部'){companyMap.scale=1;companyMap.center=[480,240];}
    else {
      const pts=data.company_locations.filter(x=>x.region===region).map(companyPoint),xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
      companyMap.center=[(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2];
      companyMap.scale=clamp(Math.min(960/(Math.max(...xs)-Math.min(...xs)+170),480/(Math.max(...ys)-Math.min(...ys)+115)),1,7);
      clampCompanyCenter();
    }
    $('company-region').value=region;renderCompanyMap();
  }
  function companyMarker(x,y,label,count,kind,action){
    const g=svg('g',{class:`map-cluster company-pin ${kind}`,role:'button',tabindex:'0','aria-label':`${label}，${count} 处据点，点击查看`});
    g.append(svg('circle',{cx:x,cy:y,r:kind==='region'?25:kind==='airport-group'?21:17}));
    const n=svg('text',{x,y:y+5,'text-anchor':'middle',class:'cluster-count'});n.textContent=count;g.append(n);
    const t=svg('text',{x,y:y+(kind==='region'?45:kind==='airport-group'?39:34),'text-anchor':'middle',class:'cluster-caption'});t.textContent=label;g.append(t);
    g.addEventListener('click',e=>{e.stopPropagation();if(performance.now()-companyDraggedAt>350)action();});
    g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();action();}});
    return g;
  }
  function companyLocationKind(l){
    return l.location_type==='总部'?'entity-hq':l.location_type==='分支办公室'?'entity-branch':l.location_type==='工厂'||l.location_type==='装配厂'?'entity-plant':'entity-office';
  }
  function renderCompanyMap(){
    if(!companyGeography)return;
    const s=companyMap.scale,[cx,cy]=companyMap.center,region=companyMap.region;
    companyGeography.setAttribute('transform',`translate(480 240) scale(${s}) translate(${-cx} ${-cy})`);
    const layer=$('company-map-markers');layer.replaceChildren();
    const screen=l=>{const [x,y]=companyPoint(l);return [480+s*(x-cx),240+s*(y-cy)];};
    if(region==='全部')unique(data.company_locations.map(l=>l.region)).forEach(r=>{
      const group=data.company_locations.filter(l=>l.region===r),avg=[group.reduce((sum,l)=>sum+companyPoint(l)[0],0)/group.length,group.reduce((sum,l)=>sum+companyPoint(l)[1],0)/group.length];
      layer.append(companyMarker(480+s*(avg[0]-cx),240+s*(avg[1]-cy),r,group.length,'region',()=>selectCompanyRegion(r)));
    });
    else {
      const bucket=new Map(),cell=s<4?85:s<7?65:48;
      data.company_locations.filter(l=>l.region===region).forEach(l=>{
        const [x,y]=screen(l);if(x<-40||x>1000||y<-40||y>520)return;
        const key=`${Math.floor(x/cell)}:${Math.floor(y/cell)}`;
        if(!bucket.has(key))bucket.set(key,[]);bucket.get(key).push({l,x,y});
      });
      bucket.forEach(items=>{
        const x=items.reduce((a,v)=>a+v.x,0)/items.length,y=items.reduce((a,v)=>a+v.y,0)/items.length;
        // Fan out coincident city coordinates. Every location remains its own pin and card.
        items.sort((a,b)=>a.l.id.localeCompare(b.l.id));
        items.forEach((item,i)=>{
          const angle=-Math.PI/2+2*Math.PI*i/items.length;
          const radius=items.length>1?Math.max(26,Math.min(72,items.length*12)):0;
          const px=clamp(x+radius*Math.cos(angle),24,936),py=clamp(y+radius*Math.sin(angle),23,445);
          if(items.length>1)layer.append(svg('path',{d:`M${x},${y} L${px},${py}`,class:'company-pin-leader'}));
          const pin=companyMarker(px,py,`${item.l.city} · ${item.l.id}`,1,companyLocationKind(item.l),()=>showCompany(item.l));
          pin.setAttribute('aria-label',`${item.l.city}，${item.l.location_type}，${companyOf(item.l).name} ${item.l.id}，打开独立地点资料卡`);
          if(companyMap.selected===item.l.id)pin.classList.add('selected');layer.append(pin);
        });
      });
    }
    const visible=region==='全部'?data.company_locations:data.company_locations.filter(l=>l.region===region);
    for(const [kind,id] of [['entity-hq','company-legend-hq'],['entity-office','company-legend-office'],['entity-branch','company-legend-branch'],['entity-plant','company-legend-plant']]){
      const count=visible.filter(l=>companyLocationKind(l)===kind).length;
      $(id).textContent=count;
    }
    $('company-region-name').textContent=region==='全部'?'全球集团公司据点':region;
    $('company-region-description').textContent=`${visible.length} 处可定位地点 · ${unique(visible.map(l=>l.company_id)).length} 家公司档案。相近地点展开为独立点位，每张卡只陈述该地点已核实的职责。`;
    $('company-location-list').replaceChildren(...[...visible].sort((a,b)=>a.country.localeCompare(b.country,'zh-CN')||a.city.localeCompare(b.city,'zh-CN')).map(l=>{
      const b=document.createElement('button');b.type='button';b.className='company-location'+(companyMap.selected===l.id?' selected':'');
      b.innerHTML=`<b>${esc(l.city)} <span class="location-type ${companyLocationKind(l)}">${esc(l.location_type)} · ${esc(l.id)}</span></b><small>${esc(companyOf(l).name)} · ${esc(l.country)}</small>`;
      b.addEventListener('click',()=>showCompany(l));return b;
    }));
    $('company-zoom').textContent=`${s.toFixed(1)}×`;
    $('company-zoom-out').disabled=s<=1.01;
  }
  function drawCompanyMap(geo){
    const root=$('company-world-map');root.replaceChildren();companyGeography=svg('g');root.append(companyGeography);
    const present=new Set(data.company_locations.map(l=>l.country_code));
    const shape=poly=>poly.map(ring=>ring.map((pt,i)=>{const [x,y]=position(pt);return `${i?'L':'M'}${x.toFixed(1)},${y.toFixed(1)}`;}).join('')+'Z').join('');
    geo.features.forEach(f=>{
      const code=f.properties.iso_a3,polygons=f.geometry.type==='MultiPolygon'?f.geometry.coordinates:f.geometry.type==='Polygon'?[f.geometry.coordinates]:[];
      const path=svg('path',{d:polygons.map(shape).join(''),class:'map-country'+(present.has(code)?' present':'')});companyGeography.append(path);
      if(present.has(code))path.addEventListener('click',()=>{if(performance.now()-companyDraggedAt>350){const l=data.company_locations.find(x=>x.country_code===code);if(l)selectCompanyRegion(l.region);}});
    });
    root.append(svg('g',{id:'company-map-markers'}));
    root.addEventListener('pointerdown',e=>{if(e.button!==0||companyDrag)return;companyDrag={id:e.pointerId,point:companyPointer(e),center:[...companyMap.center],scale:companyMap.scale,moved:false};});
    root.addEventListener('pointermove',e=>{
      if(!companyDrag||companyDrag.id!==e.pointerId)return;
      const p=companyPointer(e),dx=p.x-companyDrag.point.x,dy=p.y-companyDrag.point.y;
      if(!companyDrag.moved&&Math.hypot(dx,dy)<5)return;
      if(!companyDrag.moved){companyDrag.moved=true;try{root.setPointerCapture(e.pointerId);}catch(err){root.classList.add('dragging');}}
      companyMap.center=[companyDrag.center[0]-dx/companyDrag.scale,companyDrag.center[1]-dy/companyDrag.scale];clampCompanyCenter();renderCompanyMap();e.preventDefault();
    });
    const end=e=>{if(!companyDrag||companyDrag.id!==e.pointerId)return;if(companyDrag.moved){companyDraggedAt=performance.now();if(root.hasPointerCapture(e.pointerId))root.releasePointerCapture(e.pointerId);}root.classList.remove('dragging');companyDrag=null;};
    root.addEventListener('pointerup',end);root.addEventListener('pointercancel',end);
    root.addEventListener('wheel',e=>{e.preventDefault();companyZoom(companyMap.scale*(e.deltaY<0?1.18:1/1.18),companyPointer(e));},{passive:false});
    renderCompanyMap();
  }
  async function about() {
    const scMode=document.body.dataset.mode==='sc';
    if(!scMode){
    if(data.project_ledger){const L=data.project_ledger;const n=r=>L.filter(x=>x.result===r).length;
      const put=(id,v)=>{const el=$(id);if(el)el.textContent=v;};
      put('strip-won',n('中标'));put('strip-done',n('完成'));put('strip-lost',n('未中'));put('strip-open',n('在投'));put('strip-pending',n('待定标'));put('strip-legacy',n('存量在位'));}
    $('hero-count').textContent=mapProjects().length;
    $('hero-markets').textContent=countries().length;
    $('hero-links').textContent=data.sources.length;
    options($('map-region'),unique(mapProjects().map(p=>p.region)));
    $('map-region').addEventListener('change',e=>selectRegion(e.target.value));
    $('map-reset').addEventListener('click',()=>selectRegion('全部'));
    $('map-back').addEventListener('click',()=>selectRegion(market.region==='全部'?'全部':market.region));
    $('map-zoom-in').addEventListener('click',()=>setZoom(market.scale*1.35));
    $('map-zoom-out').addEventListener('click',()=>setZoom(market.scale/1.35));
    }
    // 伙伴卡片已并入供应链明细上方的「还要核实」提示框，这里只保留汇总口径。
    const pairTotal=data.partners.length;
    const componentFirms=unique(data.partners.filter(p=>p.evidence_level?.includes('部件级供应')).map(p=>p.name)).length;
    const directSubs=data.partners.filter(p=>p.evidence_level?.startsWith('已授标 · 直接分包')).length;
    const freshPairs=data.partners.filter(p=>['R32','R33','R34','R35','R36','R37','R38'].includes(p.id)).length;
    if($('pair-line'))$('pair-line').textContent=pairTotal?`项目伙伴与供货关系共 ${pairTotal} 条，其中 ${componentFirms} 家有可量化的部件供货案例、${directSubs} 个包件为已披露的直接分包，${freshPairs} 条为本轮新增。`:'';
    const supplyState={region:'全部',airport:'全部',role:'全部',hq:'全部',relation:'全部',evidence:'全部',q:'',supplyOnly:false,usOnly:true};
    const REGION_MAP=[['美国','北美'],['加拿大','北美'],['墨西哥','北美'],['英国','欧洲'],['德国','欧洲'],['法国','欧洲'],['瑞典','欧洲'],['荷兰','欧洲'],['意大利','欧洲'],['西班牙','欧洲'],['瑞士','欧洲'],['丹麦','欧洲'],['土耳其','中东'],['阿联酋','中东'],['沙特','中东'],['卡塔尔','中东'],['以色列','中东'],['日本','亚太'],['韩国','亚太'],['中国','亚太'],['新加坡','亚太'],['印度','亚太'],['澳大利亚','大洋洲'],['巴西','南美'],['南非','非洲']];
    const regionsOf=r=>{const src=`${r.hq_country||''} ${r.hq||''} ${r.location||''}`;const hit=unique(REGION_MAP.filter(([k])=>src.includes(k)).map(([,v])=>v));return hit.length?hit:['其他'];};
    const NON_SUPPLY='总包/同场/顾问·非供方';
    const SUPPLY_GROUPS=['已授标·直接分包','下级分包·相对方待核','设备部件供方'];
    const supplyGroupRank=g=>['已授标·直接分包','报价计划·未核签约','下级分包·相对方待核','设备部件供方','总包/同场/顾问·非供方','采购角色待核'].indexOf(g);
    // 机场项目确认状态：无机场/集团层面=无项目；证据待核或行业候选=待确认；其余=已确认
    const projectStatus=r=>{
      const pj=(r.project||'').trim();
      const code=(r.airport||'').trim();
      // 没有机场、项目为集团层面/行业候选/占位=无项目
      if(!code||code==='—'||!pj||pj==='—'||/集团层面|行业候选|^全球\s*·/.test(pj))return {k:'none',t:'无项目'};
      // 只有「项目以该机场三字码开头」且证据已核实、来源非示例，才算项目已确认
      const tied=pj.startsWith(code+' ·');
      const src=(r.source_url||'');
      if(r.evidence_level!=='已核实'||!tied||!src||/example\.com/.test(src))return {k:'todo',t:'待确认'};
      return {k:'ok',t:'已确认'};
    };
    function renderSupply(){
      const all=data.supplier_links||[];
      const q=supplyState.q.trim().toLowerCase();
      const usPool=all.filter(r=>!supplyState.usOnly||r.hq_country==='美国');
      const rows=usPool.filter(r=>(!supplyState.supplyOnly||r.relation_group!==NON_SUPPLY)&&(supplyState.region==='全部'||regionsOf(r).includes(supplyState.region))&&(supplyState.airport==='全部'||r.airport===supplyState.airport)&&(supplyState.role==='全部'||r.role_group===supplyState.role)&&(supplyState.hq==='全部'||r.hq_country===supplyState.hq)&&(supplyState.relation==='全部'||r.relation_group===supplyState.relation)&&(supplyState.evidence==='全部'||r.evidence_level===supplyState.evidence)&&(!q||[r.name,r.role,r.project,r.summary,r.airport,r.location,r.hq].join(' ').toLowerCase().includes(q)))
        .sort((a,b)=>a.airport.localeCompare(b.airport,'zh-CN')||supplyGroupRank(a.relation_group)-supplyGroupRank(b.relation_group)||a.name.localeCompare(b.name,'zh-CN'));
      const pool=usPool.filter(r=>!supplyState.supplyOnly||r.relation_group!==NON_SUPPLY);
      const firm=pool.filter(r=>SUPPLY_GROUPS.includes(r.relation_group)).length;
      $('sc-count').textContent=`显示 ${rows.length} / ${pool.length} 条 · ${unique(rows.map(r=>r.name)).length} 家供应商 · ${supplyState.supplyOnly?`${supplyState.usOnly?'美国供应商 · ':''}供方口径（确证 ${firm} 条 / ${supplyState.usOnly?'美国':''}全部 ${pool.length} 条）`:`${supplyState.usOnly?'美国供应商 · ':''}含同场参与方（${supplyState.usOnly?'美国':''}全部 ${pool.length} 条）`}`;
      if($('sc-total')){$('sc-total').textContent=pool.length;$('sc-vendors').textContent=unique(pool.map(r=>r.name)).length;$('sc-airports').textContent=unique(pool.map(r=>r.airport)).length;}
      const nonSupply=usPool.filter(r=>r.relation_group===NON_SUPPLY).length;
      if($('sc-summary')){
    const globalAll=all.filter(r=>r.relation_group!==NON_SUPPLY).length;
    const usSup=usPool.filter(r=>r.relation_group!==NON_SUPPLY).length;
    const hidden=supplyState.usOnly?`另有 ${globalAll-usSup} 条全球供方（总部在欧洲/亚洲，服务包括美国在内的全球机场项目）未显示，取消勾选「仅美国供应商」即可查看。`:'';
    $('sc-summary').textContent=supplyState.supplyOnly
      ?`仅统计与范德兰德有供货或分包关系的主体：确证 ${firm} 条、待核 ${pool.length-firm} 条；另有 ${nonSupply} 条同场设计方/总包/顾问已隐藏，取消勾选「只看供方」即可展开。${hidden}`
      :`${supplyState.usOnly?'当前仅统计总部在美国的主体：':''}显示 ${pool.length} 条，其中 ${nonSupply} 条为同场设计方、总包、顾问或业主，不构成范德兰德的供应链；已确证的供方记录 ${firm} 条。${hidden}`;
  }
      supplyRows = rows;
      const body=$('sc-body');
      body.replaceChildren(...rows.map(r=>{
        const tr=document.createElement('tr');tr.className='sc-row';
        tr.innerHTML=`<td><b>${esc(r.name)}</b>${isAlias(r.name)?'<span class="alias-tag">签约别名</span>':''}<small>${esc(r.hq)}</small></td><td><span class="sc-rel g${Math.max(supplyGroupRank(r.relation_group),0)}">${esc(r.relation_group)}</span></td><td>${esc(r.role)}</td><td><b>${esc(r.airport||'—')}</b> · ${esc(r.project.replace(/^[A-Z]{3} · /,''))}</td><td><span class="pj pj-${projectStatus(r).k}">${projectStatus(r).t}</span></td><td>${esc(r.period)}</td><td>${esc(r.amount)}<small>${esc(r.amount_basis)}</small></td><td>${esc(r.hq_country)}</td><td>${esc(r.evidence_level)}</td>`;
        tr.addEventListener('click',()=>{
          const next=tr.nextElementSibling;
          if(next&&next.classList.contains('sc-detail')){next.remove();tr.classList.remove('open');return;}
          tr.classList.add('open');
          const d=document.createElement('tr');d.className='sc-detail';
          d.innerHTML=`<td colspan="9"><p>${esc(r.summary)}</p><div class="sc-meta"><span>金额口径：${esc(r.amount_basis)}</span><span>属地：${esc(r.hq)}</span>${r.todo?`<span class="sc-todo">待核实：${esc(r.todo)}</span>`:''}</div><a href="${safe(r.source_url)}" target="_blank" rel="noopener noreferrer">消息来源 ↗</a></td>`;
          tr.after(d);
        });
        return tr;
      }));
      if(!rows.length) body.innerHTML='<tr><td colspan="9" class="sc-empty">没有符合条件的记录，调整筛选或点「重置」。</td></tr>';
    }
    function openVendorCard(g,recs){
      let dlg=$('vendor-card');
      if(!dlg){
        dlg=document.createElement('div');dlg.id='vendor-card';dlg.className='vendor-card';dlg.setAttribute('role','dialog');dlg.setAttribute('aria-modal','true');
        dlg.addEventListener('click',e=>{if(e.target===dlg||e.target.closest('.vc-close'))dlg.classList.remove('open');});
        document.addEventListener('keydown',e=>{if(e.key==='Escape'&&dlg.classList.contains('open'))dlg.classList.remove('open');});
        document.body.append(dlg);
      }
      const imgTag=g.img?`<figure class="vc-figure"><img class="vc-img" src="${esc(g.img)}" alt="${esc(g.names[0])} 实景图" loading="lazy">${g.img_note?`<figcaption>${esc(g.img_note)}${g.img_source?` · <a href="${safe(g.img_source)}" target="_blank" rel="noopener noreferrer">原图</a>`:``}</figcaption>`:``}</figure>`:`<div class="vc-noimg">该供应商暂无公开实景图<br><small>可在下方来源中查看官方页面</small></div>`;
      const rows=recs.map(r=>`<li><div class="vc-line"><b>${esc(r.airport)}</b> · ${esc(r.project.replace(/^[A-Z]{3} · /,''))}</div><div class="vc-tags"><span class="sc-rel g${Math.max(supplyGroupRank(r.relation_group),0)}">${esc(r.relation_group)}</span><span class="vc-role">${esc(r.role)}</span></div><div class="vc-meta">${esc(r.period)} · ${esc(r.amount)}<small>${esc(r.amount_basis)}</small></div>${r.todo?`<div class="vc-todo">待核实：${esc(r.todo)}</div>`:''}<a href="${safe(r.source_url)}" target="_blank" rel="noopener noreferrer">来源 ↗</a></li>`).join('');
      dlg.innerHTML=`<div class="vc-panel"><button class="vc-close" type="button" aria-label="关闭">×</button>${imgTag}<div class="vc-body"><div class="vc-kicker">SUPPLIER PROFILE</div><h3>${esc(g.names.join(' / '))}</h3><p class="vc-city">${esc(g.city)}${g.precision==='state'?'<span class="vc-prec">州级定位</span>':''}</p><ul class="vc-list">${rows}</ul></div></div>`;
      dlg.classList.add('open');
    }
    function renderSupplierMap(){
      const host=$('supplier-us-map');if(!host)return;
      const load=()=>window.__SUPPLIERMAP__?Promise.resolve(window.__SUPPLIERMAP__):fetch('supplier-map.json').then(r=>r.ok?r.json():null);
      load().then(m=>{
        if(!m||!m.states)return;
        const NS='http://www.w3.org/2000/svg';
        const vb=(m.viewBox||'0 0 1000 626').split(/\s+/).map(Number);
        const VX=vb[0]||0,VY=vb[1]||0,VW=vb[2]||1000,VH=vb[3]||626;
        const cv=document.createElementNS(NS,'svg');
        cv.setAttribute('viewBox',m.viewBox);cv.setAttribute('class','us-map-svg');
        cv.setAttribute('role','img');
        cv.setAttribute('aria-label','美国供应商分布图：可拖动平移、滚轮或双击缩放');
        const vp=document.createElementNS(NS,'g');vp.setAttribute('class','us-map-viewport');
        cv.append(vp);
        m.states.forEach(s=>{const p=document.createElementNS(NS,'path');p.setAttribute('d',s.d);p.setAttribute('class','us-state');vp.append(p);});
        const links=data.supplier_links||[];
        const groups=new Map();
        m.points.forEach(pt=>{
          const k=pt.x+','+pt.y;
          if(!groups.has(k))groups.set(k,Object.assign({},pt,{names:[]}));
          const g=groups.get(k);
          const list=(Array.isArray(pt.names)&&pt.names.length)?pt.names:[pt.name];
          list.forEach(n=>{if(n&&!g.names.includes(n))g.names.push(n);});
        });
        const SUPPLY_SET=new Set(['设备部件供方','已授标·直接分包','下级分包·相对方待核']);
        const placed=[];
        let skipped=0;
        groups.forEach(g=>{
          // 只统计 Vanderlande 的实际供应方：排除业主、总包、顾问、同场参与方
          const all=links.filter(r=>g.names.includes(r.name));
          const recs=all.filter(r=>SUPPLY_SET.has(r.relation_group)||r.relation_group==='报价计划·未核签约');
          if(!recs.length){skipped++;return;}
          g._hasSupply=true;
          const ok=recs.some(r=>SUPPLY_SET.has(r.relation_group)&&r.evidence_level==='已核实');
          const grp=document.createElementNS(NS,'g');
          grp.setAttribute('class','us-pin-g '+(ok?'pin-ok':'pin-todo'));
          grp.setAttribute('tabindex','0');
          grp.setAttribute('role','button');
          const c=document.createElementNS(NS,'circle');
          c.setAttribute('cx',g.x);c.setAttribute('cy',g.y);c.setAttribute('r',ok?10:7.5);
          c.setAttribute('class','us-pin '+(ok?'pin-ok':'pin-todo'));
          const ttl=document.createElementNS(NS,'title');
          ttl.textContent=g.names.join(' / ')+' · '+g.city;
          c.append(ttl);
          const lb=document.createElementNS(NS,'text');
          const crowded=placed.some(q=>Math.hypot(q[0]-g.x,q[1]-g.y)<18);
          placed.push([g.x,g.y]);
          const nearRight=g.x>VW*0.70, nearLeft=g.x<VW*0.12;
          lb.setAttribute('x',nearRight?g.x-12:(nearLeft?g.x+12:g.x+(crowded?14:0)));
          lb.setAttribute('y',g.y+(crowded?4:-15));
          lb.setAttribute('text-anchor',nearRight?'end':(nearLeft?'start':'middle'));
          lb.setAttribute('class','us-pin-label');
          const short=g.city_cn||(g.city||'').split(',')[0];
          lb.textContent=g.names.length>1?short+' '+g.names.length:short;
          grp.append(c,lb);
          grp._card={g,recs};
          grp.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openVendorCard(g,recs);}});
          vp.append(grp);
        });
        /* ---------- 平移 / 缩放 ---------- */
        const view={x:0,y:0,k:1};
        const KMIN=1,KMAX=8;
        const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
        let suppressClick=false;
        const apply=()=>{
          vp.setAttribute('transform',`translate(${view.x.toFixed(2)} ${view.y.toFixed(2)}) scale(${view.k.toFixed(4)})`);
          cv.classList.toggle('is-zoomed',view.k>1.01);
          if(cv._syncCtrl)cv._syncCtrl();
        };
        const clampPan=()=>{
          // 留出 pad 边距，避免引脚标签贴边被裁剪
          const padX=VW*0.10,padY=VH*0.10;
          const minX=padX-VW*view.k,maxX=-padX;
          const minY=padY-VH*view.k,maxY=-padY;
          view.x=view.k<=1.001?0:clamp(view.x,minX,maxX);
          view.y=view.k<=1.001?0:clamp(view.y,minY,maxY);
        };
        const toWorld=evt=>{
          const pt=cv.createSVGPoint();pt.x=evt.clientX;pt.y=evt.clientY;
          const mtx=cv.getScreenCTM();
          if(!mtx)return {x:VW/2,y:VH/2};
          const q=pt.matrixTransform(mtx.inverse());
          return {x:q.x,y:q.y};
        };
        const zoomAt=(cx,cy,factor)=>{
          const nk=clamp(view.k*factor,KMIN,KMAX);
          if(Math.abs(nk-view.k)<1e-4)return;
          const f=nk/view.k;
          view.x=cx-(cx-view.x)*f;
          view.y=cy-(cy-view.y)*f;
          view.k=nk;clampPan();apply();
        };
        const zoomCenter=factor=>{zoomAt(VW/2,VH/2,factor);};
        const resetView=()=>{view.x=0;view.y=0;view.k=1;apply();};
        /* 供方点位很少时自动放大到其分布范围，避免整张美国地图只有一小簇点 */
        (function fitSupply(){
          const pts=[...groups.values()].filter(g=>g._hasSupply);
          if(pts.length<2)return;
          const xs=pts.map(p=>p.x), ys=pts.map(p=>p.y);
          const x0=Math.min.apply(null,xs), x1=Math.max.apply(null,xs);
          const y0=Math.min.apply(null,ys), y1=Math.max.apply(null,ys);
          const padX=Math.max(90,VW*0.18), padY=Math.max(90,VH*0.18);
          const needW=Math.max(150,(x1-x0)+padX*2), needH=Math.max(150,(y1-y0)+padY*2);
          const k=Math.min(KMAX,Math.min(VW/needW,VH/needH));
          if(k<=1.15)return;
          const cx=(x0+x1)/2, cy=(y0+y1)/2;
          view.k=k; view.x=VW/2-cx*k; view.y=VH/2-cy*k;
          clampPan(); apply();
        })();
        cv.addEventListener('wheel',e=>{
          e.preventDefault();
          const p=toWorld(e);
          zoomAt(p.x,p.y,e.deltaY<0?1.18:1/1.18);
        },{passive:false});
        let drag=null;
        cv.addEventListener('pointerdown',e=>{
          if(e.button!==0&&e.pointerType==='mouse')return;
          const hit=e.target&&e.target.closest?e.target.closest('.us-pin-g'):null;
          drag={sx:e.clientX,sy:e.clientY,ox:view.x,oy:view.y,moved:0,id:e.pointerId,hit:hit};
          try{cv.setPointerCapture(e.pointerId);}catch(_){}
          cv.classList.add('is-panning');
        });
        cv.addEventListener('pointermove',e=>{
          if(!drag)return;
          const dx=e.clientX-drag.sx,dy=e.clientY-drag.sy;
          drag.moved=Math.max(drag.moved,Math.hypot(dx,dy));
          if(view.k<=1.001)return;
          const scale=VW/Math.max(1,cv.clientWidth||VW);
          view.x=drag.ox+dx*scale;
          view.y=drag.oy+dy*scale;
          clampPan();apply();
        });
        const endDrag=()=>{
          if(!drag)return;
          const {moved,hit,id}=drag;
          try{cv.releasePointerCapture(id);}catch(_){}
          drag=null;cv.classList.remove('is-panning');
          if(moved>4){suppressClick=true;setTimeout(()=>{suppressClick=false;},60);return;}
          if(hit&&hit._card)openVendorCard(hit._card.g,hit._card.recs);
        };
        cv.addEventListener('pointerup',endDrag);
        cv.addEventListener('pointercancel',endDrag);
        cv.addEventListener('pointerleave',endDrag);
        cv.addEventListener('dblclick',e=>{e.preventDefault();const p=toWorld(e);zoomAt(p.x,p.y,1.6);});
        cv.addEventListener('keydown',e=>{
          const step=40;
          const map={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
          if(e.key==='+'||e.key==='='){e.preventDefault();zoomCenter(1.25);}
          else if(e.key==='-'||e.key==='_'){e.preventDefault();zoomCenter(1/1.25);}
          else if(e.key==='0'){e.preventDefault();resetView();}
          else if(map[e.key]){e.preventDefault();view.x+=map[e.key][0];view.y+=map[e.key][1];clampPan();apply();}
        });
        /* 触屏双指缩放 */
        let pinch=null;
        cv.addEventListener('touchstart',e=>{
          if(e.touches.length===2){
            const [a,b]=e.touches;
            pinch={d:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),k:view.k};
          }
        },{passive:true});
        cv.addEventListener('touchmove',e=>{
          if(e.touches.length===2&&pinch){
            e.preventDefault();
            const [a,b]=e.touches;
            const d=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
            const cx=(a.clientX+b.clientX)/2,cy=(a.clientY+b.clientY)/2;
            const rect=cv.getBoundingClientRect();
            const p={x:VX+((cx-rect.left)/Math.max(1,rect.width))*VW,y:VY+((cy-rect.top)/Math.max(1,rect.height))*VH};
            zoomAt(p.x,p.y,(pinch.k*(d/Math.max(1,pinch.d)))/view.k);
          }
        },{passive:false});
        cv.addEventListener('touchend',()=>{pinch=null;});
        /* 控制条 */
        const ctrl=$('us-map-ctrl');
        if(ctrl){
          ctrl.hidden=false;
          ctrl.onclick=e=>{
            const b=e.target.closest('[data-map-act]');if(!b)return;
            const act=b.getAttribute('data-map-act');
            if(act==='in')zoomCenter(1.4);
            else if(act==='out')zoomCenter(1/1.4);
            else if(act==='reset')resetView();
          };
          cv._syncCtrl=()=>{
            const zin=ctrl.querySelector('[data-map-act="in"]');
            const zout=ctrl.querySelector('[data-map-act="out"]');
            const rst=ctrl.querySelector('[data-map-act="reset"]');
            if(zin)zin.disabled=view.k>=KMAX-1e-3;
            if(zout)zout.disabled=view.k<=KMIN+1e-3;
            if(rst)rst.disabled=view.k<=KMIN+1e-3;
          };
          cv._syncCtrl();
        }
        host.replaceChildren(cv);
        apply();
        const note=$('sc-map-note');
        if(note)note.textContent=`美国境内 ${groups.size} 个定位点，覆盖 ${new Set(m.points.flatMap(p=>(p.names&&p.names.length)?p.names:[p.name])).size} 家主体（同城合并）；橙色为已核实的供方或已授标分包，灰色为总包、联合体、顾问、业主与角色待核方。${(m.unlocated||[]).length?`另有 ${m.unlocated.length} 家总部城市待定位：${m.unlocated.join('、')}。`:''}支持拖动平移、滚轮或双指缩放、双击放大；点开查看逐项目记录与来源。`;
      }).catch(()=>{});
    }
    renderSupplierMap();
    if(data.supplier_links&&$('sc-body')){
      const links=data.supplier_links;
      $('sc-total').textContent=links.length;
      $('sc-vendors').textContent=unique(links.map(r=>r.name)).length;
      $('sc-airports').textContent=unique(links.map(r=>r.airport)).length;
      const regionOrder=['北美','欧洲','中东','亚太','南美','非洲','大洋洲','其他'];
      const present=unique(links.flatMap(r=>regionsOf(r)));
      if($('sc-region'))options($('sc-region'),['全部',...regionOrder.filter(r=>present.includes(r)),...present.filter(r=>!regionOrder.includes(r))]);
      options($('sc-airport'),['全部',...unique(links.map(r=>r.airport)).sort()]);
      const roleOrder=['安检 · 弱电专项','机电 · 电气','土建 · 结构','BHS · 输送集成','总包 · 施工管理','设计 · 工程咨询','现场 · 物流服务','现场 · 劳务运维','竞标 · 业主方'];
      options($('sc-role'),['全部',...unique(links.map(r=>r.role_group)).sort((x,y)=>roleOrder.indexOf(x)-roleOrder.indexOf(y))]);
      options($('sc-hq'),['全部',...unique(links.map(r=>r.hq_country))]);
      options($('sc-relation'),['全部',...unique(links.map(r=>r.relation_group)).sort((a,b)=>supplyGroupRank(a)-supplyGroupRank(b))]);
      options($('sc-evidence'),['全部',...unique(links.map(r=>r.evidence_level))]);
      const bind=(id,key)=>{const el=$(id);if(el)el.addEventListener('change',e=>{supplyState[key]=e.target.value;renderSupply();});};
      bind('sc-region','region');bind('sc-airport','airport');bind('sc-role','role');bind('sc-hq','hq');bind('sc-relation','relation');bind('sc-evidence','evidence');
      $('sc-q').addEventListener('input',e=>{supplyState.q=e.target.value;renderSupply();});
      if($('sc-supply-only'))$('sc-supply-only').addEventListener('change',e=>{supplyState.supplyOnly=e.target.checked;renderSupply();});
      if($('sc-us-only'))$('sc-us-only').addEventListener('change',e=>{supplyState.usOnly=e.target.checked;renderSupply();});
      $('sc-reset').addEventListener('click',()=>{
        Object.assign(supplyState,{region:'全部',airport:'全部',role:'全部',hq:'全部',relation:'全部',evidence:'全部',q:'',supplyOnly:false,usOnly:true});
        if($('sc-supply-only'))$('sc-supply-only').checked=false;
        ['sc-region','sc-airport','sc-role','sc-hq','sc-relation','sc-evidence'].forEach(id=>{if($(id))$(id).value='全部';});
        $('sc-q').value='';
        if($('sc-supply-only'))$('sc-supply-only').checked=false;
        if($('sc-us-only'))$('sc-us-only').checked=true;
        renderSupply();
      });
      if($('sc-export')){
        $('sc-export').addEventListener('click',()=>{
          const rows=supplyRows||[];
          if(!rows.length){alert('当前筛选没有可导出的记录');return;}
          if(!window.XlsxLite){alert('导出组件未加载，请刷新页面重试');return;}
          const headers=['供应商','与范德兰德关系','负责环节','项目','机场','参与时间','金额','金额口径','供应商属地','总部','证据级别','待核实','说明','消息来源'];
          const data=rows.map(r=>[r.name,r.relation_group,r.role_group,r.project,r.airport,projectStatus(r).t,r.period,r.amount,
            r.amount_basis,r.hq_country,r.hq,r.evidence_level,r.todo||'',r.summary,r.source_url]);
          const filters=[['导出时间',new Date().toLocaleString('zh-CN')],
            ['区域',supplyState.region],['项目机场',supplyState.airport],['负责环节',supplyState.role],
            ['供应商属地',supplyState.hq],['与范德兰德关系',supplyState.relation],['证据级别',supplyState.evidence],
            ['关键词',supplyState.q||'（空）'],['仅美国供应商',supplyState.usOnly?'是':'否'],['只看供方',supplyState.supplyOnly?'是':'否'],
            ['导出条数',rows.length],['供应商家数',unique(rows.map(r=>r.name)).length],
            ['口径','金额为逐项目授标额或报价计划，不等于范德兰德合同额；金额未知一律写「未披露」']];
          const bytes=window.XlsxLite.build([
            {name:'供应链明细',rows:[headers].concat(data),widths:[26,22,18,34,8,20,12,34,12,20,22,24,60,52]},
            {name:'筛选与口径',rows:[['项目','值']].concat(filters),widths:[16,90]}
          ]);
          const d=new Date(), pad=n=>String(n).padStart(2,'0');
          const name=`范德兰德供应链_${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.xlsx`;
          const blob=new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
          const url=URL.createObjectURL(blob), a=document.createElement('a');
          a.href=url; a.download=name; document.body.appendChild(a); a.click(); a.remove();
          setTimeout(()=>URL.revokeObjectURL(url),3000);
        });
      }
      renderSupply();
    }
    if(scMode)return;
    const companyCountries=unique(data.company_locations.map(l=>l.country_code)).length;
    $('company-summary').textContent=`${data.companies.length} 家集团公司档案、${data.company_locations.length} 处公开地点，覆盖 ${companyCountries} 个国家和地区；机场项目单独跟踪`;
    $('company-kpi-files').textContent=data.companies.length;
    $('company-kpi-locations').textContent=data.company_locations.length;
    $('company-kpi-countries').textContent=companyCountries;
    $('company-kpi-subs').textContent=(data.facts.find(f=>f.id==='F13')?.value.match(/\d+/)?.[0])||'71';
    options($('company-region'),unique(data.company_locations.map(l=>l.region)));
    $('company-region').addEventListener('change',e=>selectCompanyRegion(e.target.value));
    $('company-reset').addEventListener('click',()=>selectCompanyRegion('全部'));
    $('company-zoom-in').addEventListener('click',()=>companyZoom(companyMap.scale*1.35));
    $('company-zoom-out').addEventListener('click',()=>companyZoom(companyMap.scale/1.35));
    const geo=window.__WORLD__||await fetch('world-110m-lite.json').then(r=>{if(!r.ok)throw Error('地图数据不可用');return r.json();});drawMap(geo);drawCompanyMap(geo);
  }

  function due(s) {
    if(!s.last_checked)return true;
    const now=Date.parse(data.asof+'T00:00:00Z'),last=Date.parse(s.last_checked);
    return Number.isFinite(last)&&now-last>=s.frequency_days*86400000;
  }
  function tracking() {
    const aliases=data.entity_aliases||[];
    if($('corporate-timeline')&&data.corporate_events){
      const timeline=$('corporate-timeline');
      const events=[...data.corporate_events].sort((a,b)=>a.event_date.localeCompare(b.event_date)||a.id.localeCompare(b.id));
      if($('corporate-summary'))$('corporate-summary').textContent=`${events.length} 个关键节点 · 从创立、机场业务并购到 2026 年最新并表披露；这不是所有法人变更的完整登记册。`;
      timeline.replaceChildren(...events.map(e=>{
        const card=document.createElement('article');card.className='timeline-event';
        const moneyBlock=e.money_display?`<div class="evidence-money"><strong>US$${compactMoney(e.money_display.usd_m)}m</strong><small>≈ ¥${compactMoney(e.money_display.jpy_m)}m · ${esc(fxNote())}</small><small>${esc(e.amount_basis)}</small></div>`:'';
        card.innerHTML=`<time>${esc(e.event_date)}</time><div class="timeline-event-body"><span class="timeline-type">${esc(e.event_type)}</span><h3>${esc(e.title)}</h3><p>${esc(e.summary)}</p><p class="timeline-control"><b>控制权 / 组织变化：</b>${esc(e.ownership_change)}</p><p class="timeline-airport"><b>与机场业务的关系：</b>${esc(e.airport_relevance)}</p>${moneyBlock}${links(e.source_ids)}</div>`;
        return card;
      }));
    }
    if($('alias-block')){
      $('alias-block').innerHTML=aliases.length?`<h3>附：签约主体与别名对照表</h3><p class="alias-intro">范德兰德并不总用「Vanderlande」签约。检索合同足迹时必须按下表扩词，否则会漏掉整段历史；同一主体的一律归并计数，不重复计入台账。</p><div class="alias-table-wrap"><table class="alias-table"><thead><tr><th>签约名 / 别名</th><th>对应法人</th><th>类型</th><th>属地与说明</th><th>依据</th></tr></thead><tbody>${aliases.map(a=>`<tr><td><b>${esc(a.alias)}</b></td><td>${esc(a.canonical)}</td><td><span class="alias-type">${esc(a.alias_type||'别名')}</span></td><td>${esc(a.jurisdiction||'')}${a.note?` · ${esc(a.note)}`:''}</td><td>${links(a.source_ids)}</td></tr>`).join('')}</tbody></table></div>`:'';
    }
    const ledger=data.project_ledger||[];
    const countResult=r=>ledger.filter(x=>x.result===r).length;
    $('ledger-won').textContent=countResult('中标');
    $('ledger-done').textContent=countResult('完成');
    $('ledger-lost').textContent=countResult('未中');
    $('ledger-open').textContent=countResult('在投');
    if($('ledger-pending'))$('ledger-pending').textContent=countResult('待定标');
    if($('ledger-legacy'))$('ledger-legacy').textContent=countResult('存量在位');
    options($('ledger-result'),['全部','中标','完成','未中','在投','待定标','存量在位']);
    options($('ledger-region'),['全部',...unique(ledger.map(x=>x.region)).sort((a,b)=>a.localeCompare(b,'zh-CN'))]);
    const renderLedger=()=>{
      const res=$('ledger-result').value, region=$('ledger-region').value, period=$('ledger-period').value, q=$('ledger-search').value.trim().toLowerCase();
      const inPeriod=y=>period==='全部'||(period==='近两年'?y>=2025:period==='2020s'?(y>=2020&&y<2025):(y>0&&y<2020));
      const rows=ledger.filter(x=>(res==='全部'||x.result===res)&&(region==='全部'||x.region===region)&&inPeriod(x.year||0)&&[x.iata,x.airport,x.country,x.region,x.category,x.title,x.summary,x.role,x.result].join(' ').toLowerCase().includes(q))
        .sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(a.iata||'').localeCompare(String(b.iata||'')));
      const tally=r=>rows.filter(x=>x.result===r).length;
      $('ledger-summary').textContent=`显示 ${rows.length} / ${ledger.length} 条 · 中标 ${tally('中标')} · 完成 ${tally('完成')} · 未中 ${tally('未中')} · 在投 ${tally('在投')} · 待定标 ${tally('待定标')} · 存量在位 ${tally('存量在位')}；一个采购包只记一条，存量在位不计入投标足迹。`;
      $('ledger-list').replaceChildren(...rows.map(o=>{
        const cls=o.result==='未中'?'disputed':o.result==='完成'?'done':o.result==='中标'?'confirmed':o.result==='待定标'?'pending':o.result==='存量在位'?'legacy':'observed';
        const tr=document.createElement('tr');tr.className='lg-row';
        tr.innerHTML=`<td class="lg-airport"><b>${esc(o.airport||'—')}</b><div class="lg-title">${esc(o.title||'')}</div><small>${esc(o.iata||'—')} · ${esc(o.country||'')} · ${esc(o.category||'')}</small></td><td><span class="outcome-badge ${cls}">${esc(o.result)}</span></td><td>${esc(o.date||'日期未披露')}</td><td>${esc(o.role||'—')}</td><td class="lg-money">${o.amount_m?`US$${compactMoney(o.amount_m)}m<small>${esc(o.amount_basis||'未披露')}</small>`:'未披露'}</td><td>${esc(o.confidence||'—')}</td>`;
        tr.addEventListener('click',()=>{
          const next=tr.nextElementSibling;
          if(next&&next.classList.contains('sc-detail')){next.remove();tr.classList.remove('open');return;}
          tr.classList.add('open');
          const d=document.createElement('tr');d.className='sc-detail';
          d.innerHTML=`<td colspan="6"><p>${esc(o.summary||'')}</p><div class="sc-meta"><span>区域：${esc(o.region||'—')}</span><span>国家：${esc(o.country||'—')}</span><span>类别：${esc(o.category||'—')}</span>${o.amount_m?`<span>金额口径：${esc(o.amount_basis||'未披露')}</span>`:''}</div><div class="lg-src">${links(o.source_ids)}</div></td>`;
          if(o.project_id){const pr=data.projects.find(x=>x.id===o.project_id);if(pr){const b=document.createElement('button');b.type='button';b.className='award-detail-button';b.textContent='打开项目独立资料卡';b.addEventListener('click',ev=>{ev.stopPropagation();showProject(pr);});d.querySelector('td').append(b);}}
          tr.after(d);
        });
        return tr;
      }));
      if(!rows.length)$('ledger-list').innerHTML='<tr><td colspan="6" class="lg-empty">没有符合条件的记录，调整筛选后重试。</td></tr>';
    };
    ['ledger-result','ledger-region','ledger-period'].forEach(id=>$(id).addEventListener('change',renderLedger));
    $('ledger-search').addEventListener('input',renderLedger);
    renderLedger();

    const renderSources=()=>{
      const q=$('source-search').value.trim().toLocaleLowerCase(),status=$('source-filter').value;
      const filtered=data.sources.filter(s=>[s.id,s.title,s.publisher,s.category,s.kind,s.country_code,s.note].join(' ').toLocaleLowerCase().includes(q)&&(status==='全部'||(status==='外部'?/^https:\/\//.test(s.url):status==='待复查'?due(s):!!s.last_checked)));
      filtered.sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id));
      $('source-result').textContent=`显示 ${filtered.length} / ${data.sources.length} 条；“待复查”依据快照日期和 frequency_days 计算。`;
      const root=$('source-list');root.replaceChildren();
      filtered.forEach(s=>{const item=document.createElement('div');item.className='resource-item';item.innerHTML=`<a href="${safe(s.url)}" target="_blank" rel="noopener noreferrer" data-source-id="${esc(s.id)}"><b>${esc(s.id)} · ${esc(s.title)}</b><small>${esc(s.publisher)} / ${esc(s.kind)} / ${esc(s.category)} / ${s.priority} 级优先 / 每 ${s.frequency_days} 天 · ${s.last_checked?'上次核查 '+esc(s.last_checked.slice(0,10)):'本轮待核查'}</small></a><div><span>${due(s)?'待复查':'已登记'} ${s.access_status==='blocked'?'· 受限':''}</span><button type="button" class="report-link" data-report-source="${esc(s.id)}">报告问题</button></div>`;root.append(item);});
    };
    $('source-search').addEventListener('input',renderSources);$('source-filter').addEventListener('change',renderSources);renderSources();refreshReportSummary();
  }
  function comparison() {
    const root=$('comparison-list');
    data.comparisons.forEach(c=>{const row=document.createElement('article');row.className='comparison-row';row.innerHTML=`<h3>${esc(c.dimension)}</h3><p>${esc(c.rival)}</p><p>${esc(c.us)}</p><p class="readout">${esc(c.readout)}<small>证据把握：${esc(c.confidence)} · 分析判断</small>${links(c.source_ids)}</p>`;root.append(row);});
  }
  const loadIntel=()=>window.__INTEL__?Promise.resolve(window.__INTEL__):fetch('intel.json').then(r=>{if(!r.ok)throw Error(`HTTP ${r.status}`);return r.json();});
  loadIntel().then(d=>{data=d;dialogSetup();setupLinkReports();const page=document.body.dataset.page;if(page==='about')return about();if(page==='tracking')return tracking();if(page==='comparison')return comparison();}).catch(err=>{const main=document.querySelector('main');const box=document.createElement('p');box.className='scope-note';box.textContent=`数据载入失败：${err.message}。请核对站点数据快照。`;main.prepend(box);});
})();

/* 页面左侧分区导轨：随滚动点亮当前区块 */
(function () {
  const rail = document.querySelector('.section-rail');
  if (!rail) return;
  const links = [...rail.querySelectorAll('a')];
  const targets = links.map(a => document.getElementById(a.dataset.target)).filter(Boolean);
  if (!targets.length) return;
  const setActive = id => links.forEach(a => a.classList.toggle('active', a.dataset.target === id));
  const update = () => {
    const probe = window.scrollY + window.innerHeight * 0.34;
    let current = null;
    targets.forEach(sec => {
      const top = sec.getBoundingClientRect().top + window.scrollY;
      if (top <= probe) current = sec.id;
    });
    setActive(current || targets[0].id);
  };
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  links.forEach(a => a.addEventListener('click', e => {
    const t = document.getElementById(a.dataset.target);
    if (!t) return;
    e.preventDefault();
    window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - 70, behavior: 'smooth' });
    setActive(a.dataset.target);
  }));
  update();
})();
