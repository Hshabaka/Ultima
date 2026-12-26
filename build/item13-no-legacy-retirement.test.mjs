import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('legacy transports provide no marker retirement or fence API; typed transport remains exposed',()=>{
 const U={fileSizePolicy:{},remoteTransport:{},session:{add(){}}};
 for(const file of ['onedrive','dropbox']){
  runInNewContext(readFileSync(new URL(`../js/${file}.js`,import.meta.url),'utf8'),{window:{Ultima:U}});
 }
 for(const adapter of [U.od,U.dbx]){
  for(const key of ['retireMarker','readRetirementFence','updateRetirementFence'])assert.equal(Object.hasOwn(adapter,key),false);
  assert.equal(typeof adapter.retireGenerationPurgeMarker,'function');
  assert.equal(typeof adapter.writeDevice,'function');
  assert.equal(typeof adapter.removeDevice,'function');
 }
});
