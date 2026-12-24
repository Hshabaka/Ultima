import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
const el=(tag,text,cls)=>({tag,text,cls,attributes:{},props:{},children:[],setAttribute(k,v){this.attributes[k]=v;},append(...args){this.children.push(...args);},appendChild(x){this.append(x);},style:{setProperty(k,v){this[k]=v;}}});
const U={el,format:{FMT:1}};
const ctx={window:{Ultima:U},document:{createTextNode:x=>x}};
for(const name of ['fields','home-tabs-view']) runInNewContext(readFileSync(new URL(`../js/${name}.js`,import.meta.url),'utf8'),ctx);
test('Composer destination dots are neutral and old glyph data is kept only for compatibility',()=>{
 const row={name:'عمل',id:'abc',icon:'briefcase',tint:'blue'};
 const [saved]= U.home.decode(JSON.stringify({tabs:[row]})).tabs;
 assert.equal(saved.icon,row.icon);assert.equal(saved.tint,row.tint);
 const composer=U.home.composerTabDot();assert.equal(composer.cls,'abp-dot');assert.equal(composer.attributes['aria-hidden'],'true');
});
test('passive chips share a readable isolated name, while editable chips keep caller-owned actions',()=>{
 const tag={name:'عمل Work ١٢',color:'#a35bdc'};
 const passive=U.fields.tagChip(tag), editing=U.fields.tagChip(tag,{strong:true,interactive:true});
 assert.equal(passive.children[0].children[0],'# ');
 assert.equal(passive.children[0].children[1].tag,'bdi');
 assert.equal(passive.children[0].children[1].text,tag.name);
 for(const c of [passive,editing]){assert.equal(c.style['--cb'],'#a35bdc22');assert.equal(c.style['--c'],tag.color);}
 assert.equal(editing.children.length,0);assert.equal(editing.style['--cs'],'#a35bdc2e');
});
