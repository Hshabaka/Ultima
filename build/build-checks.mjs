// C19 (first slice): standalone structural checks for the shipped build.
//
// What this checks, with no dependencies and no network access:
//   [html]     structure of the shipped HTML files (index.html via the './'
//              entry in files.json, plus every shipped *.html)
//   [css]      structure of the shipped CSS files
//   [manifest] structure of the shipped web app manifest, including that
//              data-URI PNG icons really are complete PNGs (not truncated,
//              IDAT zlib stream included) of the declared size
//   [size]     a size snapshot of every file in the actual Pages artifact
//              (raw + gzip bytes) for tracking; `--budget` also applies
//              committed ceilings for the artifact and startup HTML/CSS
//
// The HTML/CSS/manifest set is read from files.json, the same list the
// service worker precaches. The size snapshot instead uses the actual
// artifact file list from build/published-files.json (C18): its "cache"
// paths plus every "serve" destination, which includes the two historical
// evidence paths (js/vendor/VENDOR.md and build/files.py) that the
// precache list alone drops — 59 files on the C18 base, not 57. Only a
// tree without build/published-files.json (pre-C18, or a synthetic
// fixture) falls back to the precache list plus sw.js and files.json.
// Nothing here
// changes app behaviour or any publish file, and build/ is excluded from
// files.json, so adding these scripts does not alter the release.
//
// Run it directly:
//   node build/build-checks.mjs            checks + compact size totals
//   node build/build-checks.mjs --sizes    checks + full per-file snapshot
//   node build/build-checks.mjs --json     machine-readable result
//   node build/build-checks.mjs --root DIR check another tree (used by tests)
// Exit code 0 means every category passed; 1 prints one [category] line per
// problem. The pure checkers are exported for build/build-checks.test.mjs.
//
// The workflow opts into deterministic gzip ceilings with --budget.
// These checks do not claim timing, screen reader, or secret scanning coverage.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, inflateSync } from 'node:zlib';

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// ---------------------------------------------------------------- HTML ----
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img',
  'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

// Tokenise tags quote-aware, skipping comments and the doctype. Script and
// style bodies are raw text in HTML, so their contents are never scanned
// for tags (the shipped pages have no inline bodies, but stay correct if
// that ever changes).
function htmlTags(text, file, errors) {
  const tags = [];
  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt === -1) break;
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      if (end === -1) { errors.push(`[html] ${file}: unterminated comment at line ${lineOf(text, lt)}`); break; }
      i = end + 3; continue;
    }
    if (/^<!doctype/i.test(text.slice(lt, lt + 9))) {
      const end = text.indexOf('>', lt);
      if (end === -1) { errors.push(`[html] ${file}: unterminated doctype`); break; }
      tags.push({ name: '!doctype', index: lt, attrs: '' });
      i = end + 1; continue;
    }
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/.exec(text.slice(lt, lt + 64));
    if (!m) { i = lt + 1; continue; } // a literal '<' in text
    let j = lt + m[0].length, quote = null;
    while (j < text.length) {
      const c = text[j];
      if (quote) { if (c === quote) quote = null; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      j++;
    }
    if (j >= text.length) {
      errors.push(`[html] ${file}: unterminated <${m[2].toLowerCase()}> tag at line ${lineOf(text, lt)}`);
      break;
    }
    const rawAttrs = text.slice(lt + m[0].length, j);
    const tag = {
      name: m[2].toLowerCase(), closing: m[1] === '/',
      selfClosing: /\/\s*$/.test(rawAttrs), attrs: rawAttrs, index: lt,
    };
    tags.push(tag);
    i = j + 1;
    if (!tag.closing && !tag.selfClosing && (tag.name === 'script' || tag.name === 'style')) {
      const close = text.toLowerCase().indexOf(`</${tag.name}`, i);
      if (close === -1) {
        errors.push(`[html] ${file}: unclosed <${tag.name}> opened at line ${lineOf(text, lt)}`);
        break;
      }
      tag.body = text.slice(i, close);
      i = close; // the closing tag is tokenised on the next pass
    }
  }
  return tags;
}

