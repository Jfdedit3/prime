'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {list,build}=require('../src/renderer/catalog/providers.js');
test('five providers expose HTTPS movie and episode URLs',()=>{
  assert.equal(list.length,5);
  for(const p of list){
    for(const [item,ep] of [[{type:'movie',id:123},''],[{type:'tv',id:456},'S2E3']]){
      const url=new URL(build(p.id,item,ep));
      assert.equal(url.origin,p.origin);assert.equal(url.protocol,'https:');
      assert.ok(url.href.includes(String(item.id)));
      if(ep)assert.match(url.href,/(?:season|s)=2.*(?:episode|e)=3/);
    }
  }
});
test('rejects invalid titles, IDs, episodes and provider keys',()=>{
  assert.equal(build('unknown',{type:'movie',id:123}),null);
  for(const id of [0,-1,'123',NaN,Infinity])assert.equal(build('vidsrc',{type:'movie',id}),null);
  for(const ep of ['', 'S1E0','S1E1&evil=1','S-1E1'])assert.equal(build('vidsrc',{type:'tv',id:123},ep),null);
  assert.equal(build('vidsrc',{type:'demo',id:1}),null);
});
