// V25. Coordenadas locais em km, x para leste e y para sul. Sem dependência do GPS.
(() => {
  'use strict';
  const SIZE=224, MID=SIZE/2, RADIUS=5, MAX_AGE=20;
  const norm=p=>Math.hypot(p.x,p.y);
  const diff=(a,b)=>({x:a.x-b.x,y:a.y-b.y});
  const scale=(p,k)=>({x:p.x*k,y:p.y*k});
  const dot=(a,b)=>a.x*b.x+a.y*b.y;
  const direction=p=>['N','NE','L','SE','S','SO','O','NO'][(Math.round(Math.atan2(p.x,-p.y)*4/Math.PI)+8)%8];

  // RainViewer Universal Blue (2), sem suavização e sem neve.
  // https://www.rainviewer.com/files/rainviewer_api_colors_table.csv
  const palette=new Map([0x00a3e0,0x009ad5,0x0091ca,0x0088bf,0x007fb4,0x0077aa,0x0070a3,0x00699c,0x006295,0x005b8e,0x005588,0x005180,0x004e78,0x004a70,0x004768,0xffee00,0xffe000,0xffd200,0xffc500,0xffb700,0xffaa00,0xff9f00,0xff9500,0xff8b00,0xff8100,0xff4400,0xf23600,0xe62800,0xd91b00,0xcd0d00,0xc10000,0xa80000,0x8f0000,0x760000,0x5d0000,0xffaaff,0xff9fff,0xff95ff,0xff8bff,0xff81ff,0xff77ff,0xff6cff,0xff62ff,0xff58ff,0xff4eff,0xffffff]
    .map((rgb,i)=>[rgb,i+20]));
  function pixels(rgba){
    const dbz=new Uint8Array(SIZE*SIZE);
    for(let i=0;i<dbz.length;i++){
      const k=i*4;
      if(rgba[k+3]===255) dbz[i]=palette.get(rgba[k]*65536+rgba[k+1]*256+rgba[k+2])||0;
    }
    return dbz;
  }
  function cells(dbz,mask,km){
    const visited=new Uint8Array(dbz.length), out=[];
    for(let i=0;i<dbz.length;i++){
      if(visited[i] || dbz[i]<20 || mask[i]) continue;
      const queue=[i],points=[];
      visited[i]=1;
      let sx=0,sy=0, peak=0, distance=Infinity, clipped=false;
      for(let j=0;j<queue.length;j++){
        const k=queue[j], col=k%SIZE,row=Math.floor(k/SIZE);
        const p={x:(col-MID)*km,y:(row-MID)*km};
        points.push(p);
        sx+=p.x;sy+=p.y;
        peak=Math.max(peak,dbz[k]);
        distance=Math.min(distance,norm(p));
        for(let y=row-1;y<=row+1;y++)for(let x=col-1;x<=col+1;x++){
          const n=y*SIZE+x;
          if(x<0||x>=SIZE||y<0||y>=SIZE||mask[n]){clipped=true;continue;}
          if(!visited[n]&&dbz[n]>=20){queue.push(n);visited[n]=1;}
        }
      }
      const area=points.length;
      if(area>=9 && peak>=25) out.push({x:sx/area,y:sy/area,peak,distance,area,points,clipped});
    }
    return out.sort((a,b)=>a.distance-b.distance).slice(0,80);
  }

  function closest(target,others,hours){
    let best,score=Infinity,second=Infinity;
    for(const c of others){
      const distance=norm(diff(target,c)), ratio=target.area/c.area;
      if(distance>110*hours || ratio<.5 || ratio>2 || Math.abs(target.peak-c.peak)>15) continue;
      const value=distance+5*Math.abs(Math.log(ratio))+.2*Math.abs(target.peak-c.peak);
      if(value<score){second=score;best=c;score=value;}
      else second=Math.min(second,value);
    }
    return second-score>=3 ? best : null;
  }
  function pair(target,previous,current,hours){
    const c=closest(target,previous,hours);
    if(c && !c.clipped && closest(c,current,hours)===target) return c;
  }

  // Interseção da área observada, transladada com velocidade constante, com o disco urbano.
  function firstHit(points,v,mask,km){
    const u=scale(v,1/norm(v));
    let first=Infinity, start;
    for(const p of points){
      const along=-dot(p,u), lateral2=dot(p,p)-along*along;
      if(along<=0 || lateral2>RADIUS**2) continue;
      const time=(along-Math.sqrt(RADIUS**2-lateral2))/norm(v)*60;
      if(time<first){ first=time; start=p; }
    }
    // Não atravessar lacunas da máscara na projeção da borda.
    if(first<=60){
      for(let d=0;d<=first*norm(v)/60;d+=km/2){
        const x=MID+Math.round((start.x+d*u.x)/km),y=MID+Math.round((start.y+d*u.y)/km);
        if(mask[y*SIZE+x]) return null;
      }
    }
    return first;
  }
  function track(c,layers,hours,mask,km){
    const base={distance:c.distance,peak:c.peak,sector:direction(c),state:'uncertain'};
    if(c.distance<=RADIUS) return {...base,state:'local'};
    if(c.clipped) return base;
    const b=pair(c,layers[1],layers[2],hours[1]);
    if(!b) return base;
    const a=pair(b,layers[0],layers[1],hours[0]);
    if(!a) return base;
    const v1=scale(diff(b,a),1/hours[0]),v2=scale(diff(c,b),1/hours[1]);
    const v=scale(diff(c,a),1/(hours[0]+hours[1])), speed=norm(v);
    const agreement=dot(v1,v2)/(norm(v1)*norm(v2));
    const variability=norm(diff(v2,v1))/speed;
    if(!(speed>=10 && speed<=105 && agreement>=.88 && variability<=.65)) return base;
    const result={...base,state:'passing',speed,heading:direction(v),path:[a,b,c].map(({x,y})=>({x,y})),v};
    if(dot(c,v)>=0) return {...result,state:'away'};
    const eta=firstHit(c.points,v,mask,km);
    if(eta===null) return base;
    if(eta>60 || !(c.distance<b.distance && b.distance<a.distance)) return result;
    return {...result,state:'approach',eta,confidence:agreement>.96 && variability<.3 && eta<=40?'Média':'Baixa'};
  }
  function timing(frames,now){
    if(frames.length!==3) return 'history';
    const times=frames.map(f=>f.time);
    if(!times.every(Number.isFinite)||times[2]>now || now-times[2]>MAX_AGE*60) return 'stale';
    if(times.slice(1).some((t,i)=>Math.abs(t-times[i]-600)>60)) return 'history';
  }
  function coverage(mask,km){
    let total=0,covered=0;
    for(let i=0;i<mask.length;i++){
      const d=Math.hypot(i%SIZE-MID,Math.floor(i/SIZE)-MID)*km;
      if(d<=RADIUS && mask[i]) return {state:'outside'};
      if(d<=100){total++;if(!mask[i])covered++;}
    }
    if(covered/total<.9) return {state:'partial'};
    return {coverage:Math.floor(100*covered/total)};
  }
  function analyze(frames,mask,km,now){
    const issue=timing(frames,now);
    if(issue) return {state:issue};
    const quality=coverage(mask,km);
    if(quality.state) return quality;
    const layers=frames.map(f=>cells(f.data,mask,km));
    const hours=frames.slice(1).map((f,i)=>(f.time-frames[i].time)/3600);
    const tracks=layers[2].filter(c=>c.distance<=100).map(c=>track(c,layers,hours,mask,km));
    const rank=r=>r.state==='local'?-1:r.state==='approach'?r.eta:100+r.distance;
    const selected=tracks.sort((a,b)=>rank(a)-rank(b))[0]||{state:'empty'};
    return {...selected,count:tracks.length,...quality};
  }
  function windowMinutes(track,age){
    if(track.state!=='approach' || age>MAX_AGE || age<0) return null;
    const margin=track.confidence==='Média'?10:15;
    if(track.eta+margin<=age) return null;
    return [Math.max(0,Math.floor((track.eta-margin-age)/5)*5),Math.ceil((track.eta+margin-age)/5)*5];
  }
  const api={SIZE,pixels,cells,coverage,direction,timing,analyze,windowMinutes};
  if(typeof module!=='undefined' && module.exports) module.exports=api;
  else window.EchoTrack=api;
})();
