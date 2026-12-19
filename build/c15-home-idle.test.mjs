/* C15 static guards: the Home network loop is a DOM module with no
   extractable core, so pin the gating wiring. Behavioural counts live in
   c15-home-idle.playwright.mjs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../js/home-network-dock.js', import.meta.url), 'utf8');

test('C15: loop gate covers keyboard, dialog, popover, Alerts, sign-out, hidden, focus', () => {
  assert.match(js, /!document\.body\.classList\.contains\('kbopen'\)/);
  assert.match(js, /!\(sets && !sets\.hidden\) && !\(pop && !pop\.hidden\)/);
  assert.match(js, /!document\.getElementById\('alp'\)/);
  assert.match(js, /!\(bell && bell\.getAttribute\('aria-expanded'\)==='true'\)/);
  assert.match(js, /U\.session\.signedIn\(\)/);
  assert.match(js, /!document\.hidden/);
  assert.match(js, /document\.hasFocus\(\)/);
  assert.match(js, /trigger\.getAttribute\('aria-expanded'\)!=='true'/);
});

test('C15: stopped states cancel the frame; wake-ups observe class/hidden flips', () => {
  assert.match(js, /function pause\(\) \{\s*cancelAnimationFrame\(raf\); raf=0;/);
  assert.match(js, /if \(!visible\(\)\) \{ pause\(\); return; \}/);
  assert.match(js, /observe\(document\.body, \{ attributes:true, attributeFilter:\['class'\] \}\)/);
  assert.match(js, /\[\['sets','hidden'\],\['pop','hidden'\],\['bellbtn','aria-expanded'\]\]\.forEach/);
  assert.match(js, /window\.addEventListener\('focus',syncRestMotion\)/);
  assert.match(js, /document\.addEventListener\('visibilitychange',syncRestMotion\)/);
});

test('C15: resume is phase-frozen, startup paint and reduced motion unchanged', () => {
  assert.match(js, /origin\+=performance\.now\(\)-pausedAt/);
  assert.match(js, /paint\(0,true\);/);
  assert.match(js, /!networkMotion\.matches/);
  assert.match(js, /networkMotion\.addEventListener\('change'/);
});
