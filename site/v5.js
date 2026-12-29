(() => {
  const CITY_ID = 'guarda-mor-mg';
  const DATA_URL = document.documentElement.classList.contains('native-app')
    ? 'https://douglassnake.github.io/radar-guardamor/data/guardamor/v5.json' : './data/guardamor/v5.json';
  let sequence = 0, failed = false;
  const age = stamp => (Date.now() - Date.parse(stamp)) / 60000;
  const fresh = t => age(t) >= 0 && age(t) <= 120;
  const localTime = stamp => new Date(stamp).toLocaleString('pt-BR',{
    timeZone:'America/Sao_Paulo', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'
  });
  const el = id => document.getElementById(id);
  let latestServer = null;
  let weightsHash = '{}';

  function cityId() {
    try { return currentCity?.id || CITY_ID; } catch (_) { return CITY_ID; }
  }
  function numberValue(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function fmt(v, d=1, suffix='') {
    const n = numberValue(v);
    return n !== null ? `${n.toFixed(d)}${suffix}` : '—';
  }
  function pct(v) {
    const n = numberValue(v);
    return n !== null ? `${Math.round(n*100)}%` : '—';
  }
  function currentRainPeak() {
    try { return numberValue(lastData?.consensus?.rainPeak) ?? NaN; } catch (_) { return NaN; }
  }
  function idfReturnYears(intensity, minutes=60) {
    if (!Number.isFinite(intensity) || intensity <= 0) return null;
    const a=778.7,b=0.1834,c=10,d=0.7399;
    return Math.pow((intensity*Math.pow(minutes+c,d))/a,1/b);
  }
  function returnLabel(T) {
    if (!Number.isFinite(T)) return '—';
    if (T < 2) return '< 2 anos';
    if (T > 100) return '> 100 anos';
    return `~${T < 10 ? T.toFixed(1) : Math.round(T)} anos`;
  }
  function ensurePanel() {
    if (el('v5Panel')) return el('v5Panel');
    const anchor=el('v4Panel');
    if (!anchor) return null;
    const section=document.createElement('section');
    section.id='v5Panel';
    section.className='v4-panel v5-panel glass';
    section.innerHTML=`
      <div class="section-title"><h2>Calibração local</h2><span id="v5Status" class="muted">carregando servidor…</span></div>
      <div class="v5-source" id="v5Source"><strong>Observação</strong><span>verificando fonte oficial…</span></div>
      <div class="v4-index-grid v5-index-grid">
        <article class="v4-index"><span>IDF 1 h</span><strong id="v5Return">—</strong><small>tempo de retorno</small></article>
        <article class="v4-index"><span>Pico previsto</span><strong id="v5Peak">—</strong><small>mm/h</small></article>
        <article class="v4-index"><span>Verificações</span><strong id="v5Checks">—</strong><small>servidor</small></article>
        <article class="v4-index"><span>Oficiais chuva</span><strong id="v5Official">—</strong><small>amostras</small></article>
      </div>
      <div class="v5-idf"><strong>Estação Guarda-Mor 01747005 • CPRM/SGB</strong><span>Operação desde 1973 • série IDF 1974–2018</span><code>i = 778,7 × T^0,1834 / (t + 10)^0,7399</code></div>
      <div class="section-title"><h2 style="font-size:14px">Desempenho dos modelos</h2><span class="muted">MAE • RMSE • eventos</span></div>
      <div class="v4-weight-wrap"><table><thead><tr><th>Modelo</th><th>N</th><th>MAE chuva</th><th>RMSE chuva</th><th>POD</th><th>FAR</th><th>CSI</th><th>Brier</th></tr></thead><tbody id="v5Rows"><tr><td colspan="8">Coletando…</td></tr></tbody></table></div>
      <p id="v5Weights" class="v4-history">Pesos oficiais ainda não ativos.</p>
      <p class="v4-note">Cada variável exige 20 verificações oficiais por modelo. Entram na calibração apenas estações a até 15 km do centro, com diferença de até 10 minutos do horário previsto. As medições regionais, até 100 km, servem para consulta. Os horários seguem Brasília. O Brier exibido é binário para chuva ≥ 1 mm/h.</p>`;
    anchor.insertAdjacentElement('afterend',section);
    return section;
  }
  function chosenMetric(m) {
    if ((m?.official?.rain_n || 0) > 0) return {...m.official,label:'oficial'};
    return {...(m?.all || {}),label:'provisória'};
  }
  function renderRows(data) {
    const tbody=el('v5Rows'); if(!tbody) return;
    tbody.innerHTML=['ECMWF','GFS','ICON'].map(name=>{
      const m=chosenMetric(data.metrics?.[name]);
      return `<tr><td>${name}<small class="v5-kind">${m.label}</small></td><td>${m.rain_n ?? 0}</td><td>${fmt(m.mae_rain,1,' mm')}</td><td>${fmt(m.rmse_rain,1,' mm')}</td><td>${pct(m.pod)}</td><td>${pct(m.far)}</td><td>${pct(m.csi)}</td><td>${fmt(m.brier,3)}</td></tr>`;
    }).join('');
  }
  function applyWeights(data) {
    window.RADAR_V5_WEIGHTS ||= {};
    window.RADAR_V5_WEIGHTS[CITY_ID] ||= {};
    for (const metric of ['rain','gust']) {
      const incoming=data.weights?.[metric];
      if (incoming?.active && incoming.values) {
        window.RADAR_V5_WEIGHTS[CITY_ID][metric]={active:true,values:incoming.values};
      } else {
        delete window.RADAR_V5_WEIGHTS[CITY_ID][metric];
      }
    }
    const active = window.RADAR_V5_WEIGHTS[CITY_ID];
    const h=JSON.stringify(active);
    if (h!==weightsHash) {
      weightsHash=h;
      setTimeout(()=>{ try { if (cityId()===CITY_ID && typeof loadWeather==='function') loadWeather(); } catch (_) {} },350);
    }
  }
  function stationStatus(data) {
    const recent = data?.release === 23 && fresh(data.generated_at);
    const obs = recent && data.observations?.find(o=>o.official && o.station && fresh(o.time) &&
      Number.isFinite(o.rain) && o.rain >= 0 && o.station.distance_km <= 100);
    const rain = el('qRain'), note = el('qRainNote');
    const [label, detail] = el('v5Source').children;
    const networks = Object.entries(data?.quality?.networks || {}).map(([k,v]) => k + " " + v).join(" · ");
    rain.dataset.warn = String(!obs?.local || failed);
    if (obs) {
      const s = obs.station;
      rain.textContent = fmt(obs.rain,1," mm").replace(".",",") + (obs.local ? " · local" : " · regional");
      note.textContent = s.network + " · " + s.name + " · " + fmt(s.distance_km,1," km") + " · " + localTime(obs.time);
      label.textContent = obs.local ? "Estação local" : "Estação regional";
      detail.textContent = rain.textContent + " em 1 h · " + note.textContent + (obs.local ? "" : " · fora da calibração") +
        (Number.isFinite(obs.gust) ? " · rajada de " + fmt(obs.gust,1," km/h") : "");
    } else {
      rain.textContent = "Sem medição recente";
      note.textContent = !recent && data ? "Coleta desatualizada" : "Sem leitura válida em até 100 km";
      label.textContent = "Sem chuva medida disponível";
      detail.textContent = "Dados ausentes não indicam tempo seco.";
    }
    if (failed) note.textContent += " · falha na atualização";
    if (networks) detail.textContent += "\n" + networks;
    applyWeights(recent ? data : {});
    return recent;
  }
  function renderLive() {
    const panel=ensurePanel(); if(!panel) return;
    panel.hidden=cityId()!==CITY_ID;
    el("qStation").hidden=panel.hidden;
    if (panel.hidden) return;
    const peak=currentRainPeak();
    el('v5Peak').textContent=Number.isFinite(peak)?peak.toFixed(1):'—';
    el('v5Return').textContent=returnLabel(idfReturnYears(peak,60));
    const d=latestServer;
    if (!d && !failed) return;
    const recent=stationStatus(d);
    if (!d) {
      el('v5Status').textContent='servidor indisponível';
      return;
    }
    el('v5Checks').textContent=d.counts?.verifications ?? 0;
    el('v5Official').textContent=d.counts?.official_rain ?? 0;
    el('v5Status').textContent=(recent ? 'Coleta ' : 'Desatualizado · ') + localTime(d.generated_at);
    renderRows(d);
    if (!recent) {
      el('v5Weights').textContent='Pesos iniciais · aguardando nova coleta';
      return;
    }
    const rain=d.weights?.rain;
    const gust=d.weights?.gust;
    const status=[];
    if (rain?.active) {
      const parts=Object.entries(rain.values||{}).map(([k,v])=>`${k} ${Math.round(v*100)}%`);
      status.push(`chuva ativa: ${parts.join(' • ')}`);
    } else {
      status.push(`chuva aguardando: ${rain?.reason || 'coleta em andamento'}`);
    }
    if (gust?.active) {
      const parts=Object.entries(gust.values||{}).map(([k,v])=>`${k} ${Math.round(v*100)}%`);
      status.push(`rajada ativa: ${parts.join(' • ')}`);
    } else {
      status.push(`rajada aguardando observação oficial`);
    }
    el('v5Weights').textContent=`Pesos oficiais V5 • ${status.join(' • ')}.`;
  }
  async function fetchServer() {
    ensurePanel();
    const token=++sequence;
    renderLive();
    if (cityId()!==CITY_ID) return;
    try {
      const data = await fetchJSON(DATA_URL,12000);
      if (token !== sequence) return;
      if (data?.city?.id !== CITY_ID || !Number.isFinite(Date.parse(data.generated_at)) || !data.metrics)
        throw new Error('Coleta inválida');
      latestServer=data;
      failed=false;
    } catch (e) {
      if (token !== sequence) return;
      failed=true;
      console.warn('Coleta',e);
    }
    renderLive();
  }

  if (typeof render==='function') {
    const original=render;
    render=function(data,cached=false){ original(data,cached); setTimeout(renderLive,120); };
  }
  document.addEventListener('radar:city',fetchServer);
  setInterval(renderLive,60000);
  el('refreshBtn')?.addEventListener('click',()=>setTimeout(fetchServer,400));
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',()=>{ensurePanel();fetchServer();},{once:true});
  else { ensurePanel(); fetchServer(); }
  setInterval(fetchServer,10*60*1000);
})();
