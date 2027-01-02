// V25.2 · Vento e deslocamento estimado de nuvens para a cidade selecionada.
(() => {
  'use strict';
  const levels=[850,700,500,300];
  const compass=['N','NE','L','SE','S','SO','O','NO'];
  const cardinal=angle=>compass[Math.round(angle/45)%8];
  const variables=['wind_speed_10m','wind_direction_10m',...levels.flatMap(p=>
    ['wind_speed','wind_direction','cloud_cover','geopotential_height'].map(v=>v+'_'+p+'hPa'))];

  function vector(speed,from) {
    if(!Number.isFinite(speed)||speed<0) return {status:'missing'};
    if(speed<1) return {status:'calm',speed};
    if(!Number.isFinite(from)||from<0||from>360) return {status:'missing',speed};
    // O rumo meteorológico dá a origem. A ponta da seta indica o destino.
    const to=(from+180)%360;
    return {status:'ok',speed,from:from%360,to,route:cardinal(from)+' → '+cardinal(to)};
  }
  function cloud(row,elevation){
    if(!Number.isFinite(elevation)) return {status:'missing'};
    let best;
    for(const level of levels){
      const suffix='_'+level+'hPa';
      const height=row['geopotential_height'+suffix],cover=row['cloud_cover'+suffix];
      if(!Number.isFinite(height)||height<=elevation||!Number.isFinite(cover)||cover<0||cover>100) continue;
      if(!best||cover>best.cover) best={level,cover,height:height-elevation,suffix};
    }
    if(!best) return {status:'missing'};
    if(best.cover<20) return {status:'sparse'};
    const wind=vector(row['wind_speed'+best.suffix],row['wind_direction'+best.suffix]);
    return {...wind,level:best.level,height:best.height,cover:best.cover};
  }
  function hourly(data,key){
    const h=data?.hourly;
    if(!Array.isArray(h?.time)) return null;
    const i=h.time.indexOf(key.slice(0,13)+':00');
    if(i<0) return null;
    return Object.fromEntries(['time',...variables].map(v=>[v,h[v]?.[i]]));
  }
  function recent(current,key){
    const age=Date.parse(key+'Z')-Date.parse(current?.time+'Z');
    return age>=0 && age<30*60000;
  }

  function install(cityNow){
    const $=id=>document.getElementById(id);
    const text=(id,value)=>{if($(id).textContent!==value) $(id).textContent=value;};
    $('flowPanel').hidden=false;
    const visible={wind:true,cloud:true};
    let profile=null,request=0,loading=false,historyTime=null,loadedAt=0;
    function paintOne(id,v,time,source){
      const arrow=$(id+'Needle'),button=$(id+'Layer');
      const valid=v.status==='ok';
      const reason={missing:'Sem direção',calm:'Calmaria',sparse:'Pouca cobertura',loading:'Consultando…'};
      const route=valid?v.route:reason[v.status];
      const speed=Number.isFinite(v.speed)?Math.round(v.speed)+' km/h':'';
      const subtitle=[speed,time?.slice(11,16),source].filter(Boolean).join(' · ');
      text(id+'Route',route);
      text(id+'Reading',subtitle||'—');
      button.disabled=!valid;
      button.setAttribute('aria-pressed', String(valid && visible[id]));
      const name=id==='wind'?'Vento a 10 metros':'Nuvens, direção estimada';
      button.setAttribute('aria-label',name+' · '+route.replace(' → ',' para ')+' · '+subtitle);
      arrow.style.display=valid && visible[id]?'':'none';
      if(valid){
        arrow.setAttribute('transform','rotate('+v.to+' 50 50)');
        $(id+'Icon').style.transform='rotate('+v.to+'deg)';
      }
      $(id+'Icon').style.visibility=valid?'visible':'hidden';
      return valid && visible[id];
    }
    function paint(){
      const city=cityNow(), key=zonedMinuteKey(historyTime?new Date(historyTime*1000):new Date());
      const fresh=Date.now()-loadedAt<30*60000;
      const row=fresh?hourly(profile,key):null;
      const current=lastData?.city?.id===city.id ? lastData.current : null;
      const useCurrent=!historyTime && recent(current,key)&&Number.isFinite(current?.wind_speed_10m);
      const source=useCurrent?current:row;
      const absent={status:loading?'loading':'missing'};
      const wind=source?vector(source.wind_speed_10m,source.wind_direction_10m):absent;
      const clouds=row?cloud(row,profile.elevation):absent;
      const a=paintOne('wind',wind,source?.time,useCurrent && cachedForecast?'salvo':'');
      const b=paintOne('cloud',clouds,row?.time,clouds.level?clouds.level+' hPa':'');
      $('flowCompass').hidden=!(a||b);
      text('flowCity',city.name);
      text('flowPeriod',historyTime?'Histórico · '+key.slice(8,10)+'/'+key.slice(5,7)+' · BRT':'Agora · BRT');
      const surface=vector(current?.wind_speed_10m,current?.wind_direction_10m);
      text('windFrom',surface.status==='ok' && recent(current,zonedMinuteKey())?'De '+cardinal(surface.from)+' para '+cardinal(surface.to):'');
    }
    async function reload(){
      const serial=++request,city=cityNow();
      loading=true;
      paint();
      const query=new URLSearchParams({
        latitude:city.lat,longitude:city.lon,timezone:TZ,wind_speed_unit:'kmh',
        hourly:variables.join(','),past_hours:'3',forecast_hours:'2'
      });
      try{
        const data=await fetchJSON('https://api.open-meteo.com/v1/forecast?'+query,11000);
        if(serial!==request||cityNow().id!==city.id) return;
        profile=data;loadedAt=Date.now();
      }catch{
        if(serial===request) profile=null;
      }finally{
        if(serial===request){loading=false;paint();}
      }
    }
    for(const id of ['wind','cloud']){
      $(id+'Layer').onclick=()=>{visible[id]=!visible[id];paint();};
    }
    document.addEventListener('radar:city',()=>{
      profile=null;historyTime=null;
      reload();
    });
    document.addEventListener('radar:weather',paint);
    $('refreshBtn').addEventListener('click',reload);
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden && !loading && Date.now()-loadedAt>=15*60000) reload();
      else paint();
    });
    setInterval(paint,60000);
    setInterval(()=>{if(!document.hidden) reload();},15*60000);
    reload();
    return {frame(time){historyTime=time;paint();}};
  }
  const api={vector,cloud,hourly,recent,install};
  if(typeof module!=='undefined' && module.exports) module.exports=api;
  else window.RadarDirections=api;
})();
