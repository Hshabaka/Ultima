import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const read = name => readFileSync(new URL(`../${name}`, import.meta.url),'utf8');
const sizeSource=read('js/file-size-policy.js');
const window={}; runInNewContext(sizeSource,{window});const p=window.Ultima.fileSizePolicy;
test('each file size guard keeps the original units and value',()=>{
 assert.equal(p.textPreviewBytes,1048576);
 assert.equal(p.attachmentDataUrlChars,2800000);
 assert.equal(p.oneDriveSimpleUpdateBytes,4194304);
 assert.equal(p.oneDriveChunkBytes,3932160);
 assert.equal(p.oneDriveChunkBytes % 327680,0);
 assert.equal(p.dropboxChunkBytes,4194304);
 assert.equal(p.importPayloadBytes,536870912);
 assert.equal(p.recoveryRawPayloadBytes,536870912);
 assert.ok(Object.isFrozen(p));
});
test('release includes the size policy for app and offline viewer before its consumers',()=>{
 const scripts = html=>Array.from(html.matchAll(/<script src="([^"]+)"/g),m=>m[1]);
 for(const [html,clients] of [['index.html',['js/onedrive.js','js/cloudfiles.js','js/outline-editor.js']],['viewer.html',['js/viewer.js']]]) {
  const paths=scripts(read(html));const at=paths.indexOf('js/file-size-policy.js');assert.ok(at>=0);
  for(const client of clients)assert.ok(paths.indexOf(client)>at);
 }
 assert.ok(JSON.parse(read('files.json')).files.includes('js/file-size-policy.js'));
});
