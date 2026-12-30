(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const N=EchoTrack.SIZE, now=()=>Date.now()/1000;
  const messages={
    loading:'Analisando imagens recentes…', missing:'Imagens indisponíveis', history:'Histórico insuficiente',
    stale:'Imagem desatualizada', outside:'Centro fora da cobertura nominal', partial:'Cobertura regional insuficiente',
    empty:'Sem ecos rastreáveis até 100 km', uncertain:'Movimento ainda indefinido', local:'Eco próximo ao centro',
    approach:'Eco em aproximação', away:'Eco se afastando', passing:'Sem cruzamento confirmado',
    expired:'Janela de chegada encerrada'
  };
  const notes={
    loading:'Verificando cobertura e sequência de três quadros.',
    missing:'Não foi possível ler todas as imagens. Tente atualizar o radar.',
    history:'São necessários três quadros consecutivos, com intervalo de cerca de 10 minutos.',
    stale:'A estimativa fica suspensa quando a imagem mais recente passa de 20 minutos.',
    outside:'Não há cobertura suficiente para estimar a chegada da chuva.',
    partial:'Menos de 90% da área de análise tem cobertura nominal.',
    empty:'Nenhum eco atingiu os critérios de rastreamento na área coberta. Ainda pode chover.',
    uncertain:'Sem uma trajetória consistente nos três quadros. Acompanhe a animação.',
    local:'A borda já está a até 5 km do centro. Confira as condições no local.',
    away:'O centro do eco se afastou da cidade nos últimos quadros.',
    passing:'Não foi possível projetar a entrada no raio de 5 km nos 60 minutos após a imagem.',
    expired:'Aguarde o próximo quadro para verificar o deslocamento.'
  };
  // Reutiliza os índices Z7 da camada de mapa. Nunca recebe a posição do aparelho.
  async function mosaic(city,base,suffix,signal){
    const center=RadarMap.project(city);
    const left=Math.floor(center.x*32768)-N/2,top=Math.floor(center.y*32768)-N/2;
    const canvas=document.createElement('canvas');
    canvas.height=canvas.width=N;
    const ctx=canvas.getContext('2d');
    const jobs=[];
    async function tile(x,y){
      const url=base+'/256/7/'+((x+128)%128)+'/'+y+'/'+suffix+'.png';
      const response=await fetch(url,{signal,credentials:'omit'});
      if(!response.ok) throw Error('Bloco ausente');
      const src=URL.createObjectURL(await response.blob());
      try {
        const image=new Image();
        image.src=src;
        await image.decode();
        if(image.naturalWidth!==256 || image.naturalHeight!==256) throw Error('Dimensões inesperadas');
        ctx.drawImage(image,x*256-left,y*256-top);
      } finally {URL.revokeObjectURL(src);}
    }
    for(let y=Math.floor(top/256);y*256<top+N;y++){
      for(let x=Math.floor(left/256);x*256<left+N;x++) jobs.push(tile(x,y));
    }
    await Promise.all(jobs);
    return ctx.getImageData(0,0,N,N).data;
  }
  function install(view){
    let controller,city,frameTime,latest=false,result={state:'loading'},line=null;
    const text=(id,value)=>{if($(id).textContent!==value) $(id).textContent=value;};
    function paint(){
      if(!city) return;
      const age=(now()-frameTime)/60;
      const r=result;
      const range=EchoTrack.windowMinutes(r,age);
      let state=r.state;
      if(frameTime && (age>20 || age<0)) state='stale';
      else if(state==='approach' && !range) state='expired';
      const eta=range ? (range[0]===0?'Até '+range[1]:range.join('–'))+' min' : '—';
      const stamp=frameTime ? new Date(frameTime*1000).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'})+' BRT':'';
      text('echoTime',stamp);
      $('echoPanel').dataset.state=state;
      text('echoTitle',messages[state]+' · '+city.name);
      let note=state==='approach'?'Possível entrada no raio de 5 km em '+eta.toLowerCase()+'. Estimativa experimental.':notes[state];
      if(state===r.state && r.coverage!==undefined) note+=' Cobertura nominal de '+r.coverage+'%.';
      text('echoNote',note);
      const show=state===r.state && Number.isFinite(r.distance);
      $('echoStats').hidden=!show;
      if(show){
        text('echoDistance',Math.round(r.distance)+' km'+(r.distance>0?' · '+r.sector:''));
        text('echoDirection',r.heading?'Para '+r.heading:'—');
        text('echoSpeed',r.speed?Math.round(r.speed)+' km/h':'—');
        text('echoPeak',(r.peak>=45?'Forte':r.peak>=35?'Moderada':'Fraca')+' · '+r.peak+' dBZ');
        text('echoETA',eta);
        text('echoConfidence',r.confidence||'—');
      }
      const next=show && latest && r.path ? r.path : null;
      if(line===next) return;
      line=next;
      if(!line){view.setTrajectory(null);return;}
      const toGeo=p=>RadarMap.destination(city,Math.hypot(p.x,p.y),Math.atan2(p.x,-p.y));
      const c=line[2],t=(r.eta||0)/60;
      const end=range?toGeo({x:c.x+r.v.x*t,y:c.y+r.v.y*t}):null;
      view.setTrajectory({points:line.map(toGeo),end});
    }
    async function update(target,all){
      controller?.abort();
      const job=controller=new AbortController();
      const frames=all.slice(-3);
      city={...target};
      latest=false;
      frameTime=frames.at(-1)?.time;
      const state=frames.length?EchoTrack.timing(frames,now()):'missing';
      result={state:state||'loading'};
      paint();
      if(state) return;
      const timer=setTimeout(()=>job.abort(),15000);
      try {
        const km=2*Math.PI*6371.0088*Math.cos(city.lat*Math.PI/180)/32768;
        if(km*N/2<100){result={state:'partial'};paint();return;}
        const rgba=await mosaic(city,'https://tilecache.rainviewer.com/v2/coverage/0','0/0_0',job.signal);
        if(job!==controller) return;
        const mask=new Uint8Array(N*N);
        for(let i=0;i<mask.length;i++) mask[i]=rgba[4*i+3];
        const quality=EchoTrack.coverage(mask,km);
        if(quality.state){result=quality;paint();return;}
        const series=await Promise.all(frames.map(async f=>({
          time:f.time,data:EchoTrack.pixels(await mosaic(city,f.host+f.path,'2/0_0',job.signal))
        })));
        if(job!==controller) return;
        result=EchoTrack.analyze(series,mask,km,now());
      } catch {
        if(job!==controller) return;
        job.abort();
        result={state:'missing'};
      } finally {clearTimeout(timer);}
      paint();
    }
    setInterval(paint,30000);
    document.addEventListener('visibilitychange',paint);
    return {update,latest(value){latest=!!value;paint();}};
  }
  window.EchoPanel={install};
})();
