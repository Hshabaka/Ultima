/* Static guards against reintroducing the removed Home opening or arc. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL('../'+name, import.meta.url),'utf8');
const js = read('js/home-network-dock.js');
const css = read('css/app.css') + read('quiet-focus-network.css');
test('Legacy Home opening, tab arc, haptics, and appearance rules are removed', () => {
  assert.doesNotMatch(js, /arcOpenedAt|navigator\.vibrate|tabArcHintSeen|hts-first-hint|menuEntries|showDial|hts-dial|hts-wash|pointercancel/);
  assert.doesNotMatch(css, /hts-dial|hts-wash|hts-filament|hts-node|hts-hinting|--hts-unit|--hts-inverse/);
  assert.match(js, /tabButton\.addEventListener\('click'/);
  assert.match(read('js/app.js'), /'homebtn'\)\.addEventListener\('click', function \(\) \{ U\.go\('home'\)/);
});
