import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { apply } from '../index.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const html = read('haloflux/lab.html');
const bundle = read('client.js');
const version = JSON.parse(read('package.json')).version;

async function withRoutes(run) {
  const routes = new Map();
  apply({ effect: (fn) => fn(), webServer: { register: (route) => routes.set(route.path, route.handler) } });
  const server = createServer((req, res) => routes.get(req.url)(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('generated client matches the template and the embedded scripts parse', () => {
  assert.equal(bundle, read('client.template.js').replace('__LAB_HTML__', () => JSON.stringify(html)));
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Script(script);
});

test('same-origin lab route and soundtrack byte ranges', async () => {
  await withRoutes(async (base) => {
    const lab = await fetch(`${base}/haloflux-orbit/lab.html`);
    assert.equal(lab.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(await lab.text(), html);
    const url = `${base}/haloflux-orbit/audio.mp3`;
    const head = await fetch(url, { method: 'HEAD' });
    const size = Number(head.headers.get('content-length'));
    assert.ok(size > 100);
    assert.equal((await head.arrayBuffer()).byteLength, 0);
    const suffix = await fetch(url, { headers: { range: 'bytes=-10' } });
    assert.equal(suffix.status, 206);
    assert.equal(suffix.headers.get('content-range'), `bytes ${size - 10}-${size - 1}/${size}`);
    assert.equal((await suffix.arrayBuffer()).byteLength, 10);
    const unsatisfiable = await fetch(url, { headers: { range: `bytes=${size}-` } });
    assert.equal(unsatisfiable.status, 416);
  });
});

test('updates query the fixed public repo and ignore untrusted asset URLs', async (t) => {
  const network = fetch;
  const release = 'https://github.com/MOUboy/dsh-haloflux-orbit/releases';
  let status = 200;
  let body = { tag_name: 'v0.10.0', assets: [{ name: 'dsh-haloflux-orbit-0.10.0.tgz', browser_download_url: 'https://example.com/asset.tgz' }] };
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.startsWith('http://127.0.0.1:')) return network(url, options);
    assert.equal(url, 'https://api.github.com/repos/MOUboy/dsh-haloflux-orbit/releases/latest');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.authorization, undefined);
    requests++;
    return new Response(status === 200 ? JSON.stringify(body) : null, { status });
  });
  await withRoutes(async (base) => {
    const url = `${base}/haloflux-orbit/update.json`;
    const expected = { current: version, latest: '0.10.0', status: 'available', release: `${release}/tag/v0.10.0` };
    const replies = await Promise.all([fetch(url), fetch(url)]);
    for (const reply of replies) assert.deepEqual(await reply.json(), expected);
    assert.equal(requests, 1);
  });
  status = 404;
  await withRoutes(async (base) => {
    const reply = await fetch(`${base}/haloflux-orbit/update.json`);
    assert.deepEqual(await reply.json(), { current: version, status: 'unpublished' });
  });
  status = 200;
  body = { tag_name: `v${version}` };
  await withRoutes(async (base) => {
    const reply = await fetch(`${base}/haloflux-orbit/update.json`);
    assert.deepEqual(await reply.json(), { current: version, latest: version, status: 'current' });
  });
});

test('the driver reads the injected session status, consumes new appends and ignores stale session clicks', () => {
  let driver;
  let listener;
  let revision = 1;
  let pending = true;
  let exists = true;
  let disposed = 0;
  const opened = [];
  const frame = { contentWindow: { setParam() {}, __HF_FIRE__() {} } };
  const event = { event: { type: 'tool/call', data: { name: 'test' } } };
  const source = {
    kind: 'append',
    getSnapshot() { return { revision, change: { kind: this.kind, entries: [event] } }; },
    subscribe(fn) { listener = fn; return () => disposed++; },
  };
  const services = {
    sessions: {
      list: { getSnapshot: () => ({ ids: exists ? ['test'] : [], byId: { test: { running: true } } }) },
      binding: () => ({ eventSource: source }),
    },
    'uiSession:sessionStatus': { getSnapshot: () => new Map([['test', { running: true, pendingInteraction: pending }]]) },
    uiWorkspace: { openSession: (id) => opened.push(id) },
  };
  let plugin;
  runInNewContext(bundle.replace('function HalofluxIcon', 'expose(createDriver);\nfunction HalofluxIcon'), {
    expose: (factory) => { driver = factory; },
    window: { __ModuleLoader__: { load: ({ factory }) => { plugin = factory(() => ({})); } } },
  });
  let panel;
  plugin.apply({
    get(name) { return plugin.inject.includes(name) ? services[name] : undefined; },
    slots: {
      inject: (_name, register) => register(),
      register(options) { if (options.name === 'main') panel = options; },
    },
    effect: () => {},
  });
  driver = driver(frame, panel.inject().faces);
  driver.pump();
  const data = frame.contentWindow.__HF_DATA__;
  assert.equal(data.waiting, 1);
  assert.equal(data.running, 0);
  listener();
  ++revision; source.kind = 'prepend'; listener();
  ++revision; source.kind = 'replace'; listener();
  driver.pump();
  assert.equal(data.tools, 0);
  ++revision; source.kind = 'append'; listener(); listener();
  pending = false;
  driver.pump();
  assert.equal(data.tools, 1);
  assert.equal(data.running, 1);
  frame.contentWindow.__HF_OPEN__('test');
  exists = false;
  driver.pump();
  frame.contentWindow.__HF_OPEN__('test');
  assert.deepEqual(opened, ['test']);
  assert.equal(disposed, 1);
  assert.equal(data.quiet, true);
});
