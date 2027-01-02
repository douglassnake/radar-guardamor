(() => {
  const $ = id => document.getElementById(id);
  const clamp = (v,a=0,b=100) => Math.max(a,Math.min(b,Number(v)||0));
  const TILE = 256;
  const MAX_RADAR = 7;
  let directions, tracker, view, radarFrames = [];
  let stage = null, baseLayer = null, radarA = null, radarB = null, marker = null;
  let front = 'A', ownTimer = null, ownDelay = 850, ownIndex = 0;
  let renderToken = 0, baseKey = '';

  function cityNow(){
    return (typeof currentCity !== 'undefined' && currentCity)
      ? currentCity
      : {name:'Guarda-Mor',lat:-17.770833,lon:-47.097778};
  }

  function setMetricIcons(){
    const icons={tempNow:'🌡️',humidityNow:'💧',windNow:'💨',gustNow:'🌬️',rain6:'🌧️',gust6:'💨',cape6:'⚡',dew6:'💧'};
    Object.entries(icons).forEach(([id,icon])=>{
      const el=$(id)?.closest('.metric');
      if(el) el.dataset.icon=icon;
    });
  }

  function updateRiskGauge(){
    const badge=$('riskBadge');
    const level=Number($('riskLevel')?.textContent);
    if(badge && Number.isFinite(level)) badge.style.setProperty('--gauge-pct',`${clamp(level/4*100)}%`);
  }

  function updateV4Bars(){
    ['v4RainIndex','v4GustIndex','v4ConvIndex','v4Confidence'].forEach(id=>{
      const value=parseFloat($(id)?.textContent?.replace(',','.'));
      const card=$(id)?.closest('.v4-index');
      if(card && Number.isFinite(value)) card.style.setProperty('--visual-pct',clamp(value));
    });
  }

  function updateModelBars(){
    document.querySelectorAll('.model-card').forEach(card=>{
      const name=card.querySelector('h3')?.textContent?.trim();
      if(name) card.dataset.model=name;
      const stats=[...card.querySelectorAll('.model-stat strong')]
        .map(x=>parseFloat(x.textContent.replace(',','.'))).filter(Number.isFinite);
      const score=Math.max(clamp((stats[0]||0)/25*100),clamp((stats[1]||0)/70*100),clamp((stats[2]||0)/2500*100));
      card.style.setProperty('--model-width',`${Math.max(10,score)}%`);
    });
  }

  function setTextIfChanged(node, value){
    if(node && node.textContent !== value) node.textContent = value;
  }

  function makeOwnRadarPrimary(){
    const radar=$('map')?.closest('section');
    if(!radar) return;
    radar.classList.add('visual-radar-section','own-radar-section');
    const official=document.querySelector('.official-card');
    if(official && official.nextElementSibling!==radar) official.insertAdjacentElement('afterend',radar);
    const title=radar.querySelector('.section-title h2');
    setTextIfChanged(title,'Radar de precipitação');
    const card=radar.querySelector('.radar-card');
    if(card && !document.getElementById('ownRadarIdentity')){
      const identity=document.createElement('div');
      identity.id='ownRadarIdentity';
      identity.className='own-radar-identity';
      identity.innerHTML='<div><strong>IMAGEM DE RADAR</strong><span>RainViewer · horário de Brasília</span></div><span id="radarAge" class="own-radar-live">Consultando…</span>';
      card.insertBefore(identity,card.firstChild);
    }
    const source=card?.querySelector('.source-note');
    setTextIfChanged(source,'Ecos e cobertura nominal do RainViewer. A máscara de cobertura não confirma o funcionamento de cada radar. Mapa © colaboradores do OpenStreetMap.');

    const cptec=$('cptecPanel');
    const cptecTitle=cptec?.querySelector('.section-title h2');
    setTextIfChanged(cptecTitle,'Validação oficial (opcional)');
    const relabel=(id,strongText,spanText)=>{
      const a=$(id); if(!a) return;
      const s=a.querySelector('strong'), p=a.querySelector('span');
      setTextIfChanged(s,strongText); setTextIfChanged(p,spanText);
    };
    relabel('cptecRadarLink','Validar no SIGMA','abre o radar oficial');
    relabel('cptecFortraccLink','Validar no FORTRACC','trajetória oficial 0–120 min');
    relabel('cptecSigmaLink','Satélite oficial','consulta complementar');

    if(!document.getElementById('ownRadarStyles')){
      const style=document.createElement('style');
      style.id='ownRadarStyles';
      style.textContent=`
        .own-radar-section{margin-top:2px}.own-radar-section .radar-card{overflow:hidden}
        .own-radar-identity{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;background:linear-gradient(90deg,rgba(7,35,59,.98),rgba(7,27,47,.92));border-bottom:1px solid rgba(51,191,255,.22)}
        .own-radar-identity strong{display:block;font-size:11px;letter-spacing:.8px;color:#dff7ff}.own-radar-identity span{display:block;font-size:9px;color:#82a9c2;margin-top:2px}.own-radar-identity .own-radar-live{margin:0;color:#66e9c1;font-size:9px;font-weight:900;letter-spacing:.5px;white-space:nowrap}
        #map{position:relative;overflow:hidden;background:#142135;isolation:isolate}
        .own-radar-stage,.own-radar-layer{position:absolute;inset:0;overflow:hidden}.own-radar-stage{z-index:1}.own-radar-base{z-index:1}.own-radar-rain{z-index:2;transition:opacity .12s linear;pointer-events:none}.own-radar-tile{position:absolute;width:256px;height:256px;max-width:none!important;display:block;border:0;margin:0;padding:0;transform:none!important}.own-radar-marker{position:absolute;left:50%;top:50%;z-index:5;transform:translate(-50%,-50%);pointer-events:none;text-align:center}.own-radar-dot{width:14px;height:14px;border-radius:50%;background:#14a9ff;border:2px solid #fff;box-shadow:0 0 0 5px rgba(20,169,255,.18);margin:auto}.own-radar-name{display:inline-block;margin-top:7px;padding:3px 7px;border-radius:7px;background:rgba(5,20,35,.88);color:#fff;font-size:10px;font-weight:700;white-space:nowrap}.own-radar-loading{position:absolute;z-index:6;left:50%;top:50%;transform:translate(-50%,-50%);padding:7px 10px;border-radius:9px;background:rgba(5,20,35,.82);color:#cfe9ff;font-size:10px;pointer-events:none}.own-radar-loading[hidden]{display:none}
        #cptecPanel{opacity:.92}
      `;
      document.head.appendChild(style);
    }
  }

  function radarPoint(){
    const scale=2**Math.min(view.zoom,MAX_RADAR);
    return {x:view.center.x*scale,y:view.center.y*scale};
  }

  function tileImg(src,t,cors=false){
    const img=document.createElement('img');
    img.className='own-radar-tile';
    img.alt=''; img.decoding='async'; img.loading='eager'; img.draggable=false;
    img.style.left=`${t.left}px`; img.style.top=`${t.top}px`;
    if(cors) img.crossOrigin='anonymous';
    img.style.width=img.style.height=t.size+'px';
    img.src=src;
    return img;
  }

  function rebuildBase(force=false){
    if(!baseLayer) return;
    const host=$('map');
    const key=[view.center.x,view.center.y,view.zoom,host.clientWidth,host.clientHeight].join('|');
    if(!force && key===baseKey) return;
    baseKey=key;
    const previous=new Map(Array.from(baseLayer.children,img=>[img.src,img]));
    const images=view.tiles().map(t=>{
      const url=`https://tile.openstreetmap.org/${t.z}/${t.x}/${t.y}.png`;
      const img=previous.get(url) || tileImg(url,t);
      img.style.left=t.left+'px'; img.style.top=t.top+'px';
      return img;
    });
    baseLayer.replaceChildren(...images);
    loadCoverage(view.tiles(MAX_RADAR));
  }

  let coverageLayer, coverageToken=0, loadSerial=0, frameInfo=null;
  let coverageState="pending";

  function coverageLabel(state) {
    coverageState=state;
    const labels={
      pending:"Verificando cobertura…", unknown:"Cobertura não confirmada",
      outside:"Centro do mapa fora da cobertura", inside:"Centro do mapa na cobertura nominal"
    };
    $('qCoverage').textContent=labels[state];
    $('coverageLegend').textContent=labels[state]+" · Áreas escuras ficam fora da cobertura nominal. Falta de imagem não indica tempo seco.";
    radarQuality();
  }

  function loadCoverage(tiles){
    const token=++coverageToken;
    coverageLayer.replaceChildren();
    $('coverageLegend').dataset.partial="false";
    coverageLabel("pending");
    const point=radarPoint();
    const x=Math.floor(point.x), y=Math.floor(point.y);
    for(const t of tiles){
      const center=t.x===x && t.y===y;
      const img=tileImg(`https://tilecache.rainviewer.com/v2/coverage/0/${TILE}/${t.z}/${t.x}/${t.y}/0/0_0.png`,t,true);
      const timer=setTimeout(()=>failed(),8000);
      const failed=()=>{
        clearTimeout(timer);
        if(token!==coverageToken) return;
        img.remove();
        if(center) coverageLabel("unknown");
        else $('coverageLegend').dataset.partial="true";
        radarQuality();
      };
      img.onerror=failed;
      img.onload=()=>{
        clearTimeout(timer);
        if(token!==coverageToken || !img.isConnected || !center) return;
        try{
          const canvas=document.createElement('canvas');
          canvas.width=canvas.height=1;
          const ctx=canvas.getContext('2d');
          ctx.drawImage(img, Math.floor((point.x-x)*img.naturalWidth),
            Math.floor((point.y-y)*img.naturalHeight),1,1,0,0,1,1);
          const alpha=ctx.getImageData(0,0,1,1).data[3];
          coverageLabel(alpha>127 ? "outside" : alpha===0 ? "inside" : "unknown");
        }catch{ failed(); }
      };
      coverageLayer.appendChild(img);
    }
  }

  function radarQuality(){
    const el=$('qRadar'), badge=$('radarAge');
    if(!el || !badge) return;
    const f=frameInfo;
    const age=f ? Math.floor((Date.now()/1000-f.time)/60) : null;
    let label="Consultando…", warn=true;
    if(f){
      if(!f.center) label=f.ok ? "Centro sem imagem" : "Sem imagem";
      else if(f.ok<f.total) label="Imagem parcial";
      else if(!f.latest) label="Histórico";
      else if(age>25) label="Atrasado";
      else { label="Imagem recente"; warn=coverageState!=="inside"; }
      if(f.ok) label+=" · "+age+" min";
    }
    el.textContent=badge.textContent=label;
    el.dataset.warn=badge.dataset.warn=String(warn);
    const partial=$('coverageLegend').dataset.partial==="true";
    $('coverageLegend').textContent=$('qCoverage').textContent+
      (partial ? " · Máscara incompleta" : "")+
      " · Áreas escuras indicam regiões fora da cobertura nominal. Falta de imagem não indica tempo seco.";
  }

  function loadRadarTile(url,t,layer){
    return new Promise(resolve=>{
      const img=tileImg(url,t);
      let done=false;
      const finish=ok=>{if(done)return;done=true;clearTimeout(timer);if(!ok) img.remove();resolve(ok);};
      img.onload=()=>finish(true);
      img.onerror=()=>{img.remove();finish(false);};
      layer.appendChild(img);
      const timer=setTimeout(()=>finish(false),7000);
    });
  }

  async function renderOwnRadarFrame(index,keepPlaying=false){
    const frames=(typeof radarFrames!=='undefined'&&Array.isArray(radarFrames))?radarFrames:[];
    if(!stage||!frames.length) return;
    const token=++renderToken;
    tracker?.latest(false);
    ownIndex=Math.max(0,Math.min(Number(index)||0,frames.length-1));

    rebuildBase();
    const tiles=view.tiles(MAX_RADAR), f=frames[ownIndex];
    const target=front==='A'?radarB:radarA;
    const visible=front==='A'?radarA:radarB;
    target.innerHTML=''; target.style.opacity='0';
    const loading=$('ownRadarLoading'); if(loading){loading.hidden=false; loading.textContent='Carregando radar…';}
    const jobs=tiles.map(t=>loadRadarTile(`${f.host}${f.path}/256/${t.z}/${t.x}/${t.y}/2/1_0.png`,t,target));
    const results=await Promise.all(jobs);
    if(token!==renderToken) return;
    const ok=results.filter(Boolean).length;
    const point=radarPoint();
    const center=tiles.findIndex(t=>t.x===Math.floor(point.x)&&t.y===Math.floor(point.y));
    frameInfo={time:f.time,ok,total:tiles.length,center:results[center],latest:ownIndex===frames.length-1};
    radarQuality();
    tracker?.latest(frameInfo.latest && frameInfo.center);
    directions?.frame(frameInfo.latest ? null : f.time);
    target.style.opacity='.76'; visible.style.opacity='0'; front=front==='A'?'B':'A';
    if(loading){
      loading.hidden=!!frameInfo.center;
      loading.textContent='Imagem indisponível no centro';
    }
    const slider=$('radarSlider'); if(slider) slider.value=ownIndex;
    const stamp=new Date(f.time*1000).toLocaleString('pt-BR',{timeZone:TZ,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
    const time=$('radarTime');
    if(time) time.textContent=ok?`${stamp}${ownIndex===frames.length-1?' · mais recente':''}`:`${stamp} · ecos indisponíveis`;
    if(!keepPlaying) stopOwnRadar();
  }

  async function ownLoadRadar(){
    const serial=++loadSerial;
    if (coverageState==="unknown" || $('coverageLegend').dataset.partial==="true") rebuildBase(true);
    const time=$('radarTime'); if(time) time.textContent='atualizando nosso radar…';
    try{
      const j=await fetchJSON('https://api.rainviewer.com/public/weather-maps.json',10000);
      if(serial!==loadSerial) return;
      const frames=(j.radar?.past||[]).filter(f=>Number.isFinite(f.time) && f.time>0 &&
        f.time<=Date.now()/1000 && f.path).sort((a,b)=>a.time-b.time).map(f=>({...f,host:j.host}));
      if(!frames.length) throw new Error('Sem quadros de radar');
      radarFrames=frames; ownIndex=frames.length-1;
      tracker?.update(cityNow(),frames);
      const slider=$('radarSlider'); if(slider){slider.max=frames.length-1;slider.value=ownIndex;}
      if($('radarStart')) $('radarStart').textContent=new Date(frames[0].time*1000).toLocaleTimeString('pt-BR',{timeZone:TZ,hour:'2-digit',minute:'2-digit'});
      if($('radarEnd')) $('radarEnd').textContent=new Date(frames.at(-1).time*1000).toLocaleTimeString('pt-BR',{timeZone:TZ,hour:'2-digit',minute:'2-digit'})+' · mais recente';
      await renderOwnRadarFrame(ownIndex,true);

    }catch(e){
      if(serial!==loadSerial) return;
      stopOwnRadar();
      ++renderToken;
      radarFrames=[];
      tracker?.update(cityNow(),[]);
      directions?.frame(null);
      radarA.replaceChildren(); radarB.replaceChildren();
      frameInfo={ok:0,center:false};
      radarQuality();
      $('radarStart').textContent=$('radarEnd').textContent='—';
      console.warn('Nosso radar',e);
      const loading=$('ownRadarLoading'); if(loading){loading.hidden=false;loading.textContent='Fonte de radar indisponível';}
      if(time) time.textContent='nosso radar temporariamente indisponível';
    }
  }

  function stopOwnRadar(){
    if(ownTimer) clearTimeout(ownTimer);
    ownTimer=null; if($('radarPlay')) $('radarPlay').textContent='▶ Animar';
  }

  function scheduleOwnRadar(){
    if(!ownTimer) return;
    const frames=radarFrames||[]; if(frames.length<2){stopOwnRadar();return;}
    const atEnd=ownIndex>=frames.length-1;
    ownTimer=setTimeout(async()=>{
      if(document.hidden){scheduleOwnRadar();return;}
      await renderOwnRadarFrame(atEnd?0:ownIndex+1,true); scheduleOwnRadar();
    },atEnd?Math.max(1500,ownDelay*1.8):ownDelay);
  }

  function toggleOwnRadar(){
    if(ownTimer){stopOwnRadar();return;}
    const frames=radarFrames||[]; if(frames.length<2) return;
    if($('radarPlay')) $('radarPlay').textContent='⏸ Pausar';
    ownTimer=setTimeout(async()=>{await renderOwnRadarFrame(ownIndex>=frames.length-1?0:ownIndex+1,true);scheduleOwnRadar();},ownDelay);
  }

  function installOwnRadar(){
    if(stage) return;
    const host=$('map'); if(!host) return;

    stage=document.createElement('div'); stage.className='own-radar-stage';
    baseLayer=document.createElement('div'); baseLayer.className='own-radar-layer own-radar-base';
    radarA=document.createElement('div'); radarA.className='own-radar-layer own-radar-rain'; radarA.style.opacity='1';
    radarB=document.createElement('div'); radarB.className='own-radar-layer own-radar-rain'; radarB.style.opacity='0';
    marker=document.createElement('div'); marker.className='own-radar-marker'; marker.innerHTML='<div class="own-radar-dot"></div><div class="own-radar-name">Guarda-Mor</div>';
    const loading=document.createElement('div'); loading.id='ownRadarLoading'; loading.className='own-radar-loading'; loading.textContent='Carregando radar…';
    coverageLayer=document.createElement('div');
    coverageLayer.className='own-radar-layer';
    coverageLayer.style.cssText='z-index:3;opacity:.52;pointer-events:none';
    stage.append(baseLayer,radarA,radarB,coverageLayer,marker);
    host.prepend(stage);
    host.append(loading);
    function redraw(){
      ++renderToken;
      frameInfo=radarFrames.length ? null : frameInfo;
      radarA.replaceChildren(); radarB.replaceChildren();
      rebuildBase(true);
      if(radarFrames.length) renderOwnRadarFrame(ownIndex,true);
    }
    view=RadarMap.install(host,stage,marker,cityNow,redraw);
    tracker=window.EchoPanel?.install(view);
    directions=window.RadarDirections?.install(cityNow);
    rebuildBase();
    $('refreshBtn').addEventListener('click',ownLoadRadar);
    const intercept=(id,fn)=>$(id)?.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();fn();},true);
    intercept('radarPlay',toggleOwnRadar);
    intercept('radarPrev',()=>{stopOwnRadar();renderOwnRadarFrame(Math.max(0,ownIndex-1));});
    intercept('radarNext',()=>{stopOwnRadar();renderOwnRadarFrame(Math.min((radarFrames?.length||1)-1,ownIndex+1));});
    $('radarSlider')?.addEventListener('input',e=>{e.stopImmediatePropagation();stopOwnRadar();renderOwnRadarFrame(Number(e.target.value));},true);
    $('radarSpeed')?.addEventListener('change',e=>{ownDelay=Number(e.target.value)||850;if(ownTimer){stopOwnRadar();toggleOwnRadar();}},true);
    if('ResizeObserver' in window) new ResizeObserver(()=>{
      view.draw();
      redraw();
    }).observe(host);
    setInterval(ownLoadRadar,10*60*1000);
    ownLoadRadar();
    setInterval(radarQuality,60000);
    document.addEventListener("radar:city",()=>{
      stopOwnRadar();
      ownIndex=Math.max(0,radarFrames.length-1);
      tracker?.update(cityNow(),radarFrames);
      view.reset();
      if(!radarFrames.length) ownLoadRadar();
    });
  }

  function applyVisuals(){
    document.body.classList.add('visual-v6');
    setMetricIcons(); makeOwnRadarPrimary(); updateRiskGauge(); updateV4Bars(); updateModelBars();
    const now=$('tempNow')?.closest('section'); if(now) now.classList.add('visual-now-section');
    const next=$('rain6')?.closest('section'); if(next) next.classList.add('visual-next-section');
    const models=$('models')?.closest('section'); if(models) models.classList.add('visual-model-section');
    const cities=$('cityOverview')?.closest('section'); if(cities) cities.classList.add('visual-city-section');
  }

  const boot=()=>{
    document.getElementById('radarFixCss')?.remove();
    document.getElementById('radarCriticalIsolation')?.remove();
    applyVisuals(); installOwnRadar();
    let visualUpdatePending=false;
    const observer=new MutationObserver(()=>{
      if(visualUpdatePending) return;
      visualUpdatePending=true;
      requestAnimationFrame(()=>{visualUpdatePending=false;applyVisuals();});
    });
    observer.observe(document.body,{subtree:true,childList:true});
  };

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot,{once:true}); else boot();
})();
