const assert=require('node:assert/strict');
const test=require('node:test');
const {vector,cloud,hourly,recent}=require('../site/directions.js');

test('A ponta indica destino, com leste e oeste em português',()=>{
  for(const [i,label] of ['N → S','NE → SO','L → O','SE → NO','S → N','SO → NE','O → L','NO → SE'].entries()){
    const v=vector(12,i*45);
    assert.equal(v.route,label);
    assert.equal(v.to,(i*45+180)%360);
  }
  assert.equal(vector(10,360).to,180);
  assert.equal(vector(10,359).route,'N → S');
});
test('Sem seta na calmaria e sem orientação válida',()=>{
  assert.equal(vector(0,180).status,'calm');
  for(const angle of [null,undefined,-1,361,NaN,''])assert.equal(vector(30,angle).status,'missing');
  assert.equal(vector(null,40).status,'missing');
});
test('Nuvem estimada pela camada mais coberta acima do terreno',()=>{
  const r={cloud_cover_850hPa:95,geopotential_height_850hPa:1450,wind_speed_850hPa:23,wind_direction_850hPa:90,
    cloud_cover_700hPa:72,geopotential_height_700hPa:3080,wind_speed_700hPa:41,wind_direction_700hPa:315};
  assert.equal(cloud(r,630).route,'L → O');
  assert.equal(cloud(r,1500).route,'NO → SE');
  assert.equal(cloud(r,1500).level,700);
  assert.equal(cloud(r,4000).status,'missing');
  assert.equal(cloud(r,null).status,'missing');
  r.wind_direction_850hPa=null;
  assert.equal(cloud(r,630).status,'missing');
  r.cloud_cover_850hPa=0;r.cloud_cover_700hPa=15;
  assert.equal(cloud(r,630).status,'sparse');
});
test('Horário do quadro, virada de data e expiração da leitura',()=>{
  const data={hourly:{time:['2026-12-31T23:00','2027-01-01T00:00'],wind_speed_10m:[15,26]}};
  assert.equal(hourly(data,'2026-12-31T23:55').wind_speed_10m,15);
  assert.equal(hourly(data,'2027-01-01T00:01').wind_speed_10m,26);
  assert.equal(hourly(data,'2027-01-01T01:01'),null);
  assert.equal(recent({time:'2026-12-31T23:45'},'2027-01-01T00:03'),true);
  assert.equal(recent({time:'2026-12-31T23:30'},'2027-01-01T00:03'),false);
  assert.equal(recent(null,'2027-01-01T00:03'),false);
});