const attr = (tag, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag.attrs);
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
};

// exists(relPath) is optional; when given, local script/style/manifest
// references must resolve to a real file next to the page.
export function checkHtml(file, text, exists = null) {
  const errors = [];
  const fail = msg => errors.push(`[html] ${file}: ${msg}`);
  if (!/^\s*<!doctype\s+html\s*>/i.test(text)) fail('missing <!doctype html> at the start of the file');
  const tags = htmlTags(text, file, errors);
  const open = name => tags.filter(t => t.name === name && !t.closing);
  for (const name of ['html', 'head', 'body']) {
    if (open(name).length !== 1) fail(`expected exactly one <${name}>, found ${open(name).length}`);
    if (tags.filter(t => t.name === name && t.closing).length !== 1)
      fail(`expected exactly one </${name}>, found ${tags.filter(t => t.name === name && t.closing).length}`);
  }
  if (open('html').length && !attr(open('html')[0], 'lang')) fail('<html> has no lang attribute');
  const head = open('head')[0], body = open('body')[0];
  if (head && body && head.index > body.index) fail('<head> must come before <body>');
  const headText = head ? text.slice(head.index, body ? body.index : text.length) : '';
  if (!/<meta\s+[^>]*charset\s*=\s*"?utf-8/i.test(headText)) fail('no <meta charset="utf-8"> in <head>');
  else if (text.toLowerCase().indexOf('charset') > 1024) fail('charset declaration is beyond the first 1024 bytes');
  if (!/<meta\s+[^>]*name\s*=\s*"viewport"/i.test(headText)) fail('no viewport <meta> in <head>');
  const title = /<title>([^<]*)<\/title>/i.exec(headText);
  if (!title || !title[1].trim()) fail('missing or empty <title> in <head>');

  // Tag balance for non-void elements (self-closing SVG elements included).
  const stack = [];
  for (const tag of tags) {
    if (tag.name === '!doctype') continue;
    if (tag.closing) {
      const top = stack.pop();
      if (!top) fail(`stray </${tag.name}> at line ${lineOf(text, tag.index)}`);
      else if (top.name !== tag.name)
        fail(`</${tag.name}> at line ${lineOf(text, tag.index)} closes <${top.name}> opened at line ${lineOf(text, top.index)}`);
    } else if (!tag.selfClosing && !VOID_TAGS.has(tag.name)) stack.push(tag);
  }
  for (const tag of stack) fail(`unclosed <${tag.name}> opened at line ${lineOf(text, tag.index)}`);

  const ids = new Map();
  for (const tag of tags) {
    if (tag.closing) continue;
    const id = attr(tag, 'id');
    if (id) {
      if (ids.has(id)) fail(`duplicate id "${id}" at line ${lineOf(text, tag.index)} (first at line ${ids.get(id)})`);
      else ids.set(id, lineOf(text, tag.index));
    }
    // The shipped CSP is script-src/style-src 'self', so inline script or
    // style bodies and inline event handlers would silently never run.
    if (tag.name === 'script' && !attr(tag, 'src') && (tag.body || '').trim())
      fail(`inline <script> body at line ${lineOf(text, tag.index)} would be blocked by the shipped CSP (script-src 'self')`);
    if (tag.name === 'style' && (tag.body || '').trim())
      fail(`inline <style> body at line ${lineOf(text, tag.index)} would be blocked by the shipped CSP (style-src 'self')`);
    const handler = /\son[a-z]+\s*=/i.exec(tag.attrs);
    if (handler) fail(`inline event handler "${handler[0].trim()}" on <${tag.name}> at line ${lineOf(text, tag.index)} would be blocked by the shipped CSP`);
    if (exists) {
      const ref = tag.name === 'script' ? attr(tag, 'src')
        : tag.name === 'link' ? attr(tag, 'href') : null;
      if (ref && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref) && !exists(ref.split(/[?#]/)[0]))
        fail(`<${tag.name}> references missing local file "${ref}" at line ${lineOf(text, tag.index)}`);
    }
  }
  return errors;
}

// ----------------------------------------------------------------- CSS ----
// Replace comment and string contents with spaces (newlines kept) so the
// structural scan never sees delimiters that are not really delimiters.
function maskCss(text, file, errors) {
  const out = [...text];
  let i = 0;
  while (i < text.length) {
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      if (end === -1) { errors.push(`[css] ${file}: unterminated comment at line ${lineOf(text, i)}`); break; }
      for (let k = i; k < end + 2; k++) if (out[k] !== '\n') out[k] = ' ';
      i = end + 2;
    } else if (text[i] === '"' || text[i] === "'") {
      const quote = text[i];
      let j = i + 1;
      while (j < text.length && text[j] !== quote && text[j] !== '\n') {
        if (text[j] === '\\') j++;
        j++;
      }
      if (j >= text.length || text[j] === '\n')
        errors.push(`[css] ${file}: unterminated string at line ${lineOf(text, i)}`);
      for (let k = i + 1; k < Math.min(j, text.length); k++) out[k] = ' ';
      i = j + 1;
    } else i++;
  }
  return out.join('');
}

function checkCssDeclarations(file, masked, start, end, errors) {
  // Split the block into top-level chunks on ';' (brace depth 0). A chunk
  // containing '{' is a nested rule; anything else must be a declaration.
  let depth = 0, chunkStart = start;
  const chunks = [];
  for (let i = start; i < end; i++) {
    if (masked[i] === '{') depth++;
    else if (masked[i] === '}') depth--;
    else if (masked[i] === ';' && depth === 0) { chunks.push([chunkStart, i]); chunkStart = i + 1; }
  }
  chunks.push([chunkStart, end]);
  for (const [s, e] of chunks) {
    const chunk = masked.slice(s, e);
    if (!chunk.trim()) continue;
    const brace = chunk.indexOf('{');
    if (brace !== -1) {
      if (!chunk.slice(0, brace).trim())
        errors.push(`[css] ${file}: nested rule with an empty selector at line ${lineOf(masked, s)}`);
      const innerEnd = chunk.lastIndexOf('}');
      checkCssDeclarations(file, masked, s + brace + 1, s + innerEnd, errors);
      continue;
    }
    const colon = chunk.indexOf(':');
    const property = colon === -1 ? '' : chunk.slice(0, colon).trim();
    if (colon === -1 || !/^(--[\w-]+|-?[a-zA-Z][a-zA-Z0-9-]*)$/.test(property))
      errors.push(`[css] ${file}: malformed declaration "${chunk.trim().slice(0, 60)}" at line ${lineOf(masked, s + (chunk.length - chunk.trimStart().length))} (expected "property: value")`);
    else if (!chunk.slice(colon + 1).trim())
      errors.push(`[css] ${file}: declaration "${property}" has an empty value at line ${lineOf(masked, s)}`);
  }
}

const NESTED_AT_RULES = /^@(media|supports|container|layer|document|keyframes|-webkit-keyframes)\b/i;

function checkCssRules(file, masked, start, end, errors) {
  let i = start;
  while (i < end) {
    // Read a prelude up to '{', ';' or the end of this rule list.
    let j = i, parens = 0;
    while (j < end) {
      const c = masked[j];
      if (c === '(') parens++;
      else if (c === ')') parens--;
      else if (parens === 0 && (c === '{' || c === ';')) break;
      j++;
    }
    const prelude = masked.slice(i, j).trim();
    if (j >= end) {
      if (prelude) errors.push(`[css] ${file}: dangling rule "${prelude.slice(0, 60)}" with no block at line ${lineOf(masked, i)}`);
      return;
    }
    if (masked[j] === ';') {
      if (prelude && !prelude.startsWith('@'))
        errors.push(`[css] ${file}: stray statement "${prelude.slice(0, 60)}" outside any rule at line ${lineOf(masked, i)}`);
      i = j + 1; continue;
    }
    if (!prelude) errors.push(`[css] ${file}: rule with an empty selector at line ${lineOf(masked, j)}`);
    // Find the matching '}' (balance was already verified globally).
    let depth = 1, k = j + 1;
    while (k < end && depth > 0) { if (masked[k] === '{') depth++; else if (masked[k] === '}') depth--; k++; }
    const blockEnd = k - 1;
    if (NESTED_AT_RULES.test(prelude)) checkCssRules(file, masked, j + 1, blockEnd, errors);
    else checkCssDeclarations(file, masked, j + 1, blockEnd, errors);
    i = k;
  }
}

export function checkCss(file, text) {
  const errors = [];
  if (/url\(\s*['"]?https?:/i.test(text) || /@import\s+(?:url\(\s*)?['"]?https?:/i.test(text))
    errors.push(`[css] ${file}: external http(s) resource reference; shipped CSS must be self-contained`);
  const masked = maskCss(text, file, errors);
  // Global delimiter balance, with the opening line for anything unclosed.
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < masked.length; i++) {
    const c = masked[i];
    if (c === '(' || c === '[' || c === '{') stack.push({ c, i });
    else if (pairs[c]) {
      const top = stack.pop();
      if (!top || top.c !== pairs[c])
        errors.push(`[css] ${file}: stray "${c}" at line ${lineOf(masked, i)}`);
    }
  }
  for (const { c, i } of stack)
    errors.push(`[css] ${file}: unclosed "${c}" opened at line ${lineOf(masked, i)}`);
  if (!errors.length) checkCssRules(file, masked, 0, masked.length, errors);
  return errors;
}

// ------------------------------------------------------------ manifest ----
const DISPLAY_MODES = new Set(['fullscreen', 'standalone', 'minimal-ui', 'browser']);
const ORIENTATIONS = new Set(['any', 'natural', 'landscape', 'landscape-primary',
  'landscape-secondary', 'portrait', 'portrait-primary', 'portrait-secondary']);
const ICON_PURPOSES = new Set(['any', 'maskable', 'monochrome']);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = bytes => {
  let crc = 0xffffffff;
  for (const b of bytes) crc = CRC_TABLE[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

// Channels per PNG color type, and the bit depths each type allows.
const PNG_CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const PNG_BIT_DEPTHS = {
  0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16],
};
// Far beyond any manifest icon's raw pixels; only a decompression-bomb
// guard for the inflate below, not a size budget on the shipped files.
const PNG_MAX_RAW_BYTES = 256 * 1024 * 1024;

// Raw (inflated) IDAT size a PNG of this IHDR must decode to: one filter
// byte plus the packed pixels per row, summed over the Adam7 passes when
// interlaced. Null when the IHDR fields are not a valid PNG combination.
function pngRawSize({ width, height, bitDepth, colorType, compression, filter, interlace }) {
  const channels = PNG_CHANNELS[colorType];
  if (!channels || !PNG_BIT_DEPTHS[colorType].includes(bitDepth)) return null;
  if (compression !== 0 || filter !== 0 || (interlace !== 0 && interlace !== 1)) return null;
  const bitsPerPixel = channels * bitDepth;
  // [xStart, yStart, xStep, yStep] per pass; non-interlaced is one pass.
  const passes = interlace
    ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4],
       [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]
    : [[0, 0, 1, 1]];
  let total = 0;
  for (const [xStart, yStart, xStep, yStep] of passes) {
    if (width <= xStart || height <= yStart) continue;
    const passWidth = Math.ceil((width - xStart) / xStep);
    const passHeight = Math.ceil((height - yStart) / yStep);
    total += passHeight * (1 + Math.ceil(passWidth * bitsPerPixel / 8));
  }
  return total;
}

// Width/height of a complete PNG, or null when the bytes are not one.
// The whole chunk stream is walked — IHDR first, at least one IDAT, IEND
// last with nothing after it, every chunk fully inside the buffer with a
// matching CRC — so a truncated icon (header-only, cut mid-IDAT, missing
// IEND) is rejected instead of passing on its header alone. Chunk framing
// alone is not enough, though: a PNG whose IDAT payload is a truncated
// zlib stream can still carry valid chunk lengths, CRCs and IEND, so the
// concatenated IDAT data must also inflate cleanly (stream end reached,
// Adler-32 verified by zlib) to exactly the raw size the IHDR implies.
function pngSize(bytes) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 8 || sig.some((b, i) => bytes[i] !== b)) return null;
  let offset = 8, size = null, ihdr = null, seenIend = false;
  const idat = [];
  while (offset < bytes.length) {
    if (bytes.length - offset < 8) return null; // no room for length + type
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) return null;
    // Chunk data plus its 4 CRC bytes must lie inside the buffer.
    if (length > bytes.length - offset - 12) return null;
    const dataStart = offset + 8, dataEnd = dataStart + length;
    if (crc32(bytes.subarray(offset + 4, dataEnd)) !== bytes.readUInt32BE(dataEnd))
      return null;
    if (size === null) {
      if (type !== 'IHDR' || length !== 13) return null;
      ihdr = {
        width: bytes.readUInt32BE(dataStart), height: bytes.readUInt32BE(dataStart + 4),
        bitDepth: bytes[dataStart + 8], colorType: bytes[dataStart + 9],
        compression: bytes[dataStart + 10], filter: bytes[dataStart + 11],
        interlace: bytes[dataStart + 12],
      };
      size = { width: ihdr.width, height: ihdr.height };
      if (!size.width || !size.height) return null;
    } else if (type === 'IHDR') return null;
    if (type === 'IDAT') idat.push(bytes.subarray(dataStart, dataEnd));
    offset = dataEnd + 4;
    if (type === 'IEND') {
      if (length !== 0) return null;
      seenIend = true;
      break;
    }
  }
  if (!size || !idat.length || !seenIend || offset !== bytes.length) return null;
  const rawSize = pngRawSize(ihdr);
  if (rawSize === null || rawSize > PNG_MAX_RAW_BYTES) return null;
  let raw;
  try {
    // maxOutputLength caps expansion at the expected size: a stream that
    // inflates past it (or never reaches its end, as a truncated IDAT
    // does) throws instead of returning partial pixels.
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: rawSize });
  } catch { return null; }
  if (raw.length !== rawSize) return null;
  return size;
}

