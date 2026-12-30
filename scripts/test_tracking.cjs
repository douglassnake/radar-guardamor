const {test}=require('node:test');
const assert=require('node:assert/strict');
const {SIZE:N,pixels,analyze,windowMinutes,direction}=require('../site/tracking.js');
const mid=N/2, now=6000;
const mask=new Uint8Array(N*N);
function frame(x,y=0){
  const data=new Uint8Array(N*N);
  for(let j=-3;j<=3;j++)for(let i=-3;i<=3;i++) data[(mid+y+j)*N+mid+x+i]=37;
  return data;
}
const series=(xs,y)=>xs.map((x,i)=>({time:now-1200+i*600,data:frame(x,y)}));
const run=(xs,y)=>analyze(series(xs,y),mask,1,now);
test('Cores da paleta, transparência e cor não reconhecida',()=>{
  assert.deepEqual([...pixels([0,119,170,255,255,238,0,255,193,0,0,255,255,238,0,0,1,2,3,255]).slice(0,5)],[25,35,50,0,0]);
});
test('Oeste para leste, impacto pela borda, idade e expiração',()=>{
  const r=run([-38,-32,-26]);
  assert.equal(r.state,'approach');assert.equal(r.speed,36);assert.equal(r.distance,23);
  assert.equal(r.heading,'L');assert.equal(r.sector,'O');assert.equal(r.eta,30);
  assert.deepEqual(windowMinutes(r,5),[15,35]);assert.equal(windowMinutes(r,21),null);
  assert.equal(direction({x:1,y:1}),'SE');
  assert.equal(run([38,32,26]).heading,'O');
});
test('Sem estimativa para trajetória lateral, afastamento, ruído ou mudança de direção',()=>{
  assert.equal(run([-38,-32,-26],16).state,'passing');
  assert.equal(run([-26,-32,-38]).state,'away');
  for(const xs of [[35,35,35],[25,35,25],[28,22,21],[70,48,26],[44,40,36]]) {
    assert.equal(run(xs).eta,undefined);
  }
  const frames=series([10,9,8]);frames[2].data.fill(0);frames[2].data[10]=50;
  assert.equal(analyze(frames,mask,1,now).state,'empty');
  assert.equal(run([16,10,4]).state,'local');
});
test('Falhas de cobertura, idade das imagens e lacunas bloqueiam a projeção',()=>{
  const frames=series([-38,-32,-26]), local=mask.slice();
  local[mid*N+mid]=255;
  assert.equal(analyze(frames,local,1,now).state,'outside');
  local.fill(255,0,80*N);local[mid*N+mid]=0;
  assert.equal(analyze(frames,local,1,now).state,'partial');
  assert.equal(analyze(frames,mask,1,now+1201).state,'stale');
  assert.equal(analyze(frames.slice(1),mask,1,now).state,'history');
  frames[1].time=now;
  assert.equal(analyze(frames,mask,1,now).state,'history');
});
test('Prioriza o eco em rota de aproximação, mesmo com outro mais próximo',()=>{
  const frames=series([-38,-32,-26]);
  const other=frame(15);
  for(const f of frames) other.forEach((v,i)=>{if(v)f.data[i]=v;});
  const r=analyze(frames,mask,1,now);
  assert.equal(r.count,2);assert.equal(r.state,'approach');
});
test('Uma lacuna pequena entre o eco e a cidade impede divulgar a chegada',()=>{
  const stripe=mask.slice();
  for(let y=-10;y<=10;y++) stripe[(mid+y)*N+mid-12]=255;
  assert.equal(analyze(series([-38,-32,-26]),stripe,1,now).state,'uncertain');
});
