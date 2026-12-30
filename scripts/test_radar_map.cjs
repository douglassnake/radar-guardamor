const assert=require('node:assert/strict');
const test=require('node:test');
const {project,invert,distance,destination,tiles}=require('../site/radar-map.js');
const gm={lat:-17.770833,lon:-47.097778};
test('Mercator reversível e distâncias geodésicas em quatro anéis',()=>{
  for(const origin of [gm,{lat:65,lon:179.97},{lat:-40,lon:-179.99}]){
    for(const radius of [10,25,50,100]) for(let i=0;i<128;i++){
      const p=invert(project(destination(origin,radius,i*Math.PI/64)));
      assert.ok(Math.abs(distance(origin,p)-radius)<1e-7);
    }
  }
});
test('Mapa, máscara e eco coincidem no centro em todos os níveis',()=>{
  for(let zoom=5;zoom<=12;zoom++){
    for(const c of [project(gm),{x:.999999,y:.6},{x:.00002,y:.5}]){
      for(const z of [zoom,Math.min(zoom,7)]) {
        const n=2**z;
        const list=tiles(c,zoom,z,391,433);
        assert.ok(list.every(t=>t.x>=0 && t.y>=0 && t.x<n && t.y<n && t.z===z));
        const tile=list.find(t=>t.x===Math.floor(c.x*n)&&t.y===Math.floor(c.y*n));
        assert.ok(Math.abs(tile.left+(c.x*n%1)*tile.size-195.5)<=.51);
        assert.ok(Math.abs(tile.top+(c.y*n%1)*tile.size-216.5)<=.51);
      }
    }
  }
});
