import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');

function core() {
  const Ultima = { el: () => ({}), register() {} };
  const ctx = { window: { Ultima }, document: { createDocumentFragment: () => ({}) } };
  runInNewContext(script('search'), ctx);
  return Ultima.searchCore;
}

test('Arabic normalization folds hamza, taa marbuta, diacritics, tatweel and digits', () => {
  const { norm } = core();
  assert.equal(norm('أحمد'), norm('احمد'));
  assert.equal(norm('إبراهيم'), norm('ابراهيم'));
  assert.equal(norm('مَدْرَسَة'), norm('مدرسه'));
  assert.equal(norm('مـــدرسة'), norm('مدرسه'));
  assert.equal(norm('على'), norm('علي'));
  assert.equal(norm('مؤمن'), norm('مومن'));
  assert.equal(norm('سائل'), norm('سايل'));
  assert.equal(norm('الساعة ١١'), norm('الساعه 11'));
  assert.equal(norm('Task'), 'task');
});

test('search run matches Arabic variants across title and extra text', () => {
  const { run, norm } = core();
  const idx = { defs: [], tabs: [], items: [
    { id: '1', title: 'أكلم محمود رأفت', extra: [], hay: norm('أكلم محمود رأفت'), hayX: '' },
    { id: '2', title: 'مدرسة الأولاد', extra: ['تطعيم'], hay: norm('مدرسة الأولاد'), hayX: norm('تطعيم') }
  ] };
  assert.equal(run(idx, 'اكلم محمود').length, 1);
  assert.equal(run(idx, 'مدرسه').length, 1);
  assert.equal(run(idx, 'تطعيم').length, 1);
  assert.equal(run(idx, 'غير موجود').length, 0);
});

test('fields normText and nextDay month-end clamp', () => {
  const Ultima = { el: () => ({}), register() {} };
  const ctx = { window: { Ultima } };
  runInNewContext(script('fields'), ctx);
  assert.equal(Ultima.fields.normText('مَدْرَسَة ١١'), Ultima.fields.normText('مدرسه 11'));
  assert.equal(Ultima.fields.match({ type: 'text' }, { op: 'contains', value: 'اكلم' }, 'أكلم محمود'), true);
  const past = new Date(); past.setDate(past.getDate() - 400);
  const iso = past.toISOString().slice(0, 10);
  assert.ok(Ultima.fields.nextDay(iso, 'month') >= new Date().toISOString().slice(0, 10));
});
