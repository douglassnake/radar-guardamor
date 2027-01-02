// V24. A câmera é independente da cidade usada pelos modelos.
(() => {
  const TAU = 2*Math.PI, RAD = Math.PI/180, EARTH = 6371.0088;
  const clamp = (v,a,b) => Math.max(a,Math.min(v,b));
  const wrap = n => ((n%1)+1)%1;
  const $ = id => document.getElementById(id);
  const MIN=5, MAX=12;
  function project({lat,lon}) {
    return {x:wrap((lon+180)/360), y:.5-Math.asinh(Math.tan(clamp(lat,-85.05,85.05)*RAD))/TAU};
  }
  function invert({x,y}) {
    return {lat:Math.atan(Math.sinh(TAU*(.5-y)))/RAD,lon:wrap(x)*360-180};
  }
  function distance(a,b) {
    const h = Math.sin((a.lat-b.lat)*RAD/2)**2 +
      Math.cos(a.lat*RAD)*Math.cos(b.lat*RAD)*Math.sin((a.lon-b.lon)*RAD/2)**2;
    return 2*EARTH*Math.asin(Math.sqrt(clamp(h,0,1)));
  }
  function destination(origin,km,angle) {
    const lat=origin.lat*RAD, d=km/EARTH;
    const end=Math.asin(clamp(Math.sin(lat)*Math.cos(d)+Math.cos(lat)*Math.sin(d)*Math.cos(angle),-1,1));
    const lon=origin.lon+Math.atan2(Math.sin(angle)*Math.sin(d)*Math.cos(lat),
      Math.cos(d)-Math.sin(lat)*Math.sin(end))/RAD;
    return {lat:end/RAD,lon};
  }
  // Índices inteiros de blocos. O tamanho na tela pode ser maior para o radar.
  function tiles(center,zoom,sourceZoom,w,h) {
    const n=2**sourceZoom, size=256*2**(zoom-sourceZoom);
    const left=center.x*n-w/(2*size), top=center.y*n-h/(2*size);
    const list=[];
    for(let y=Math.max(0,Math.floor(top));y<Math.min(n,top+h/size);y++) {
      for(let x=Math.floor(left);x<left+w/size;x++) {
        list.push({x:(x+n)%n,y,z:sourceZoom,size,left:Math.round((x-left)*size),top:Math.round((y-top)*size)});
      }
    }
    return list;
  }

  async function locate() {
    const options={enableHighAccuracy:true,timeout:15000,maximumAge:30000};
    const cap=window.Capacitor;
    if(cap?.isNativePlatform?.()) {
      const geo=cap.Plugins?.Geolocation || cap.registerPlugin?.('Geolocation');
      if(!geo) throw new Error('Indisponível');
      let permission=await geo.checkPermissions();
      const allowed=()=>[permission.location,permission.coarseLocation].includes('granted');
      if(!allowed()) permission=await geo.requestPermissions({permissions:['location']});
      if(!allowed()) throw {code:1};
      return geo.getCurrentPosition({...options,enableHighAccuracy:permission.location==='granted'});
    }
    return new Promise((resolve,reject)=>{
      if(!navigator.geolocation) return reject({code:2});
      navigator.geolocation.getCurrentPosition(resolve,reject,options);
    });
  }

  function install(host,stage,marker,cityNow,onChange) {
    let trajectory=null;
    let origin=cityNow(), center=project(origin), zoom=initialZoom(), gpsSerial=0;
    let rings=true, gps=false, precision='', gesture=null, wheelAt=0;
    const pointers=new Map();
    const ns='http://www.w3.org/2000/svg';
    const overlay=document.createElementNS(ns,'svg');
    overlay.setAttribute('class','map-rings');
    overlay.setAttribute('aria-hidden','true');
    stage.append(overlay);
    const controls=$('mapControls');
    const world=()=>256*2**zoom;
    function initialZoom(){return Math.min(host.clientWidth,host.clientHeight)>=355 ? 8 : 7;}
    function pixel(point) {
      const p=project(point);
      return [host.clientWidth/2+(wrap(p.x-center.x+.5)-.5)*world(),
              host.clientHeight/2+(p.y-center.y)*world()];
    }
    function svg(tag,attrs) {
      const node=document.createElementNS(ns,tag);
      for(const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
      overlay.append(node);
      return node;
    }
    function draw() {
      const w=host.clientWidth,h=host.clientHeight;
      host.dataset.zoom=zoom;
      $('mapIn').disabled=zoom===MAX;
      $('mapOut').disabled=zoom===MIN;
      $('mapZoom').textContent='Z'+zoom;
      $('mapZoomNote').hidden=zoom<=7;
      $('mapRings').setAttribute('aria-pressed',String(rings));
      $('mapGPS').setAttribute('aria-pressed',String(gps));
      $('mapCity').setAttribute('aria-pressed',String(!gps));
      const [x,y]=pixel(origin);
      marker.style.left=x+'px';
      marker.style.top=y+'px';
      marker.classList.toggle('gps-pin',gps);
      const name=gps ? 'Minha posição' : origin.name;
      marker.querySelector('.own-radar-name').textContent=name;
      $('mapRingKey').hidden=!rings;
      const km=distance(origin,invert(center));
      $('mapOffset').textContent=km<.05 ? name : km.toLocaleString('pt-BR',{maximumFractionDigits:1})+' km de '+(gps?'minha posição':name);
      host.classList.toggle('off-center',km>.05);
      $('mapReference').textContent=gps ? 'Posição do aparelho'+precision+' · Previsão de '+cityNow().name : 'Previsão e referência · '+name;
      const kmPx=TAU*EARTH*Math.cos(invert(center).lat*RAD)/world();
      const unit=[.1,.2,.5,1,2,5,10,20,50,100,200,500].filter(n=>n/kmPx<=86).pop() || .1;
      $('mapScale').style.width=(unit/kmPx)+'px';
      $('mapScale').textContent=unit<1 ? Math.round(unit*1000)+' m' : unit+' km';
      overlay.replaceChildren();
      if(trajectory){
        const coords=trajectory.points.map(pixel);
        const line=(pts,dashed)=>{
          const d=pts.map(([px,py],j)=>(j?'L':'M')+px+' '+py).join(' ');
          svg('path',{d,class:'echo-halo'});
          svg('path',{d,class:dashed?'echo-next':'echo-past'});
        };
        line(coords,false);
        if(trajectory.end) line([coords.at(-1),pixel(trajectory.end)],true);
        const [startX,startY]=coords[0], [endX,endY]=coords.at(-1);
        const heading=Math.atan2(endY-startY,endX-startX)*180/Math.PI;
        svg('polygon',{class:'echo-pointer',points:'17,0 4,-7 6,0 4,7',fill:'#ffce51',
          stroke:'#062139','stroke-width':1.8,'stroke-linejoin':'round',
          transform:'translate('+endX+' '+endY+') rotate('+heading+')'});
        for(const [i,[cx,cy]] of coords.entries()){
          svg('circle',{cx,cy,r:i===2?5:3,fill:i===2?'#ffce51':'#47e7ff',stroke:'#062039','stroke-width':1.8});
        }
      }
      if(!rings) return;
      // Amostragem geodésica da circunferência antes da projeção em Mercator.
      for(const [i,radius] of [10,25,50,100].entries()) {
        const points=Array.from({length:128},(_,j)=>pixel(destination(origin,radius,j*TAU/128)));
        const d=points.map(([px,py],j)=>(j?'L':'M')+px.toFixed(1)+' '+py.toFixed(1)).join('')+'Z';
        svg('path',{d,class:'map-ring-halo'});
        svg('path',{d,class:'map-ring'});
        const candidates=[0,16,112,32,96,48,80,64];
        const label=candidates.map(j=>points[(j+[0,96,32,112][i])%128])
          .find(([a,b])=>a>29 && a<w-30 && b>13 && b<h-30 && (a<w-75 || b>168) && (b>45 || a>w/2+65) && (Math.abs(a-x)>32 || Math.abs(b-y)>16) && !(b>y && b<y+36 && Math.abs(a-x)<67));
        if(label){
          const [a,b]=label, width=radius===100?47:41;
          svg('rect',{x:a-width/2,y:b-8,rx:6,width,height:16});
          svg('text',{x:a,y:b+3.5,'text-anchor':'middle'}).textContent=radius+' km';
        }
      }
    }

    function commit(c,z=zoom) {
      zoom=clamp(z,MIN,MAX);
      const gap=Math.min(.49,host.clientHeight/2/world());
      center={x:wrap(c.x),y:clamp(c.y,gap,1-gap)};
      stage.style.transform='';
      draw();
      onChange();
    }
    function reset(){
      ++gpsSerial;
      $('mapGPS').disabled=false;
      $('mapMessage').textContent='';
      origin=cityNow(); gps=false;
      cancel();
      commit(project(origin),initialZoom());
    }
    function by(step,dx=0,dy=0) {
      const z=clamp(zoom+step,MIN,MAX);
      if(z===zoom) return;
      const k=(1-2**(zoom-z))/world();
      commit({x:center.x+k*dx,y:center.y+k*dy},z);
    }
    function point(e){
      const b=host.getBoundingClientRect();
      return {x:e.clientX-b.left-b.width/2,y:e.clientY-b.top-b.height/2};
    }
    function measure(){
      const [a,b]=pointers.values();
      return b ? {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))} : {...a,d:1};
    }
    function cancel(){
      pointers.clear(); gesture=null;
      stage.style.transform=''; host.classList.remove('dragging');
    }
    host.addEventListener('pointerdown',e=>{
      if(e.button!==0 || pointers.size>=2 || e.target.closest('button,a')) return;
      host.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,point(e));
      gesture=measure();
      stage.style.transform='';
      host.classList.add('dragging');
    });
    host.addEventListener('pointermove',e=>{
      if(!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId,point(e));
      const p=measure(), scale=clamp(p.d/gesture.d,2**(MIN-zoom),2**(MAX-zoom));
      stage.style.transform='translate('+(p.x-gesture.x*scale)+'px,'+(p.y-gesture.y*scale)+'px) scale('+scale+')';
    });
    host.addEventListener('pointerup',e=>{
      if(!pointers.has(e.pointerId)) return;
      const p=measure(), z=clamp(zoom+Math.round(Math.log2(p.d/gesture.d)),MIN,MAX);
      const factor=2**(zoom-z);
      const dx=gesture.x-p.x*factor,dy=gesture.y-p.y*factor;
      cancel();
      if(z!==zoom || Math.hypot(dx,dy)>2) commit({x:center.x+dx/world(),y:center.y+dy/world()},z);
    });
    for(const event of ['lostpointercapture','pointercancel']) host.addEventListener(event,e=>{
      if(pointers.has(e.pointerId)) cancel();
    });
    host.addEventListener('dblclick',e=>{
      if(e.target.closest('button,a')) return;
      const p=point(e); by(1,p.x,p.y);
    });
    host.addEventListener('wheel',e=>{
      if(!e.ctrlKey || !e.deltaY) return;
      e.preventDefault();
      if(Date.now()-wheelAt<180) return;
      wheelAt=Date.now();
      const p=point(e); by(-Math.sign(e.deltaY),p.x,p.y);
    },{passive:false});
    host.addEventListener('keydown',e=>{
      if(e.target!==host || e.ctrlKey || e.metaKey || e.altKey) return;
      const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if(delta) commit({x:center.x+delta[0]*90/world(),y:center.y+delta[1]*90/world()});
      else if(['+','=','-'].includes(e.key)) by(e.key==='-'?-1:1);
      else if(e.key==='Home') commit(project(origin));
      else return;
      e.preventDefault();
    });
    $('mapIn').onclick=()=>by(1);
    $('mapOut').onclick=()=>by(-1);
    $('mapHome').onclick=()=>commit(project(origin));
    $('mapCity').onclick=reset;
    $('mapRings').onclick=()=>{rings=!rings;draw();};
    $('mapGPS').onclick=async()=>{
      const id=++gpsSerial;
      const btn=$('mapGPS'), message=$('mapMessage');
      btn.disabled=true;
      message.textContent='Buscando posição…';
      try {
        const {coords}=await locate();
        if(id!==gpsSerial) return;
        const {latitude:lat,longitude:lon,accuracy}=coords;
        if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>85.05||Math.abs(lon)>180) throw {code:2};
        origin={lat,lon}; gps=true;
        precision=Number.isFinite(accuracy)?' (±'+Math.round(accuracy).toLocaleString('pt-BR')+' m)':'';
        message.textContent='';
        cancel();
        commit(project(origin),Math.max(zoom,8));
      } catch(error) {
        if(id!==gpsSerial) return;
        const denied=[1,'OS-PLUG-GLOC-0003'].includes(error.code);
        message.textContent=denied?'Localização negada. Você pode navegar pelo mapa ou permitir o acesso nos ajustes.':
          'Posição indisponível. Confira a localização do aparelho e tente novamente.';
      } finally { if(id===gpsSerial) btn.disabled=false; }
    };
    controls.hidden=false;
    draw();
    return {reset,draw,setTrajectory(value){trajectory=value;draw();},get zoom(){return zoom;}, get center(){return center;},
      tiles(max=MAX){return tiles(center,zoom,Math.min(zoom,max),host.clientWidth,host.clientHeight);}};
  }
  const api={install,project,invert,distance,destination,tiles};
  if(typeof module!=='undefined' && module.exports) module.exports=api;
  else window.RadarMap=api;
})();
