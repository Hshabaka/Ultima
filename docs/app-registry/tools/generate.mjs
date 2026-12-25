#!/usr/bin/env node
/* Development-only static index. No application source is executed. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../..');
const out = join(here, '../generated');
const argv = process.argv.slice(2);
const flags = argv.filter(arg => arg.startsWith('--'));
if (flags.some(flag => !['--check', '--self-test'].includes(flag))) throw new Error('Unknown flag');
const deps = argv.find(arg => !arg.startsWith('--'));
if (!deps || !existsSync(join(deps, 'package.json'))) throw new Error('Pass the absolute path to the installed locked CI dependency directory (see README)');
const require = createRequire(join(deps, 'package.json'));
const espree = require('espree');
const { analyze } = require('eslint-scope');
const check = flags.includes('--check');
const selfTest = flags.includes('--self-test');
const read = path => readFileSync(join(root, path), 'utf8');
const json = path => JSON.parse(read(path));
const hash = (data, alg = 'sha256') => createHash(alg).update(data).digest('hex');
const ftypes = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const classes = new Set(['ClassDeclaration', 'ClassExpression']);
const loc = (node, end = false) => {
  const p = node.loc[end ? 'end' : 'start'];
  return `${p.line}:${p.column + 1}`;
};
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const key = (n, computed) => n && (!computed && (n.type === 'Identifier' || n.type === 'PrivateIdentifier') ? n.name : n.type === 'Literal' && ['string', 'number'].includes(typeof n.value) ? String(n.value) : null);
const elt = (n, k) => n + (k && /^[$\w]+$/.test(k) ? '.' + k : '[' + JSON.stringify(k) + ']');
const property = n => key(n.key, n.computed);
const member = n => key(n.property, n.computed);
const builtinContexts = new Set(['setTimeout', 'setInterval', 'requestAnimationFrame', 'requestIdleCallback', 'queueMicrotask', 'Promise', 'MutationObserver', 'IntersectionObserver', 'ResizeObserver', 'Worker']);
const short = n => n && (n.type === 'Identifier' ? n.name : n.type === 'MemberExpression' ? member(n) : null);
const hint = (p, n) => {
  if (p?.type === 'CallExpression' || p?.type === 'NewExpression') {
    if (p.callee === n) return 'immediate invocation';
    const fn = short(p.callee);
    if (fn === 'addEventListener' || fn === 'removeEventListener') return `${fn} ${key(p.arguments[0], true) ?? '(dynamic event)'}`;
    return `${fn ?? 'dynamic call'} argument ${p.arguments.indexOf(n) + 1}`;
  }
  if (p?.type === 'AssignmentExpression') return `assignment to ${short(p.left) ?? 'computed target'}`;
  if (p?.type === 'ReturnStatement') return 'returned closure';
  return 'anonymous';
};

function parse(path, code, sourceType) {
  const ast = espree.parse(code, { ecmaVersion: 'latest', sourceType, loc: true, range: true, tokens: true });
  const scope = analyze(ast, { ecmaVersion: 2025, sourceType });
  const refs = new Map(), parents = new Map(), byId = new Map(), owners = new Map(), methods = new Map();
  for (const s of scope.scopes) {
    for (const v of s.variables) for (const i of v.identifiers) byId.set(i, v);
    for (const r of s.references) if (r.isRead()) refs.set(r.identifier, r.resolved);
  }
  const nodes = [], fns = [];
  function walk(n, p, owner, ownerClass) {
    parents.set(n, p);
    owners.set(n, owner);
    if (ownerClass) methods.set(n, ownerClass);
    if (classes.has(n.type)) ownerClass = n;
    nodes.push(n);
    if (ftypes.has(n.type)) {
      let name = n.id?.name;
      if (!name && p?.type === 'VariableDeclarator' && p.id.type === 'Identifier') name = p.id.name;
      if (!name && ['MethodDefinition', 'Property', 'PropertyDefinition'].includes(p?.type)) name = property(p) ?? '(computed member)';
      if (!name) name = hint(p, n);
      const kind = p?.type === 'MethodDefinition' ? p.kind : p?.kind === 'get' || p?.kind === 'set' ? p.kind : p?.method ? 'object method' : n.type;
      owner = { node: n, name, parent: owner, path, place: loc(['MethodDefinition', 'PropertyDefinition'].includes(p?.type) ? p : n), uses: new Map(), exportSlots: new Set(), kind };
      fns.push(owner);
    }
    for (const [field, value] of Object.entries(n)) {
      if (['loc', 'range', 'tokens', 'comments'].includes(field)) continue;
      if (Array.isArray(value)) { for (const child of value) if (child?.type) walk(child, n, owner, ownerClass); }
      else if (value?.type) walk(value, n, owner, ownerClass);
    }
  }
  walk(ast, null, null, null);
  return { path, code, ast, refs, parents, byId, owners, methods, fns, nodes,
    vars: new Set([...byId.values()]), nodeFn: new Map(fns.map(fn => [fn.node, fn])), alias: new Map(), obj: new Map(), klass: new Map(), via: new Map() };
}

const unwrap = n => n && (['ChainExpression', 'AwaitExpression'].includes(n.type) ? unwrap(n.expression || n.argument) : n);
const globalSlots = new Map([['Ultima', 'web:Ultima'], ['UltimaTheme', 'web:UltimaTheme'], ['UltimaPdfOffline', 'web:UltimaPdfOffline']]);
const browsers = new Set(['window', 'globalThis', 'self']);
const localKey = (s, v) => `local:${s.path}:${loc(v.identifiers[0] || v.scope.block)}:${v.name}`;
const anonKey = (s, n) => `object:${s.path}:${loc(n)}`;
function targets(s, node) {
  const n = unwrap(node);
  if (!n) return [];
  switch (n.type) {
    case 'Identifier': {
      const v = s.refs.get(n) || s.byId.get(n);
      return v ? s.alias.get(v) || [localKey(s, v)] : globalSlots.has(n.name) ? [globalSlots.get(n.name)] : [];
    }
    case 'AssignmentExpression': return n.operator === '=' ? targets(s, n.left) : [];
    case 'ObjectExpression': return [s.obj.get(n) || anonKey(s, n)];
    case 'LogicalExpression': {
      if (!['||', '??'].includes(n.operator)) return [];
      const left = targets(s, n.left), right = targets(s, n.right);
      return left.filter(x => right.includes(x)); // both arms must have the same symbolic slot
    }
    case 'ThisExpression': {
      // Ignore non-lexical this unless it is visibly inside a method, not an intervening function.
      let fn = s.owners.get(n);
      while (fn?.node.type === 'ArrowFunctionExpression') fn = fn.parent;
      const def = fn && s.parents.get(fn.node);
      if (def?.type === 'MethodDefinition') {
        const klass = s.methods.get(def);
        if (klass && s.klass.has(klass)) return [s.klass.get(klass) + (def.static ? '' : '.prototype')];
      }
      if (def?.type === 'Property' && def.method) return targets(s, s.parents.get(def));
      return [];
    }
    case 'MemberExpression': {
      const k = member(n);
      if (k === null) return [];
      const obj = unwrap(n.object);
      if (obj?.type === 'Identifier' && browsers.has(obj.name) && s.refs.get(obj) === null && globalSlots.has(k)) return [globalSlots.get(k)];
      return targets(s, n.object).map(p => elt(p, k));
    }
    case 'NewExpression': return targets(s, n.callee).map(p => p + '.prototype');
    case 'CallExpression': {
      // Frozen literals and recognized factory result slots. A call result is a distinct namespace.
      const callee = n.callee;
      if (callee.type === 'MemberExpression' && member(callee) === 'freeze' && callee.object.name === 'Object') return targets(s, n.arguments[0]);
      return targets(s, callee).map(p => p + '()');
    }
    default: return [];
  }
}

function assignedSlot(s, n, calls) {
  const p = s.parents.get(n);
  if (!p) return null;
  if (p.type === 'AssignmentExpression' && p.right === n) return targets(s, p.left)[0];
  if (p.type === 'VariableDeclarator' && p.init === n && p.id.type === 'Identifier') return targets(s, p.id)[0];
  if (p.type === 'Property' && p.value === n && property(p) !== null) {
    const obj = s.parents.get(p);
    const base = obj.type === 'ObjectExpression' && targets(s, obj)[0];
    return base ? elt(base, property(p)) : null;
  }
  if (p.type === 'CallExpression' && p.arguments[0] === n && p.callee.type === 'MemberExpression' && p.callee.object.name === 'Object' && member(p.callee) === 'freeze') return assignedSlot(s, p, calls);
  if (p.type === 'CallExpression' && p.arguments[0] === n && targets(s, p.callee).includes('web:Ultima.register') && n.type === 'ObjectExpression') {
    const id = n.properties.find(x => x.type === 'Property' && property(x) === 'id');
    if (id && id.value.type === 'Literal') return elt('web:Ultima.views', String(id.value.value));
  }
  let owner;
  if (p.type === 'ReturnStatement') owner = s.owners.get(p);
  if (p.type === 'ArrowFunctionExpression' && p.body === n) owner = s.nodeFn.get(p);
  if (owner && calls.has(owner)) return calls.get(owner)[0] + '()';
  return null;
}

function bindings(s) {
  const objNodes = s.nodes.filter(n => n.type === 'ObjectExpression');
  const clsNodes = s.nodes.filter(n => classes.has(n.type));
  const calls = new Map();
  for (let pass = 0; pass < 8; pass++) {
    let changed = 0;
    const set = (map, k, val) => {
      if (!val || JSON.stringify(map.get(k)) === JSON.stringify(val)) return;
      map.set(k, val); changed++;
    };
    for (const v of s.vars) {
      if (v.defs.length !== 1 || v.references.some(r => r.isWrite() && !r.init)) continue;
      const d = v.defs[0];
      if (d.type !== 'Variable' || !d.node.init) continue;
      const n = unwrap(d.node.init);
      // Do not make literal/value definitions or self-referential calls into aliases.
      if (n.type === 'ObjectExpression' || ftypes.has(n.type) || classes.has(n.type)) continue;
      let found = targets(s, n);
      if (d.node.id.type === 'ObjectPattern') {
        const p = d.node.id.properties.find(prop => prop.value === d.name);
        found = p && property(p) !== null ? found.map(x => elt(x, property(p))) : [];
      } else if (d.node.id.type !== 'Identifier') found = [];
      if (found.length && !found.some(x => x.startsWith(localKey(s, v)))) set(s.alias, v, found);
    }
    for (const n of clsNodes) {
      const slot = n.id && targets(s, n.id)[0] || assignedSlot(s, n, calls) || anonKey(s, n);
      set(s.klass, n, slot);
    }
    for (const fn of s.fns) {
      const n = fn.node, p = s.parents.get(n);
      let def = n.type === 'FunctionDeclaration' ? targets(s, n.id)[0] : assignedSlot(s, n, calls);
      if (p?.type === 'MethodDefinition' || p?.type === 'PropertyDefinition') {
        const cls = s.methods.get(p);
        if (cls && property(p) !== null) def = p.kind === 'constructor' ? s.klass.get(cls) : elt(s.klass.get(cls) + (p.static ? '' : '.prototype'), property(p));
      }
      set(calls, fn, [def || `closure:${s.path}:${fn.place}`]);
    }
    for (const n of objNodes) {
      const address = assignedSlot(s, n, calls);
      if (address) set(s.obj, n, address);
    }
    if (!changed) return calls;
  }
  return calls; // Bounded representation; unsupported recursive/data-flow aliases stay unverified.
}

function index(sources, followParameters = false) {
  const slots = new Map(), all = new Map(), uncertain = [], candidates = new Map(), argSources = new Map();
  const put = (slot, fn) => {
    if (!slots.has(slot)) slots.set(slot, new Set());
    const group = slots.get(slot), old = group.size;
    group.add(fn);
    if (slot.startsWith('web:')) fn.exportSlots.add(slot.slice(4));
    return old !== group.size;
  };
  const add = (fn, s, n, type, detail = '') => {
    const owner = s.owners.get(n);
    const item = { path: s.path, where: loc(n), by: owner?.name || 'file top level', type, detail };
    fn.uses.set(`${item.path}:${item.where}:${type}:${detail}`, item);
  };
  const bridges = [];
  for (const s of sources) {
    const b = bindings(s);
    all.set(s.path, b);
    for (const [fn, [slot]] of b) {
      put(slot, fn);
      // Browsers call inline callback functions; include the registration/invocation itself.
      const p = s.parents.get(fn.node);
      const inlineCallee = ['CallExpression', 'NewExpression'].includes(p?.type);
      const callbackProperty = p?.type === 'Property' && s.parents.get(p)?.type === 'ObjectExpression';
      if ((inlineCallee && (p.callee === fn.node || p.arguments.includes(fn.node))) || (p?.type === 'AssignmentExpression' && /^on\w+$/.test(short(p.left) || ''))) {
        add(fn, s, p, p.callee === fn.node ? 'call' : 'inline callback site', hint(p, fn.node));
      } else if (callbackProperty) {
        const obj = s.parents.get(p), placement = s.parents.get(obj);
        if (placement?.type === 'CallExpression') add(fn, s, placement, 'option supplied', `${property(p) ?? 'computed member'} in ${hint(placement,obj)}`);
        if (placement?.type === 'ReturnStatement') add(fn, s, placement, 'returned object member', property(p) ?? 'computed member');
      }
    }
    for (const n of s.nodes) {
      let left = [], right = [];
      if (n.type === 'AssignmentExpression' && n.operator === '=' && !ftypes.has(n.right.type)) { left = targets(s, n.left); right = targets(s, n.right); }
      if (n.type === 'Property' && s.parents.get(n)?.type === 'ObjectExpression' && property(n) !== null) {
        left = targets(s, s.parents.get(n)).map(p => elt(p, property(n))); right = targets(s, n.value);
      }
      if (left.length && right.length) bridges.push({ left, right, s, n });
    }
  }
  // Propagate static exports, bound aliases and factory-returned object members across aliases.
  // Index bridges by right-side slot per pass instead of taking a Cartesian product.
  for (let pass = 0; pass < 5; pass++) {
    let changed = false;
    const returns = new Map();
    for (const slot of slots.keys()) {
      const at = slot.indexOf('()');
      if (at < 0) continue;
      const prefix = slot.slice(0, at);
      if (!returns.has(prefix)) returns.set(prefix, []);
      returns.get(prefix).push(slot);
    }
    for (const { left, right } of bridges) for (const r of right) for (const l of left) {
      if (l === r || l.startsWith(r + '()')) continue;
      for (const fn of slots.get(r) || []) if (put(l, fn)) changed = true;
      for (const rSlot of returns.get(r) || []) for (const fn of slots.get(rSlot)) if (put(l + rSlot.slice(r.length), fn)) changed = true;
    }
    if (!changed) break;
  }
  for (const {s, n, left, right} of bridges) for (const r of right) for (const fn of slots.get(r) || []) {
    if (left.some(l => l.startsWith('web:') && l !== r)) add(fn, s, n, 'exposed as', left.filter(l => l.startsWith('web:')).map(l => l.slice(4)).join(', '));
  }
  const allFunctions = new Map(sources.flatMap(s => s.fns.map(fn => [fn,s])));
  if (followParameters) for (const s of sources) for (const n of s.nodes) {
    if (!['CallExpression', 'NewExpression'].includes(n.type)) continue;
    const direct = s.nodeFn.get(n.callee);
    const callee = direct ? [direct] : [...new Set(targets(s,n.callee).flatMap(k=>[...(slots.get(k)||[])]))];
    if (callee.length !== 1) continue;
    const [fn] = callee, other = allFunctions.get(fn);
    for (const [i, param] of fn.node.params.entries()) {
      if (param.type !== 'Identifier' || !n.arguments[i]) continue;
      const binding = other.byId.get(param), arg = n.arguments[i];
      if (!binding || binding.references.some(r => r.isWrite())) continue;
      const k = localKey(other,binding);
      const passed = s.nodeFn.has(arg) ? all.get(s.path).get(s.nodeFn.get(arg)) : targets(s,arg);
      if (!argSources.has(k)) argSources.set(k,new Set());
      for (const a of passed) if (a !== k) argSources.get(k).add(a);
    }
  }
  // Follow visible argument flow up to four hops. It gives possible callers; a
  // browser callback entry or an unknown caller can still supply another value.
  function viaArgument(key, seen = new Set()) {
    if (seen.size >= 4 || seen.has(key)) return [];
    const root = /^local:[^:]+:\d+:\d+:[^.\[()]+/.exec(key)?.[0];
    const origins = argSources.get(root);
    if (!origins || origins.size > 16) return [];
    const s = new Set(seen).add(key);
    return [...origins].flatMap(value => {
      const next = value + key.slice(root.length);
      return [next, ...viaArgument(next,s)];
    });
  }
  for (const s of sources) for (const n of s.nodes) {
    const p = s.parents.get(n);
    const eff = p?.type === 'ChainExpression' ? s.parents.get(p) : p;
    const effective = p?.type === 'ChainExpression' ? p : n;
    if (n.type === 'ImportExpression') {
      uncertain.push({ path: s.path, where: loc(n), by: s.owners.get(n)?.name || 'file top level', type: 'dynamic module boundary', detail: key(n.source, true) ?? 'computed import' });
    }
    if (!['Identifier', 'MemberExpression'].includes(n.type) || (n.type === 'Identifier' && !s.refs.has(n))) continue;
    if (p?.type === 'MemberExpression' && p.object === n) continue;
    if (p?.type === 'AssignmentExpression' && p.left === n && p.operator === '=') continue;
    let type = 'reference', detail = '';
    const isCallee = (eff?.type === 'CallExpression' || eff?.type === 'NewExpression') && eff.callee === effective;
    if (isCallee) type = eff.type === 'NewExpression' ? 'construct' : 'call';
    else if (eff?.type === 'CallExpression' || eff?.type === 'NewExpression') { type = 'passed'; detail = hint(eff, effective); }
    else if (eff?.type === 'AssignmentExpression' && /^on\w+$/.test(short(eff.left) || '')) { type = 'callback assignment'; detail = short(eff.left); }
    else if (eff?.type === 'ReturnStatement') type = 'returned';
    else if (eff?.type === 'Property' && eff.value === n) { type = 'object property'; detail = property(eff) || '(computed property)'; }
    else if (eff?.type === 'VariableDeclarator' && eff.init === n) type = 'variable alias';
    const access = targets(s, n);
    const forwarded = n.type === 'MemberExpression' && isCallee && ['call','apply','bind'].includes(member(n));
    if (forwarded && access.every(slot=>!slots.has(slot))) {
      for (const k of targets(s,n.object)) for (const fn of slots.get(k) || []) {
        add(fn,s,n,member(n)==='bind'?'bound function':'call via '+member(n),'verify callable receiver');
      }
    }
    const found = new Set(access.flatMap(slot => [...(slots.get(slot) || [])]));
    const possible = new Set(access.flatMap(slot => viaArgument(slot)).flatMap(slot => [...(slots.get(slot) || [])]));
    if (isCallee) for (const fn of possible) if (!found.has(fn)) add(fn,s,n,'conditional argument flow','check actual callback or object receiver');
    if (n.type === 'Identifier') {
      const v = s.refs.get(n);
      for (const statement of v?.defs || []) if (statement.type === 'FunctionName' && s.nodeFn.has(statement.node)) found.add(s.nodeFn.get(statement.node));
    }
    if (found.size) {
      for (const fn of found) {
        const choice = found.size > 1 ? 'multiple definitions; ' : '';
        const hint = `${choice}${detail}`.trim();
        const quality = access.some(x => x.includes('()') || x.includes('.prototype')) ? ' (inferred receiver)' : '';
        const observedType = !isCallee && fn.kind === 'get' ? 'accessor read' : type;
        add(fn, s, n, observedType + quality, hint);
      }
    } else if (isCallee) {
      const prop = n.type === 'MemberExpression' ? member(n) : null;
      const receiverInterface = n.type === 'MemberExpression' && n.object.type === 'MemberExpression' && member(n.object);
      const providers = { api: ['dbx', 'od'], auth: ['dbxAuth', 'odAuth'] };
      const routeDispatch = s.path === 'js/registry.js' && prop === 'render' && n.object?.name === 'v';
      if (prop && receiverInterface && Object.hasOwn(providers, receiverInterface)) {
        for (const name of providers[receiverInterface]) for (const fn of slots.get(`web:Ultima.${name}.${prop}`) || []) {
          add(fn, s, n, 'conditional dispatch', `check session ${receiverInterface} receiver`);
        }
      } else if (routeDispatch) {
        for (const [slot, fns] of slots) if (/^web:Ultima\.views\.[^.]+\.render$/.test(slot)) {
          for (const fn of fns) add(fn, s, n, 'conditional dispatch', `selected route ${slot.slice(17, -7)}`);
        }
      }
      const param = n.type === 'Identifier' && s.refs.get(n)?.defs.some(d => d.type === 'Parameter');
      const symbolic = access.find(a => a.startsWith('web:'));
      if (symbolic?.includes('()') && prop) { // Often a browser object or Promise returned by a known app method.
        if (!candidates.has(prop)) candidates.set(prop, []);
        candidates.get(prop).push({ path: s.path, where: loc(n) });
      } else if (param || symbolic || (n.type === 'MemberExpression' && prop === null)) {
        uncertain.push({ path: s.path, where: loc(n), by: s.owners.get(n)?.name || 'file top level', type: param ? 'callback parameter' : symbolic ? 'unresolved namespace call' : 'computed member call', detail: symbolic?.slice(4) || short(n) || '(computed key)' });
      } else if (prop) {
        if (!candidates.has(prop)) candidates.set(prop, []);
        candidates.get(prop).push({ path: s.path, where: loc(n) });
      } else if (!builtinContexts.has(n.name) && !globalSlots.has(n.name) && s.refs.get(n)?.defs.length) {
        uncertain.push({ path: s.path, where: loc(n), by: s.owners.get(n)?.name || 'file top level', type: 'unresolved local call', detail: n.name });
      }
    }
  }
  return { all, slots, uncertain, candidates };
}

function selfTesting() {
  const code1 = `const U = window.Ultima; (function () { function outer() { function same() {} same(); } U.api = { main: outer }; U.maker = function () { return { paint: function () {} }; }; U.h = Object.freeze({ say() {} }); U.wire = function (cb) { cb(); }; U.register({id: 'one', render: outer}); outer(); })();`;
  const code2 = `const U = window.Ultima; const {main: run} = U.api; run(); U.api.main(); const o = U.maker(); o.paint(); U.h.say(); U.api[name](); const same = () => {}; setTimeout(same); document.body.onclick = same; U.views.one.render(); ((window) => { window.Ultima.api.main(); })({});`;
  const a = parse('one.js', code1, 'script'), b = parse('two.js', code2, 'script');
  const { uncertain } = index([a, b], true);
  const outer = a.fns.find(f => f.name === 'outer');
  assert.equal([...outer.uses.values()].filter(u => u.type === 'call' && u.path === 'two.js').length, 3);
  assert.equal([...a.fns.find(f => f.name === 'paint').uses.values()].filter(u => u.type === 'call (inferred receiver)').length, 1);
  assert.equal([...a.fns.find(f => f.name === 'say').uses.values()].filter(u => u.type === 'call').length, 1);
  assert.deepEqual([...b.fns.find(f => f.name === 'same').uses.values()].map(u => u.type), ['passed', 'callback assignment']);
  assert.equal([...a.fns.find(f => f.name === 'same').uses.values()].filter(u => u.type === 'call').length, 1);
  assert(uncertain.some(u => u.type === 'callback parameter' && u.detail === 'cb'));
  assert(uncertain.some(u => u.type === 'computed member call'));
  const c = parse('args.js', `function run(o) { return next(o); } function next(o) { return o.close(); } function close() {} run({close}); close.call(null); (function(cb){ cb(); })(close);`, 'script');
  index([c],true);
  const contact = [...c.fns.find(f=>f.name==='close').uses.values()];
  assert.equal(contact.filter(u=>u.type==='conditional argument flow').length,2);
  assert(contact.some(u=>u.type==='call via call'));
  console.log('Indexer fixtures passed (shadowing, alias, exported callback, route, factory, computed boundary)');
}
if (selfTest) selfTesting();

const local = file => `../../../${file}`;
const docName = file => file.replaceAll('/', '--') + '.md';
const tick = s => {
  const value = String(s ?? '').replace(/[\r\n]+/g, ' ');
  return value.includes('`') ? '`` ' + value + ' ``' : '`' + value + '`';
};
const plain = s => String(s ?? '').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
const gitline = place => '#L' + place.split(':')[0];
const source = (file, place) => `[${plain(file)}${place ? ':' + place : ''}](${local(file)}${place ? gitline(place) : ''})`;
const tsv = set => set.map(row => row.map(v => String(v ?? '').replace(/[\t\r\n]+/g, ' ') || '-').join('\t')).join('\n') + '\n';
const uses = f => [...f.uses.values()].sort((a, b) => cmp(a.path, b.path) || locOrder(a.where, b.where) || cmp(a.type, b.type));
function locOrder(a, b) {
  const [x, y] = a.split(':').map(Number), [i, j] = b.split(':').map(Number);
  return x - i || y - j;
}
const reviewLinks = row => row.groups.map(g => `[${g}](../change-guide.md#${g})`).join(', ');

function takeInventory() {
  const release = json('build/published-files.json'), manifest = json('files.json');
  const inventory = new Map(read('docs/app-registry/catalog.tsv').split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(l => {
    const [path, groups, role, notes, ...rest] = l.split('|');
    assert(path && role && notes && rest.length === 0, `Bad catalog row: ${path}`);
    return [path, { path, groups: groups.split(','), role, notes }];
  }));
  const expected = [...release.cache, ...release.pdf, ...Object.keys(release.serve)].sort(cmp);
  assert.equal(new Set(expected).size, expected.length);
  assert.deepEqual([...inventory.keys()].sort(cmp), expected, 'Add or remove the matching human catalog row');
  const guide = read('docs/app-registry/change-guide.md');
  for (const row of inventory.values()) for (const group of row.groups) assert(guide.includes(`id="${group}"`), `Unknown review group ${group}`);
  // Current HTML has src-only scripts. Fail if executable inline JS is introduced so
  // its program can be indexed with positions mapped back to the HTML.
  for (const p of expected.filter(x => x.endsWith('.html'))) for (const m of read(p).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    assert(!m[2].trim(), `Index or explicitly classify new inline script in ${p}`);
  }
  for (const path of expected) {
    const row = inventory.get(path);
    row.sourcePath = release.serve[path] || path;
    const buf = readFileSync(join(root, row.sourcePath));
    row.bytes = buf.length;
    row.digest = hash(buf);
    row.tier = release.cache.includes(path) ? 'precache' : release.pdf.includes(path) ? 'PDF pack' : 'serve-only';
    row.kind = path === 'sw.js' || path.startsWith('js/') && path.endsWith('.js') && !path.startsWith('js/vendor/') ? 'app-js'
      : release.pdf.includes(path) ? 'vendor-js'
        : path.endsWith('.py') ? 'python' : 'non-code';
    const known = manifest.sha256[path === 'index.html' ? './' : path];
    if (known) assert.equal(row.digest, known, `Stale manifest for ${path}`);
    if (row.tier === 'PDF pack') assert.equal(row.digest, json('js/pdf-pack.json')[path], `Stale PDF digest for ${path}`);
  }
  return { inventory, manifest, release, expected };
}

function python(row) {
  const proc = spawnSync('python3', [join(here, 'python-inventory.py'), join(root, row.sourcePath)], { encoding: 'utf8' });
  assert(proc.status === 0, proc.stderr || String(proc.error));
  return JSON.parse(proc.stdout);
}

function appDuplicates(sources) {
  const peers = new Map(), variants = [];
  for (const s of sources) for (const fn of s.fns) {
    const n = fn.node;
    const start = n.params[0]?.range[0] || n.body.range[0];
    const body = s.ast.tokens.filter(t => t.range[0] >= start && t.range[1] <= n.body.range[1]);
    // A body and its parameter patterns determine the signature. Inferred names,
    // whitespace and comments are deliberately excluded; JS token values are not.
    const values = body.map(t => [t.type, t.value]);
    const type = `${n.async ? 'async:' : ''}${n.generator ? 'generator:' : ''}${n.type === 'ArrowFunctionExpression' ? 'arrow:' : ''}${fn.kind === 'get' || fn.kind === 'set' ? fn.kind + ':' : ''}`;
    const id = hash(JSON.stringify([type, values]));
    if (!peers.has(id)) peers.set(id, []);
    peers.get(id).push(fn);
    // Second lens: ask for long shared runs of tokens, not equal behavior. Retain
    // method names after dots and literal values; abstract other identifiers.
    if (values.length >= 45 && values.length <= 700) {
      const flat = values.map(([k,v],i) => k === 'Identifier' && values[i-1]?.[1] !== '.' ? '$' : v);
      const shingle = new Set();
      for (let i = 0; i <= flat.length-7; i++) shingle.add(flat.slice(i,i+7).join('\u0000'));
      variants.push({fn,id,type,shingle});
    }
  }
  const buckets = new Map(), candidateCounts = new Map();
  for (const [i,x] of variants.entries()) for (const k of x.shingle) {
    if (!buckets.has(k)) buckets.set(k,[]);
    buckets.get(k).push(i);
  }
  for (const list of buckets.values()) {
    if (list.length > 30) continue; // boring repeated syntax, not strong evidence
    for (const [k,i] of list.entries()) for (const j of list.slice(k+1)) {
      const a=variants[i], b=variants[j];
      if (a.fn.path === b.fn.path || a.id === b.id || a.type !== b.type) continue;
      const pair=i+':'+j;
      candidateCounts.set(pair,(candidateCounts.get(pair)||0)+1);
    }
  }
  const candidates = [];
  for (const [pair,score] of candidateCounts) {
    const [i,j]=pair.split(':').map(Number);
    const a=variants[i], b=variants[j];
    const similarity=2*score/(a.shingle.size+b.shingle.size);
    if (similarity >= 0.8) candidates.push([a.fn,b.fn]);
  }
  candidates.sort((a,b)=>cmp(a[0].path,b[0].path)||locOrder(a[0].place,b[0].place)||cmp(a[1].path,b[1].path)||locOrder(a[1].place,b[1].place));
  return {exact:[...peers.values()].filter(list=>list.length>1),candidates};
}

function vendorInventory(inventory, release) {
  const workerPaths = release.pdf.filter(p => /pdf\.worker\.part\d+\.txt$/.test(p));
  assert.deepEqual(workerPaths.map(p => +p.match(/part(\d+)/)[1]), [1,2,3], 'Update logical worker-to-part mapping for new layout');
  const parts = workerPaths.map(p => read(inventory.get(p).sourcePath));
  const units = [
    {name:'pdf-client', paths:['js/vendor/pdf.min.js']},
    {name:'pdf-worker', paths: workerPaths, parts},
    {name:'jbig2-fallback', paths:['js/vendor/wasm/jbig2_nowasm_fallback.js']},
    {name:'openjpeg-fallback', paths:['js/vendor/wasm/openjpeg_nowasm_fallback.js']},
  ];
  assert.deepEqual(units.flatMap(x => x.paths).sort(cmp), release.pdf.slice().sort(cmp));
  const linesOf = contents => [0, ...[...contents.matchAll(/\r\n|[\n\r\u2028\u2029]/g)].map(m => m.index + m[0].length)];
  const physical = (parts, paths, lineStartsByPart, absolute) => {
    let start = 0;
    for (const [i, text] of parts.entries()) {
      if (absolute < start + text.length || i === parts.length - 1) {
        const offset = absolute - start;
        const starts = lineStartsByPart[i];
        let lo = 0, hi = starts.length;
        while (hi > lo + 1) { const mid = (lo + hi) >> 1; if (starts[mid] > offset) hi = mid; else lo = mid; }
        return paths[i] + ':' + (lo + 1) + ':' + (offset - starts[lo] + 1);
      }
      start += text.length;
    }
    throw new Error('Worker coordinate outside joins');
  };
  return units.map(unit => {
    const path = unit.paths[0], parts = unit.parts ?? [read(inventory.get(path).sourcePath)];
    const s = parse(path, parts.join(''), 'module');
    // Vendor scopes must not share slot names with the browser app or each other.
    index([s]);
    const rows = [['entry', 'kind', 'enclosing callable', 'start on served file', 'end-exclusive on served file', 'static use sites in logical unit (locus and kind)']];
    const byPart = new Map(unit.paths.map(p => [p, 0]));
    const lineStarts = linesOf(s.code), perPart = parts.map(linesOf);
    const physicalStart = (locText) => {
      // Index positions from the parser are UTF-16 columns by design.
      const [line, col] = locText.split(':').map(Number);
      return physical(parts, unit.paths, perPart, lineStarts[line - 1] + col - 1);
    };
    for (const f of s.fns) {
      const start = physicalStart(f.place), end = physical(parts, unit.paths, perPart, f.node.range[1]);
      const part = start.slice(0, start.lastIndexOf(':', start.lastIndexOf(':') - 1));
      byPart.set(part, byPart.get(part) + 1);
      rows.push([f.name, f.kind, f.parent?.name ?? '', start, end, uses(f).map(u => `${physicalStart(u.where)} ${u.type}`).join('; ')]);
    }
    return { ...unit, rows, byPart, count:s.fns.length, useCount:s.fns.reduce((n, f) => n + f.uses.size, 0) };
  });
}

function run() {
  const { inventory, manifest, release, expected } = takeInventory();
  const files = new Map();
  const app = expected.map(p => inventory.get(p)).filter(r => r.kind === 'app-js')
    .map(row => parse(row.path, read(row.sourcePath), row.path === 'js/pdf-offline.js' ? 'module' : 'script'));
  const known = index(app,true), dup = appDuplicates(app), vendor = vendorInventory(inventory, release);
  const pythonRows = new Map(expected.map(p => inventory.get(p)).filter(r => r.kind === 'python').map(row => [row.path, python(row)]));
  const byPath = new Map(app.map(s => [s.path,s]));
  const vendorByPath = new Map(vendor.flatMap(u => u.paths.map(p => [p,u])));
  const totals = {};
  const setOut = (path, text) => files.set(path, text.trimEnd() + '\n');
  const duplicates = new Map();
  for (const [i, group] of dup.exact.entries()) for (const f of group) duplicates.set(f, i + 1);
  const duplicatesDoc = ['# Repeated function implementations', '', 'Exact groups match parameter/body tokens and callable category after dropping comments, whitespace and the function name. Same body is not proof of the same contract: closures may bind different values or act on different data. Constructors and accessors stay identifiable. For this rule, shortened/generated vendor internals are indexed separately and are not part of the local deduplication audit.', '', 'For rationale and edits to check, see [reviewed overlaps](../change-guide.md#where-duplication-is-intentional-historical-or-still-unproven). For unreviewed groups the reason is unknown. Do not consolidate them on this output alone.', '', '| Group | Definitions |', '| --- | --- |'];
  for (const [i, group] of dup.exact.entries()) duplicatesDoc.push(`| <a id="exact-${i+1}"></a>${i+1} | ${group.map(f => `${tick(f.name)} ${source(f.path, f.place)}`).join('<br>')} |`);
  duplicatesDoc.push('', '## Similar outline of implementation', '', 'Cross-file pairs with at least 80% overlap by uncommon seven-token runs (45 to 700 tokens, property names/literals kept, other identifiers abstracted). Exact groups are separate. These are incomplete candidates; names, types, captured values and side effects were not equated.', '', '| Group | Candidate definitions |', '| --- | --- |');
  for (const [i, group] of dup.candidates.entries()) duplicatesDoc.push(`| ${i+1} | ${group.map(f => `${tick(f.name)} ${source(f.path, f.place)}`).join('<br>')} |`);
  setOut('DUPLICATES.md', duplicatesDoc.join('\n'));
  setOut('DYNAMIC.tsv', tsv([['file', 'line:column', 'enclosing callable', 'boundary', 'hint'], ...known.uncertain.map(u => [u.path,u.where,u.by,u.type,u.detail])]));
  setOut('MEMBER-CANDIDATES.tsv', tsv([['member text only: unbound receiver', 'file', 'line:column'], ...[...known.candidates.keys()].sort(cmp).flatMap(k => known.candidates.get(k).map(u => [k,u.path,u.where]))]));
  for (const unit of vendor) setOut(unit.name + '.tsv', tsv(unit.rows));
  const fullIndex = ['# Published file and function index', '', `Release manifest **${manifest.v}** · **${expected.length} served paths** · **${[...inventory.values()].reduce((n,r)=>n+r.bytes,0).toLocaleString('en-US')} bytes**.`, '', 'The approved set is the union of the production precache, optional PDF pack and explicitly served extras. `./` in the release manifest is the `index.html` file, not another file. View entry points, cross-file impact and definitions by opening each registry row.', '', '| Published file | Role | Functions starting here | Delivery |', '| --- | --- | ---: | --- |'];
  for (const path of expected) {
    const row = inventory.get(path), s = byPath.get(path), v = vendorByPath.get(path), py = pythonRows.get(path);
    const count = s?.fns.length ?? v?.byPart.get(path) ?? py?.length ?? 0;
    const notices = row.kind === 'vendor-js' ? ['Upstream, not first-party source. Open the [function coordinates and lexical uses](' + v.name + '.tsv). The TSV indexes the entire logical module; a worker callable can cross physical fragments. Counts follow the definition start. See [upstream details](../dispatch.md#dynamic-call-paths-to-check-by-hand).']
      : row.kind === 'python' ? ['Published historical helper; not browser-executed. These are static source references, not a production tool invocation.']
        : row.kind === 'non-code' ? ['No JavaScript or Python callable declarations in this asset. Its consumers, data contract and related checks are above.'] : [];
    fullIndex.push(`| [${path}](${docName(path)}) | ${plain(row.role)} | ${count} | ${row.tier} |`);
    totals[path] = { kind: row.kind, source: row.sourcePath, sha256: row.digest, bytes: row.bytes, definitions: count };
    const page = [`# ${path}`, '', row.role, '', row.notes, '', `Source: ${source(row.sourcePath)} · ${row.tier} · ${row.bytes.toLocaleString('en-US')} bytes · ${count} definitions`, '', `Review with: ${reviewLinks(row)}. [Dynamic dispatch](../dispatch.md) · [Duplication](DUPLICATES.md) · [All files](INDEX.md)`, '', ...notices];
    if (s) {
      page.push('', '| Function / method | Definition | Enclosing function | Named app slots | Uses observed in code |', '| --- | --- | --- | --- | --- |');
      for (const f of s.fns) {
        const ending = loc(f.node,true);
        const d = `[${f.place}–${ending}](${local(row.sourcePath)}${gitline(f.place)})`;
        const callers = uses(f).map(u => `${source(u.path,u.where)} ${plain(u.type)}${u.detail ? ': ' + plain(u.detail) : ''} (${plain(u.by)})`).join('<br>');
        const peers = duplicates.has(f) ? ` [Exact ${duplicates.get(f)}](DUPLICATES.md#exact-${duplicates.get(f)})` : '';
        const exportSlots = [...f.exportSlots].sort(cmp).map(tick).join('<br>');
        page.push(`| ${plain(tick(f.name))}${peers} | ${d} | ${plain(f.parent?.name || 'file top level')} | ${plain(exportSlots || '-')} | ${callers || 'No indexed use; check dispatch before treating as unused.'} |`);
      }
    } else if (py) {
      page.push('', '| Definition | Location | Uses |', '| --- | --- | --- |');
      for (const f of py) page.push(`| ${tick(f.name)} | ${source(row.sourcePath, f.place)} | ${f.uses.map(u => source(row.sourcePath,u.where) + ' ' + u.type).join('<br>') || 'No indexed uses'} |`);
    }
    setOut(docName(path), page.join('\n'));
  }
  const appFnCount = app.reduce((n, s) => n + s.fns.length,0);
  const appUseCount = app.reduce((n,s)=>n+s.fns.reduce((m,f)=>m+f.uses.size,0),0);
  const noUseCount = app.reduce((n,s)=>n+s.fns.filter(f=>!f.uses.size).length,0);
  const vendorFnCount = vendor.reduce((n,u)=>n+u.count,0);
  const pyFnCount = [...pythonRows.values()].reduce((n,g)=>n+g.length,0);
  assert.equal(Object.values(totals).reduce((n,r)=>n+r.definitions,0), appFnCount+vendorFnCount+pyFnCount);
  const metadata = { manifest: manifest.v, servedPaths: expected.length, appJavascriptUnits: app.length, vendorJavascriptUnits: vendor.length, appDefinitions: appFnCount,
    vendorDefinitions: vendorFnCount, pythonDefinitions: pyFnCount, appUses: appUseCount, appDefinitionsWithoutIndexedUse: noUseCount,
    exactDuplicateGroups: dup.exact.length, shapeCandidates: dup.candidates.length, dynamicWorklistSites: known.uncertain.length, files: totals };
  fullIndex.splice(4,0,'First-party JavaScript: **'+appFnCount+'** definitions; vendored JavaScript: **'+vendorFnCount+'** definitions across four logical units; historical Python: **'+pyFnCount+'** definitions. First-party uses: **'+appUseCount+'** indexed sites (a conditional site can appear on more than one definition).', '');
  fullIndex.push('', '[Read this registry](../README.md) · [Together-change guide](../change-guide.md) · [Resolved and unresolved dynamic wiring](../dispatch.md) · [Duplicate groups](DUPLICATES.md) · [Coverage and hashes](COVERAGE.json)');
  setOut('INDEX.md',fullIndex.join('\n'));
  setOut('COVERAGE.json',JSON.stringify(metadata,null,2));
  mkdirSync(out, { recursive:true });
  const extras = readdirSync(out).filter(p => !files.has(p));
  if (check) {
    const differs = [...files].filter(([p,text]) => !existsSync(join(out,p)) || readFileSync(join(out,p),'utf8') !== text).map(([p])=>p);
    assert(!differs.length && !extras.length, 'Registry needs regeneration: ' + [...differs,...extras].join(', '));
  } else {
    for (const extra of extras) rmSync(join(out,extra));
    for (const [p,text] of files) writeFileSync(join(out,p),text);
  }
  console.log(JSON.stringify({ ...metadata, files:undefined }, null, 2));
}
run();
