#!/usr/bin/env node
/* Build Tiddy Ultima: one self-contained Ultima.html (app + data), TiddlyWiki-style.
   Usage: node build/single-file.mjs [--out Ultima.html] [--data data.json]
   data.json is the data-block object {format, app:'ultima-single', files:[{path,content}], meta, queue};
   omitted = empty data, the file seeds its welcome set on first open.
   pdf.js/vendor and viewer.html are not inlined (cloud-file PDF preview degrades to
   download in single-file mode); everything else the app needs is inlined and the
   result talks only to Microsoft sign-in/Graph/OneDrive hosts, and only after the user connects OneDrive. */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(root, p), 'utf8');
const escScript = s => s.replace(/<\/script/gi, '<\\/script');

export function emptyData() {
  return { format: 1, app: 'ultima-single', savedAt: null, files: [], meta: {}, queue: [] };
}

export function buildSingleFile(data = emptyData(), opts = {}) {
  let html = read('index.html');
  /* Inline scripts run under a CSP that allows only inline code. The desktop
     single file allows no network at all; the Android app build additionally
     allows Microsoft sign-in/Graph/OneDrive file hosts for sync. */
  const connect = "connect-src https://login.microsoftonline.com https://graph.microsoft.com https://*.1drv.com https://*.sharepoint.com https://*.microsoftpersonalcontent.com";
  html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/,
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; ' +
    'style-src \'unsafe-inline\'; img-src data: blob:; media-src data: blob:; worker-src blob:; ' +
    connect + '; base-uri \'none\'; form-action \'none\'">');
  html = html.replace(/<link rel="manifest"[^>]*>\n?/, '');
  html = html.replace('<title>Ultima</title>', '<title>Ultima (single file)</title>');
  /* Stylesheet inline. */
  html = html.replace(/<link rel="stylesheet" href="css\/app\.css">/,
    () => '<style>\n' + read('css/app.css').replace(/<\/style/gi, '<\\/style') + '\n</style>');
  /* Data block + flag must land before js/singlefile.js runs. */
  const block = '<script>window.__ULTIMA_SINGLE_FILE__=true;</script>\n' +
    '<script type="application/json" id="ultima-single-data">' +
    JSON.stringify(data).replace(/<\//g, '<\\/') + '</script>\n';
  html = html.replace('<script src="js/store.js"></script>', () => block + '<script src="js/store.js"></script>');
  /* Every local script inline, in index order; pwa.js (service worker) is dropped. */
  html = html.replace(/<script src="(js\/[^"]+)"><\/script>/g, (m, src) =>
    src === 'js/pwa.js' ? '' : '<script>\n/* ' + src + ' */\n' + escScript(read(src)) + '\n</script>');
  const leftovers = html.match(/<(?:script|link)[^>]+(?:src|href)="(?!data:)[^"]+"/g);
  if (leftovers) throw new Error('external references remain: ' + leftovers.join(', '));
  return html;
}

/* Read the data block back out of a generated/saved single file. */
export function extractData(html) {
  const m = html.match(/<script type="application\/json" id="ultima-single-data">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('no ultima-single-data block in this file');
  return JSON.parse(m[1].replace(/<\\\//g, '</'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const data = opt('--data') ? JSON.parse(readFileSync(opt('--data'), 'utf8')) : emptyData();
  const android = args.includes('--android');
  const out = opt('--out') || join(root, 'Ultima.html');
  const html = buildSingleFile(data, { android });
  writeFileSync(out, html);
  console.log(out + '  ' + html.length + ' bytes');
}
