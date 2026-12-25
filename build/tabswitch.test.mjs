import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL('../'+name, import.meta.url),'utf8');
const js = read('js/home-network-dock.js');
const css = read('css/app.css') + read('quiet-focus-network.css');
test('Centered Home picker replaces the old surfaces and arc', () => {
  for (const name of ['index.html','js/home-network-dock.js','js/outline-editor.js','css/app.css','quiet-focus-network.css']) {
    assert.doesNotMatch(read(name), /tabsbtn|tabs-edge|tabs-control|composer-tabs-slot|placeTabsControl|hts-dial|hts-wash|arcOpenedAt|tabArcHintSeen|showDial/, name);
  }
  assert.match(js, /onHome\('pointerenter'/);
  assert.match(js, /onHome\('pointerdown'/);
  assert.match(js, /trigger\.addEventListener\('click'[\s\S]*?stopImmediatePropagation\(\)[\s\S]*?}, true\);/);
  assert.match(css, /#dock-tab-shield[^}]*touch-action:none/);
  assert.match(read('js/app.js'), /'homebtn'\)\.addEventListener\('click'[^\n]*U\.go\('home'\)/);
});