// exists(relPath) is optional; when given, local icon files must exist.
export function checkManifest(file, text, exists = null) {
  const errors = [];
  const fail = msg => errors.push(`[manifest] ${file}: ${msg}`);
  let m;
  try { m = JSON.parse(text); }
  catch (e) { fail(`invalid JSON (${e.message})`); return errors; }
  if (!m || typeof m !== 'object' || Array.isArray(m)) { fail('top level must be a JSON object'); return errors; }
  if (!String(m.name || m.short_name || '').trim()) fail('missing "name" (or "short_name")');
  if (!m.start_url) fail('missing "start_url"');
  if (!m.scope) fail('missing "scope"');
  if (m.display !== undefined && !DISPLAY_MODES.has(m.display))
    fail(`"display" is "${m.display}", expected one of ${[...DISPLAY_MODES].join(', ')}`);
  if (m.orientation !== undefined && !ORIENTATIONS.has(m.orientation))
    fail(`"orientation" is "${m.orientation}", which is not a valid orientation`);
  for (const key of ['theme_color', 'background_color'])
    if (m[key] !== undefined && !/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(m[key]))
      fail(`"${key}" is "${m[key]}", expected a hex color like #f3f4f0`);
  if (m.id !== undefined && typeof m.id !== 'string') fail('"id" must be a string');
  if (m.start_url && m.scope) {
    // Resolution only, against a placeholder origin: no external check.
    const base = 'https://local.invalid/app/' + file.replace(/[^/]*$/, '');
    try {
      const start = new URL(m.start_url, base), scope = new URL(m.scope, base);
      if (!start.href.startsWith(scope.href))
        fail(`"start_url" (${m.start_url}) is outside "scope" (${m.scope})`);
    } catch { fail('"start_url" or "scope" is not a resolvable URL'); }
  }
  if (!Array.isArray(m.icons) || !m.icons.length) { fail('missing or empty "icons" array'); return errors; }
  let largest = 0;
  m.icons.forEach((icon, n) => {
    const label = `icons[${n}]`;
    if (!icon || typeof icon !== 'object') { fail(`${label} must be an object`); return; }
    if (icon.type !== undefined && !/^image\//.test(icon.type))
      fail(`${label} "type" is "${icon.type}", expected an image type`);
    for (const purpose of String(icon.purpose || 'any').split(/\s+/))
      if (!ICON_PURPOSES.has(purpose)) fail(`${label} "purpose" contains "${purpose}", expected any/maskable/monochrome`);
    const declared = [];
    if (icon.sizes !== undefined) {
      for (const size of String(icon.sizes).split(/\s+/)) {
        if (size === 'any') continue;
        const sm = /^(\d+)x(\d+)$/.exec(size);
        if (!sm) fail(`${label} "sizes" contains "${size}", expected e.g. "192x192"`);
        else declared.push({ width: +sm[1], height: +sm[2] });
      }
    }
    for (const d of declared) largest = Math.max(largest, d.width, d.height);
    if (typeof icon.src !== 'string' || !icon.src) {
      fail(`${label} "src" must be a non-empty string, got ${Array.isArray(icon.src) ? 'array' : typeof icon.src}`);
      return;
    }
    const dataPng = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/.exec(icon.src);
    if (icon.src.startsWith('data:')) {
      if (!dataPng) { fail(`${label} "src" is a data URI but not data:image/png;base64`); return; }
      const actual = pngSize(Buffer.from(dataPng[1], 'base64'));
      if (!actual) { fail(`${label} data URI does not decode to a complete PNG (truncated or malformed)`); return; }
      if (declared.length && !declared.some(d => d.width === actual.width && d.height === actual.height))
        fail(`${label} declares sizes "${icon.sizes}" but the PNG is actually ${actual.width}x${actual.height}`);
    } else if (/^https?:/i.test(icon.src)) {
      fail(`${label} "src" is an external URL; shipped icons must be local or data URIs`);
    } else if (exists && !exists(icon.src.split(/[?#]/)[0])) {
      fail(`${label} "src" references missing local file "${icon.src}"`);
    }
  });
  if (largest < 512)
    fail(`largest declared icon is ${largest || 'unknown'}px; installability needs at least one 512x512 icon (and a 192x192)`);
  return errors;
}

// ------------------------------------------------------- shipped set ------
export function shippedFiles(root) {
  const manifestPath = join(root, 'files.json');
  if (existsSync(manifestPath)) {
    const listed = JSON.parse(readFileSync(manifestPath, 'utf8')).files || [];
    // './' is the app shell, stored once: it is index.html on disk.
    return listed.map(f => (f === './' ? 'index.html' : f));
  }
  // Fallback for a tree without files.json (test fixtures): the obvious
  // shipped set at the root and in css/.
  const found = [];
  for (const name of readdirSync(root))
    if (/\.(html|css|webmanifest)$/.test(name)) found.push(name);
  const cssDir = join(root, 'css');
  if (existsSync(cssDir))
    for (const name of readdirSync(cssDir)) if (name.endsWith('.css')) found.push(`css/${name}`);
  return found.sort();
}

// The actual Pages artifact file list (C18): build/published-files.json
// "cache" paths (destination = source) plus its "serve" mapping
// (destination -> source), evidence paths included. Returns entries of
// { file, source, required }; problems are reported as [size] errors.
// A tree without that config (pre-C18 or a synthetic fixture) falls back
// to the precache list plus sw.js and files.json, as before.
export function artifactEntries(root, shipped, errors = []) {
  const configPath = join(root, 'build', 'published-files.json');
  if (!existsSync(configPath))
    return [...new Set([...shipped, 'sw.js', 'files.json'])]
      .map(file => ({ file, source: file, required: shipped.includes(file) }));
  let config;
  try { config = JSON.parse(readFileSync(configPath, 'utf8')); }
  catch (e) {
    errors.push(`[size] build/published-files.json: invalid JSON (${e.message})`);
    return [];
  }
  const cache = config && config.cache, pdf = config?.pdf ?? [], serve = config && config.serve;
  if (!Array.isArray(cache) || !cache.every(f => typeof f === 'string')
      || !Array.isArray(pdf) || !pdf.every(f => typeof f === 'string')
      || !serve || typeof serve !== 'object' || Array.isArray(serve)
      || !Object.values(serve).every(f => typeof f === 'string')) {
    errors.push('[size] build/published-files.json: expected "cache" (array of paths) and "serve" (object mapping destination to source path)');
    return [];
  }
  const entries = [
    ...[...cache, ...pdf].map(file => ({ file, source: file, required: true })),
    ...Object.entries(serve).map(([file, source]) => ({ file, source, required: true })),
  ];
  const seen = new Set();
  return entries.filter(({ file, source }) => {
    for (const path of [file, source])
      if (!path || path.startsWith('/') || path.split('/').includes('..')) {
        errors.push(`[size] build/published-files.json: artifact path "${path}" is not a relative path inside the tree`);
        return false;
      }
    if (seen.has(file)) {
      errors.push(`[size] build/published-files.json: artifact path "${file}" is listed more than once`);
      return false;
    }
    seen.add(file);
    return true;
  });
}

/* Measure the same allowlisted file set already used by the snapshot, not the source tree. */
export function checkSizeBudget(snapshot, limits) {
  if (!limits || typeof limits !== 'object' || !Number.isSafeInteger(limits.artifactGzip) || limits.artifactGzip <= 0 ||
      !Array.isArray(limits.shellFiles) || !limits.shellFiles.length || limits.shellFiles.some(f => typeof f !== 'string' || !f) ||
      new Set(limits.shellFiles).size !== limits.shellFiles.length || !Number.isSafeInteger(limits.shellGzip) || limits.shellGzip <= 0)
    return ['[budget] expected positive artifactGzip and shellGzip byte limits and a nonempty list of distinct shellFiles'];
  const errors = [];
  const startup = limits.startupJsFiles === undefined && limits.startupJsGzip === undefined ? null
    : (Array.isArray(limits.startupJsFiles) && limits.startupJsFiles.length && limits.startupJsFiles.every(f => typeof f === 'string' && f) &&
       new Set(limits.startupJsFiles).size === limits.startupJsFiles.length && Number.isSafeInteger(limits.startupJsGzip) && limits.startupJsGzip > 0)
      ? limits.startupJsFiles : false;
  if (startup === false)
    return ['[budget] expected a positive startupJsGzip limit and a nonempty list of distinct startupJsFiles'];
  const files = new Map(snapshot.map(f => [f.file, f.gzip]));
  const check = (name, size, limit) => {
    if (size > limit) errors.push(`[budget] ${name}: ${size} gzip bytes exceed the ${limit} byte limit`);
  };
  check('Pages artifact', snapshot.reduce((sum, f) => sum + f.gzip, 0), limits.artifactGzip);
  const missing = limits.shellFiles.filter(f => !files.has(f));
  if (missing.length) errors.push(`[budget] shell budget references missing artifact files: ${missing.join(', ')}`);
  else check('startup HTML and stylesheet subset', limits.shellFiles.reduce((sum, f) => sum + files.get(f), 0), limits.shellGzip);
  if (startup) {
    const missingJs = startup.filter(f => !files.has(f));
    if (missingJs.length) errors.push(`[budget] startup JS budget references missing artifact files: ${missingJs.join(', ')}`);
    else check('startup JavaScript subset', startup.reduce((sum, f) => sum + files.get(f), 0), limits.startupJsGzip);
  }
  return errors;
}

export function runChecks(root) {
  const errors = [];
  const shipped = shippedFiles(root);
  const html = shipped.filter(f => f.endsWith('.html'));
  const css = shipped.filter(f => f.endsWith('.css'));
  const manifests = shipped.filter(f => f.endsWith('.webmanifest'));
  const read = (category, file) => {
    try { return readFileSync(join(root, file), 'utf8'); }
    catch { errors.push(`[${category}] ${file}: shipped file is missing or unreadable`); return null; }
  };
  for (const file of html) {
    const text = read('html', file);
    if (text !== null)
      errors.push(...checkHtml(file, text, ref => existsSync(join(root, dirname(file), ref))));
  }
  for (const file of css) {
    const text = read('css', file);
    if (text !== null) errors.push(...checkCss(file, text));
  }
  for (const file of manifests) {
    const text = read('manifest', file);
    if (text !== null)
      errors.push(...checkManifest(file, text, ref => existsSync(join(root, dirname(file), ref))));
  }
  if (!html.length) errors.push('[html] no shipped HTML file found in files.json');
  if (!css.length) errors.push('[css] no shipped CSS file found in files.json');
  if (!manifests.length) errors.push('[manifest] no shipped web manifest found in files.json');

  // Size snapshot for tracking: every file in the actual Pages artifact
  // (see artifactEntries), evidence paths included.
  const snapshot = [];
  for (const { file, source, required } of artifactEntries(root, shipped, errors)) {
    const path = join(root, source);
    if (!existsSync(path)) {
      if (required) errors.push(`[size] ${file}: artifact file is missing`);
      continue;
    }
    const bytes = readFileSync(path);
    if (bytes.length === 0) errors.push(`[size] ${file}: artifact file is empty (0 bytes)`);
    snapshot.push({ file, bytes: bytes.length, gzip: gzipSync(bytes).length });
  }
  snapshot.sort((a, b) => b.bytes - a.bytes);
  const totals = {
    files: snapshot.length,
    bytes: snapshot.reduce((n, s) => n + s.bytes, 0),
    gzip: snapshot.reduce((n, s) => n + s.gzip, 0),
  };
  return { errors, checked: { html, css, manifest: manifests }, sizes: snapshot, totals };
}

// ----------------------------------------------------------------- CLI ----
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const rootArg = args.indexOf('--root');
  const root = rootArg !== -1 ? resolve(args[rootArg + 1])
    : resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const result = runChecks(root);
  if (args.includes('--budget')) {
    try {
      const limits = JSON.parse(readFileSync(join(root, 'build', 'size-budget.json'), 'utf8'));
      result.errors.push(...checkSizeBudget(result.sizes, limits));
    } catch (e) { result.errors.push(`[budget] build/size-budget.json could not be read or parsed: ${e.message}`); }
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 1));
  } else {
    for (const [category, files] of Object.entries(result.checked))
      console.log(`[${category}] checked ${files.length} shipped file(s): ${files.join(', ')}`);
    if (args.includes('--sizes')) {
      console.log('[size] snapshot (raw / gzip bytes), largest first:');
      for (const s of result.sizes) console.log(`  ${String(s.bytes).padStart(9)} ${String(s.gzip).padStart(9)}  ${s.file}`);
    }
    console.log(`[size] ${result.totals.files} files, ${result.totals.bytes} bytes raw, ${result.totals.gzip} bytes gzip`);
    if (!result.errors.length) console.log('build checks passed: html, css, manifest structure OK; size snapshot recorded above');
  }
  for (const error of result.errors) console.error(error);
  if (result.errors.length) {
    console.error(`build checks FAILED with ${result.errors.length} problem(s)`);
    process.exit(1);
  }
}
