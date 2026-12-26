import {readFileSync} from 'node:fs';
const data=JSON.parse(readFileSync(new URL('../published-files.json',import.meta.url),'utf8'));
const split=new Map((data.startup_bundles||[]).map(g=>[g.path,g.sources]));
if(data.generation_bundle?.[0]==='js/onedrive.js')split.set('js/generation-bundle.js',['js/onedrive.js','js/generation-bundle.js']);
export function bootScripts(html) {
 return Array.from(html.matchAll(/<script src="([^"]+)"/g),m=>m[1]).flatMap(p=>split.get(p)||[p]);
}
