/* C03: disposable long-PDF viewer, no account or network outside loopback. */
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';

const base = new URL(process.env.BASE || 'http://127.0.0.1:8901/');
assert.equal(base.hostname, '127.0.0.1');
const engine = process.env.ENGINE || 'chromium';
const count = 24;
function pdfFixture() {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${Array.from({length: count}, (_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${count} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  for (let i = 0; i < count; i++) {
    const paint = i % 2 ? '0.12 0.3 0.6' : '0.3 0.5 0.14';
    const stream = `BT /F1 24 Tf 50 680 Td (Synthetic PDF page ${i+1} of ${count}) Tj ET\n${paint} rg 45 100 500 450 re f\n`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5+i*2} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`);
  }
  let doc = '%PDF-1.4\n';
  const offsets = objects.map((obj, i) => {
    const offset = Buffer.byteLength(doc); doc += `${i+1} 0 obj\n${obj}\nendobj\n`; return offset;
  });
  const xref = Buffer.byteLength(doc);
  doc += `xref\n0 ${offsets.length+1}\n0000000000 65535 f \n`;
  doc += offsets.map(n => `${String(n).padStart(10,'0')} 00000 n \n`).join('');
  doc += `trailer\n<< /Size ${offsets.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(doc).toString('base64');
}

const browser = await ({ chromium, firefox, webkit })[engine].launch(engine === 'chromium' ? { executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome' } : {});
async function start({ denyWorker = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3,
    isMobile: engine !== 'firefox', hasTouch: true, serviceWorkers: 'block' });
  const failures = [];
  await ctx.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.origin !== base.origin || r.request().method() !== 'GET') return r.abort();
    if (denyWorker && u.pathname.endsWith('/js/vendor/pdf.worker.part2.txt')) return r.fulfill({ status: 503, body: 'Synthetic temporary failure' });
    return r.continue();
  });
  ctx.on('page', page => page.on('pageerror', error => failures.push(error.message)));
  const app = await ctx.newPage();
  await app.goto(base.href);
  const [viewer] = await Promise.all([ctx.waitForEvent('page'), app.evaluate(bytes => {
    const pdf = URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], { type: 'application/pdf' }));
    window.open('viewer.html?' + new URLSearchParams({src: pdf,name: 'synthetic-long.pdf',type: 'application/pdf'}), '_blank');
  }, pdfFixture())]);
  return {ctx, viewer, failures};
}
try {
  const good = await start();
  try {
    const {viewer} = good;
    await viewer.waitForFunction(n => document.querySelectorAll('.pdfwrap canvas').length === n, count);
    const first = viewer.locator('.pdfwrap canvas').first(), last = viewer.locator('.pdfwrap canvas').last();
    const scroll = lastPage => viewer.locator('.pdfwrap').evaluate((e, end) => { e.scrollTop = end ? e.scrollHeight : 0; }, lastPage);
    const waitPaint = async (n, color) => viewer.waitForFunction(([i, channel]) => {
      const c = document.querySelectorAll('.pdfwrap canvas')[i];
      if (!c?.width) return false;
      const p = c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data;
      return p[channel] > 115 && [0,1,2].filter(i=>i!==channel).every(i=>p[channel]>p[i]+35) && p[3] === 255;
    }, [n, color]);
    await waitPaint(0, 1);
    const countAllocated = await viewer.locator('.pdfwrap canvas').evaluateAll(pages => pages.filter(c => c.width > 0).length);
    assert.ok(countAllocated <= 6, `too many allocated surfaces: ${countAllocated}`);
    assert.ok(await first.evaluate(c => c.width <= c.clientWidth * 2 + 1));
    assert.equal(await last.evaluate(c => c.width), 0);
    await scroll(true);
    await waitPaint(count - 1, 2);
    await viewer.waitForFunction(() => document.querySelector('.pdfwrap canvas').width === 0);
    for (let i=0; i<6; i++) await scroll(i % 2 === 0);
    await scroll(false);
    await waitPaint(0, 1);
    await viewer.waitForFunction(() => document.querySelector('.pdfwrap canvas:last-child').width === 0);
    console.log(`C03 ${engine}: 24 placeholders, ${countAllocated} nearby buffers, DPR capped; final page and return paint and free distant buffers.`);
  } finally { await good.ctx.close(); }
  assert.deepEqual(good.failures, []);
  const denied = await start({denyWorker:true});
  try {
    await denied.viewer.getByText('This PDF cannot be shown here.',{exact:true}).waitFor();
    await denied.viewer.getByRole('link',{name:'Download synthetic-long.pdf',exact:true}).waitFor();
    assert.equal(await denied.viewer.locator('canvas').count(),0);
  } finally { await denied.ctx.close(); }
  assert.deepEqual(denied.failures, []);
  console.log('C03: a failed worker-part HTTP response offers the original download without a broken viewer.');
} finally { await browser.close(); }
