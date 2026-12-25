import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
const U={store:{}};
const context={window:{Ultima:U},document:{addEventListener(){}},TextEncoder,TextDecoder};
for(const file of ['format','guard','sync-presentation','sync'])runInNewContext(readFileSync(new URL(`../js/${file}.js`,import.meta.url),'utf8'),context);
const initial={...U.sync.status};const at=Date.UTC(2026,11,23,13,7,52);
const report=fields=>U.sync.presentStatus({...initial,...fields});
test('the same last sync has deliberately different full and compact clocks',()=>{
 assert.equal(report({}).compact,'not synced yet');assert.equal(report({}).details,'');
 const s=report({lastOk:at});const d=new Date(at);
 assert.equal(s.compact,'last synced '+d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit',hour12:true}));
 assert.equal(s.details,'Synced '+d.toLocaleTimeString());
});
test('progress and waiting recordings still surface while paused/conflict state stays visible',()=>{
 const s=report({phase:'syncing',progress:{done:2,total:5},audioWaiting:1,conflicts:1,guards:[{kind:'account',name:'OneDrive'}]});
 assert.equal(s.details,'OneDrive sync is paused: a different account is signed in. Review it in Settings. Syncing 2 of 5 · 1 recording waiting to upload');
 assert.equal(s.syncing,true);assert.equal(s.needsReview,true);assert.equal(s.hasPausedStores,true);
 assert.equal(report({lastOk:at,audioWaiting:null}).details,'Could not check waiting recordings.');
});
test('one and multiple providers retain their original failure details and counts',()=>{
 const failed={phase:'error',store:'OneDrive',kind:'auth',lastOk:at,waiting:2,conflicts:1};
 assert.equal(report(failed).details,'OneDrive sign-in expired. Log out and sign in again. · 2 edits waiting · 1 file needs your choice');
 assert.equal(report({...failed,providerErrors:[{name:'OneDrive',kind:'auth'},{name:'Dropbox',kind:'network'}]}).details,'OneDrive: sign-in expired · Dropbox: no connection. · 2 edits waiting · 1 file needs your choice');
 assert.equal(report(failed).compact,report({lastOk:at}).compact);
});

test('an empty file is reported as pending only for OneDrive',()=>{
 const failed={phase:'error',store:'OneDrive',kind:'empty-file',waiting:1};
 assert.equal(report(failed).details,'Empty file still waiting for OneDrive. · 1 edit waiting');
 assert.equal(report({...failed,providerErrors:[{name:'OneDrive',kind:'empty-file'},{name:'Dropbox',kind:'network'}]}).details,'OneDrive: empty file pending · Dropbox: no connection. · 1 edit waiting');
});

test('the display module can format a frozen snapshot without the sync engine or browser APIs',()=>{
 const window={Ultima:{}};
 runInNewContext(readFileSync(new URL('../js/sync-presentation.js',import.meta.url),'utf8'),{window});
 const pure=window.Ultima.syncPresentation;
 const status=Object.freeze({...initial,guards:Object.freeze([Object.freeze({kind:'empty',name:'Dropbox',known:1})]),lastOk:at});
 assert.equal(pure.guardText(status.guards[0]),'Dropbox sync is paused: its app folder came back empty while 1 file is known here.');
 assert.equal(pure.present(status).details,report(status).details);
 assert.equal(pure.present(status).compact,report(status).compact);
});
