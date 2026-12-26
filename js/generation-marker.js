/* Typed retirement proofs for new-generation purge markers only. */
(function () {
  'use strict';
  var U=window.Ultima=window.Ultima||{}, dec=new TextDecoder('utf-8',{fatal:true});
  function hash(v) {return typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);}
  function id(v) {return typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);}
  function key(v) {return typeof v==='string'&&/^\/ultima-trash-[a-f0-9]{64}\.marker$/.test(v);}
  function hold() {var e=Error('The exact generation purge marker was not verified.');e.kind='device-hold';throw e;}
  function valid(expect) {
    if(!expect||!id(expect.epoch)||!key(expect.key)||!id(expect.owner)||!hash(expect.origin)||!hash(expect.digest)||
       typeof expect.path!=='string'||!new RegExp('^/ultima-g2-'+expect.epoch+'-[a-f0-9]{64}[.]u2data$').test(expect.path)||typeof expect.id!=='string'||!expect.id||typeof expect.rev!=='string'||!expect.rev||
       typeof expect.account!=='string'||!expect.account||typeof expect.root!=='string'||!expect.root||!['od','dbx'].includes(expect.provider))hold();
  }
  async function verify(expect,actual) {
    valid(expect);
    if(expect.path!==await U.generationCodec.address(expect.epoch,'marker',expect.key)||!actual||
       actual.root!==expect.root||actual.path!==expect.path||actual.id!==expect.id||actual.rev!==expect.rev)hold();
    var decoded=await U.generationCodec.unpack(expect.epoch,expect.path,actual.bytes);
    if(decoded.digest!==expect.digest||decoded.type!=='marker'||decoded.path!==expect.key||decoded.bytes.length>512)hold();
    var body={v:2,epoch:expect.epoch,action:'purge',owner:expect.owner,origin:expect.origin};
    if(dec.decode(decoded.bytes)!==JSON.stringify(body))hold();
    return true;
  }
  U.generationMarker=Object.freeze({valid:valid,verify:verify});
})();
