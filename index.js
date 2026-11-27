import { createReadStream, readFileSync, statSync } from 'node:fs';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';

export const name = 'dsh-haloflux-orbit';
export const inject = ['webServer'];

const lab = readFileSync(new URL('./haloflux/lab.html', import.meta.url));
const audioPath = fileURLToPath(new URL('./haloflux/audio.mp3', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const repo = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\.git$/.exec(manifest.repository?.url)?.[1];
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const CACHE_MS = 5 * 60_000;

function serveAudio(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' });
    return res.end();
  }

  let size;
  try {
    size = statSync(audioPath).size;
  } catch {
    res.statusCode = 404;
    return res.end();
  }

  let start = 0;
  let end = size - 1;
  const range = req.headers.range;
  const match = req.method === 'GET' && typeof range === 'string' && /^bytes=(\d*)-(\d*)$/.exec(range);
  const partial = Boolean(match && (match[1] || match[2]));
  const headers = {
    'content-type': 'audio/mpeg',
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=86400',
  };
  if (partial) {
    start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
    if (start > end) {
      res.writeHead(416, { 'content-range': `bytes */${size}` });
      return res.end();
    }
    headers['content-range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['content-length'] = Math.max(0, end - start + 1);
  res.writeHead(partial ? 206 : 200, headers);
  if (req.method === 'HEAD' || size === 0) return res.end();
  pipeline(createReadStream(audioPath, { start, end }), res, () => {});
}

function compareVersions(a, b) {
  const left = versionPattern.exec(a)?.slice(1).map(BigInt);
  const right = versionPattern.exec(b)?.slice(1).map(BigInt);
  if (!left || !right) return null;
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  }
  return 0;
}

function createUpdateChecker() {
  let cached;
  let inFlight;
  const current = manifest.version;

  async function load() {
    if (!repo) return { current, status: 'unconfigured' };
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': `${name}/${current}` },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404) return { current, status: 'unpublished' };
    if (!response.ok) throw new Error(`GitHub HTTP ${response.status}`);
    const data = await response.json();
    const latest = typeof data.tag_name === 'string' ? data.tag_name.replace(/^v/, '') : '';
    const order = compareVersions(latest, current);
    if (order === null || data.draft || data.prerelease) throw new Error('Invalid release');
    if (order <= 0) return { current, latest, status: 'current' };

    const tag = encodeURIComponent(data.tag_name);
    const base = `https://github.com/${repo}/releases`;
    const asset = `${name}-${latest}.tgz`;
    const download = `${base}/download/${tag}/${asset}`;
    return {
      current,
      latest,
      status: 'available',
      release: `${base}/tag/${tag}`,
      ...(data.assets?.some((item) => item.name === asset && item.browser_download_url === download) ? { download } : {}),
    };
  }

  return async function serveUpdate(req, res) {
    if (req.method !== 'GET') {
      res.writeHead(405, { allow: 'GET' });
      return res.end();
    }
    if (!cached || Date.now() >= cached.expires) {
      inFlight ??= load()
        .then((data) => { cached = { data, expires: Date.now() + CACHE_MS }; })
        .catch(() => { cached = { data: { current, status: 'unavailable' }, expires: Date.now() + 30_000 }; })
        .finally(() => { inFlight = undefined; });
      await inFlight;
    }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(cached.data));
  };
}

function serveLab(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' });
    return res.end();
  }
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': lab.length,
    'cache-control': 'no-store',
    'x-frame-options': 'SAMEORIGIN',
  });
  res.end(req.method === 'GET' ? lab : undefined);
}

export function apply(ctx) {
  const routes = [
    { path: '/haloflux-orbit/lab.html', handler: serveLab },
    { path: '/haloflux-orbit/audio.mp3', handler: serveAudio },
    { path: '/haloflux-orbit/update.json', handler: createUpdateChecker() },
  ];
  for (const route of routes) {
    ctx.effect(() => ctx.webServer.register({ kind: 'exact', ...route }), `haloflux-orbit: ${route.path}`);
  }
}
