/**
 * dsh-haloflux-orbit — client template.
 *
 * The LAB_HTML constant is replaced by build.mjs with the JSON-encoded
 * HALOFLUX page. The panel mounts that page in an iframe (blob URL, same
 * origin) and drives it from live Session state:
 *
 *   1. KPIs / agent grid / beat speed  ← `__HF_DATA__` (polled, 500 ms)
 *   2. beam bursts, comets, flare      ← `__HF_FIRE__` (per real event)
 *   3. beam/glow/burst parameters      ← standby ↔ active ramp (ACyCar1o's map)
 *
 * Event source (verified against Ke-wood's live.js contract):
 *   sessions.binding(id) -> { eventSource }
 *   eventSource.getSnapshot() -> { entries, revision, change }
 *   entries[i] = { type:'event', event } | { type:'transient', event:{…chunk} }
 *   event.type = tool/call | tool/result | turn/start | turn/end | assistant/live-chunk …
 */
window.__ModuleLoader__.load({
	id: 'dsh-haloflux-orbit',
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

		const React = require('react');

		const PANEL_ID = 'haloflux-orbit';
		const PANEL_ORDER = 46;
		const PUSH_MS = 500;
		const MAX_WATCHED = 8;
		const ACTIVITY_MS = 2500;
		const LAB_HTML = __LAB_HTML__;

		/* ACyCar1o's standby → active parameter map: idle means the beams are
		   genuinely gone, so the first tool call reads as a burst out of nothing. */
		const STANDBY = {
			beamBright: 0,
			beamGlow: 0,
			beamLen: 0.2,
			beamBounce: 0,
			dashBright: 0,
			hazeBright: 0,
			burstRate: 0,
			burstSize: 0,
			burstBright: 0,
			flareRate: 0,
		};

		function activeMap(t, errs) {
			const e = Math.min(0.4, errs * 0.08);
			return {
				beamBright: 0.85 * t,
				beamGlow: 1.6 * t,
				beamLen: 0.2 + 0.7 * t,
				beamBounce: 0.8 * t,
				dashBright: 0.9 * t,
				hazeBright: 0.8 * t,
				burstRate: 1.0 * t,
				burstSize: 1.1 * t,
				burstBright: 0.9 * t,
				flareRate: 1.0 * t + e,
			};
		}

		function readStore(store) {
			if (!store) return undefined;
			try {
				if (typeof store.get === 'function') {
					const value = store.get();
					if (value !== undefined) return value;
				}
			} catch {}
			try {
				if (typeof store.getSnapshot === 'function') return store.getSnapshot();
			} catch {}
			return undefined;
		}

		const RANK = { running: 0, waiting: 1, unread: 2, idle: 3 };

		function project(listState, statusMap, now) {
			const ids = (listState && listState.ids) || [];
			const byId = (listState && listState.byId) || {};
			const rows = [];
			for (let i = 0; i < ids.length; i++) {
				const id = ids[i];
				const meta = byId[id];
				if (!meta || meta.blank) continue;
				let st;
				try {
					st = statusMap && typeof statusMap.get === 'function' ? statusMap.get(id) : undefined;
				} catch {
					st = undefined;
				}
				const running = st && st.running !== undefined ? st.running : !!meta.running;
				const waiting = !!(st && st.pendingInteraction);
				const unread = !!(st && st.completionUnread);
				let state = 'idle';
				if (waiting) state = 'waiting';
				else if (running) state = 'running';
				else if (unread) state = 'unread';
				rows.push({
					id,
					state,
					ws: typeof meta.cwd === 'string' ? meta.cwd : '',
					title: meta.displayTitle || meta.title || id,
					updatedAt: meta.updatedAt || 0,
					age: Math.max(0, now - (meta.updatedAt || now)),
				});
			}
			rows.sort((a, b) => RANK[a.state] - RANK[b.state] || b.updatedAt - a.updatedAt);
			return rows;
		}

		/* ------------------------------------------------------------------ *
		 * The live driver
		 * ------------------------------------------------------------------ */

		function createDriver(frame, faces) {
			let tick = 0;
			let lastEventAt = 0;
			let errors = 0;
			let tokens = 0;
			let toolCalls = 0;
			const per = new Map();
			const feedLog = [];
			const codeLog = [];
			let feedSeq = 0;
			let rowsById = new Map();
			const titleOf = (id) => {
				const r = rowsById.get(id);
				return r ? String(r.title || 'session').slice(0, 14) : 'session';
			};
			const seriesBuf = [[], [], []];
			const matrix = Array.from({ length: 11 }, () => new Array(28).fill(0));
			const argSummary = (data) => {
				let a = data && data.arguments;
				if (typeof a === 'string') {
					try { a = JSON.parse(a); } catch { return a.replace(/\s+/g, ' ').slice(0, 26); }
				}
				if (a && typeof a === 'object') {
					const keys = ['command', 'cmd', 'path', 'file_path', 'pattern', 'query', 'url', 'description', 'prompt'];
					for (let i = 0; i < keys.length; i++) {
						const v = a[keys[i]];
						if (typeof v === 'string' && v) return v.replace(/\s+/g, ' ').slice(0, 26);
					}
					const ks = Object.keys(a);
					if (ks.length) return (ks[0] + ': ' + String(a[ks[0]])).replace(/\s+/g, ' ').slice(0, 26);
				}
				return '';
			};
			const pushFeed = (kind, name, desc) => {
				feedLog.push({ q: ++feedSeq, k: kind, n: name, d: desc });
				if (feedLog.length > 60) feedLog.shift();
			};
			const statOf = (id) => { let v = per.get(id); if (!v) { v = { tools: 0, chars: 0, errs: 0, seen: [] }; per.set(id, v); } return v; };
			let nextTokenBeat = 40;
			let lastBurstAt = 0;
			const BURST_FLOOR_MS = 420;
			let applied = {};
			const watched = new Map();

			const win = () => {
				try {
					return frame.contentWindow;
				} catch {
					return null;
				}
			};

			/** Fire one real animation event inside the page. */
			const fire = (kind, n) => {
				const w = win();
				if (!w || w.__HF_DATA__?.quiet || typeof w.__HF_FIRE__ !== 'function') return;
				try {
					w.__HF_FIRE__(kind, n);
				} catch {}
			};

			/** Ramp the page's beam parameters between standby and active. */
			const setParams = (map) => {
				const w = win();
				if (!w || typeof w.setParam !== 'function') return;
				const keys = Object.keys(map);
				for (let i = 0; i < keys.length; i++) {
					const k = keys[i];
					const v = map[k];
					if (applied[k] !== undefined && Math.abs(applied[k] - v) < 0.004) continue;
					try {
						w.setParam(k, v, true);
						applied[k] = v;
					} catch {}
				}
			};

			/** Walk one change record for events worth animating. */
			const consume = (id, entry) => {
				const ev = entry && entry.event;
				if (!ev || typeof ev !== 'object') return;
				const type = ev.type;
				if (type === 'tool/call') {
					lastEventAt = Date.now();
					toolCalls++;
					{
						const st = statOf(id);
						st.tools++;
						const nm = (ev.data && ev.data.name) || 'tool';
						const arg = argSummary(ev.data);
						pushFeed('tool', String(nm).slice(0, 12), arg || 'called');
						codeLog.push({ fn: String(nm).slice(0, 18), a: '(' + arg + ')' });
						if (codeLog.length > 10) codeLog.shift();
						st.seen.push(String(nm).slice(0, 12));
						if (st.seen.length > 6) st.seen.shift();
					}
					// one gentle pulse per call, never a burst, never two in a row
					const now = Date.now();
					if (now - lastBurstAt > BURST_FLOOR_MS) {
						lastBurstAt = now;
						fire('tool', 1);
					}
					return;
				}
				if (type === 'tool/result') {
					lastEventAt = Date.now();
					const data = ev.data || {};
					if (data.error || (data.message && data.message.isError)) {
						errors++; statOf(id).errs++; pushFeed('err', 'error', (ev.data && ev.data.name) || 'failed');
						fire('error');
					} else {
						fire('beat');
					}
					return;
				}
				if (type === 'turn/start') {
					pushFeed('turn', 'turn', titleOf(id));
					lastEventAt = Date.now();
					fire('burst', 3);
					return;
				}
				if (type === 'turn/end' || type === 'step/end') {
					fire('beat');
					return;
				}
				if (type === 'assistant/live-chunk') {
					const chunk = ev.data && ev.data.chunk;
					if (!chunk || typeof chunk !== 'object') return;
					lastEventAt = Date.now();
					if (chunk.type === 'tool-call-delta') { /* durable tool/call already fired */ }
					else if (chunk.type === 'text-delta') {
						const n = typeof chunk.text === 'string' ? chunk.text.length : 1;
						tokens += n; statOf(id).chars += n;
						if (tokens >= nextTokenBeat) {
							nextTokenBeat = tokens + 40;
							fire('token');
						}
					} else if (chunk.type === 'reasoning-delta') {
						lastEventAt = Date.now();
					}
				}
			};

			const watch = (id) => {
				if (watched.has(id)) return;
				let binding;
				try {
					binding = faces.binding(id);
				} catch {
					binding = undefined;
				}
				const es = binding && binding.eventSource;
				if (!es) return;
				let lastRev;
				let lastChange;
				const onChange = () => {
					let snap;
					try {
						snap = es.getSnapshot ? es.getSnapshot() : undefined;
					} catch {
						return;
					}
					if (!snap) return;
					const change = snap.change;
					if (snap.revision === undefined ? change === lastChange : snap.revision === lastRev) return;
					lastRev = snap.revision;
					lastChange = change;
					const entries = change?.kind === 'append' && change.entries;
					if (!entries || !entries.length) return;
					for (let i = 0; i < entries.length; i++) consume(id, entries[i]);
				};
				if (typeof es.subscribe !== 'function') return;
				try {
					const snapshot = es.getSnapshot?.();
					lastRev = snapshot?.revision;
					lastChange = snapshot?.change;
					const dispose = es.subscribe(onChange);
					watched.set(id, { dispose, es, onChange });
				} catch {}
			};

			const unwatch = (keep) => {
				for (const id of [...watched.keys()]) {
					const keepIt = keep.has(id);
					if (keepIt) continue;
					const rec = watched.get(id);
					try {
						if (typeof rec.dispose === 'function') rec.dispose();
						else rec.es.unsubscribe?.(rec.onChange);
					} catch {}
					watched.delete(id);
				}
			};

			/** One poll: refresh KPIs, retarget the event watchers, ramp parameters. */
			const pump = () => {
				const w = win();
				try { if (!w || typeof w.setParam !== 'function') return; } catch { return; }
				let d = w.__HF_DATA__;
				if (!d) {
					applied = {};
					d = w.__HF_DATA__ = {};
					w.__HF_CHECK_UPDATE__ = checkUpdate;
				}
				// let the page's own buttons jump to a real session
				if (typeof w.__HF_OPEN__ !== 'function') {
					w.__HF_OPEN__ = (id) => {
						try {
							const uw = faces.uiWorkspace;
							if (rowsById.has(id) && typeof uw?.openSession === 'function') {
								Promise.resolve(uw.openSession(id)).catch(() => {});
							}
						} catch {}
					};
				}
				const list = readStore(faces.sessions && faces.sessions.list);
				const status = readStore(faces.sessionStatus);
				const rows = project(list, status, Date.now());
				rowsById = new Map(rows.map((r) => [r.id, r]));

				let running = 0;
				let waiting = 0;
				let unread = 0;
				const live = [];
				for (let i = 0; i < rows.length; i++) {
					const s = rows[i].state;
					if (s === 'running') {
						running++;
						live.push(rows[i].id);
					} else if (s === 'waiting') waiting++;
					else if (s === 'unread') unread++;
				}

				tick++;
				const wsSet = new Set();
				for (let i = 0; i < rows.length; i++) if (rows[i].ws) wsSet.add(rows[i].ws);
				d.workspaces = wsSet.size;
				d.sessions = rows.length;
				d.running = running;
				d.waiting = waiting;
				d.quiet = running === 0 && waiting === 0;
				d.unread = unread;
				d.tools = toolCalls;
				d.tokens = tokens;
				// Beat tempo drives the ring's stepping, so it must never exceed the
				// page's own default (2.5) — otherwise a busy day spins the disc faster
				// than the artwork was designed for.
				d.tempo = Math.min(2.5, 1.9 + Math.min(running, 5) * 0.12);
				d.tick = tick;
				// ---- real data for the bottom panels ----
				const prev = pump.prev || (pump.prev = [toolCalls, tokens, errors]);
				seriesBuf[0].push(Math.min(1, (toolCalls - prev[0]) / 3));
				seriesBuf[1].push(Math.min(1, (tokens - prev[1]) / 600));
				seriesBuf[2].push(Math.min(1, (errors - prev[2]) / 2));
				pump.prev = [toolCalls, tokens, errors];
				for (let i = 0; i < 3; i++) while (seriesBuf[i].length > 120) seriesBuf[i].shift();
				d.series = seriesBuf;

				if (tick % 4 === 0) {
					for (let r = 0; r < 11; r++) {
						const s = rows[r];
						const v = !s ? 0 : s.state === 'running' ? 1 : s.state === 'waiting' ? 0.85 : s.state === 'unread' ? 0.55 : 0.06;
						matrix[r].push(v);
						matrix[r].shift();
					}
				}
				d.matrix = matrix;
				d.feed = feedLog;
				d.code = codeLog;

				const wsMap = new Map();
				for (let i = 0; i < rows.length; i++) {
					const r = rows[i];
					const k = r.ws || '(no cwd)';
					let v = wsMap.get(k);
					if (!v) { v = { n: 0, run: 0, id: r.id, ws: r.ws }; wsMap.set(k, v); }
					v.n++;
					if (r.state === 'running') v.run++;
				}
				d.routes = Array.from(wsMap.values()).slice(0, 6).map((v) => ({
					name: (String(v.ws || '').split(/[\\/]/).filter(Boolean).pop() || 'ROOT').toUpperCase().slice(0, 11),
					n: v.n,
					run: v.run,
					id: v.id,
				}));

				d.agents = rows.slice(0, 12).map((r) => ({
					i: r.id,
					t: String(r.title || '').slice(0, 9),
					l: (String(r.ws || '').split(/[\\/]/).filter(Boolean).pop() || 'root').toUpperCase().slice(0, 8),
					p: Math.min(1, ((per.get(r.id) || {}).tools || 0) / 24),
					s: r.state,
				}));
				// ring cards: title + that session's own counters
				const cards = [];
				for (let i = 0; i < rows.length && cards.length < 14; i++) {
					const r = rows[i];
					const st = per.get(r.id);
					const short = r.state === 'running' ? 'run' : r.state === 'waiting' ? 'wait' : r.state === 'unread' ? 'done' : 'idle';
					const age = r.age < 60000 ? ((r.age / 1000) | 0) + 's' : r.age < 3600000 ? ((r.age / 60000) | 0) + 'm' : ((r.age / 3600000) | 0) + 'h';
					cards.push({
						id: r.id,
						head: String(r.title || 'SESSION').toUpperCase().slice(0, 13),
						title: String(r.title || ''),
						state: r.state,
						label: (r.ws.split(/[\\/]/).filter(Boolean).pop() || 'DEEPSEEK').toUpperCase().slice(0, 18),
						idx: cards.length,
						kv: [
							['st', short],
							['age', age],
							['tool', String(st ? st.tools : 0)],
							['chr', String(st ? st.chars : 0)],
							['err', String(st ? st.errs : 0)],
						],
						code: st && st.seen.length ? st.seen.slice() : [],
					});
				}
				if (!cards.length) cards.push({ head: 'NO SESSION', idx: 0, kv: [['st', 'idle'], ['tool', '0'], ['err', '0']], code: [] });
				d.cards = cards;

				// event watchers follow the running set
				const watchIds = [...live, ...rows.filter((row) => row.state === 'waiting').map((row) => row.id)].slice(0, MAX_WATCHED);
				unwatch(new Set(watchIds));
				for (const id of watchIds) watch(id);
				for (const id of per.keys()) if (!rowsById.has(id)) per.delete(id);

				// activity = recent events, else steady state from the running count
				const fresh = Date.now() - lastEventAt < ACTIVITY_MS;
				let t = running === 0 ? 0 : Math.min(0.7, 0.16 + running * 0.09);
				if (fresh) t = Math.min(0.7, t + 0.22);
				if (waiting > 0) t = Math.min(0.7, t + 0.05);
				setParams(d.quiet || t <= 0.02 ? STANDBY : activeMap(t, errors));
			};

			return {
				pump,
				destroy() {
					unwatch(new Set());
				},
			};
		}

		/* ------------------------------------------------------------------ *
		 * Panel
		 * ------------------------------------------------------------------ */

		async function checkUpdate() {
			const res = await fetch('/haloflux-orbit/update.json', { signal: AbortSignal.timeout(12000) });
			if (!res.ok) throw new Error('Update check failed');
			return res.json();
		}

		function HalofluxPanel({ faces }) {
			const hostRef = React.useRef(null);

			React.useEffect(() => {
				const host = hostRef.current;
				if (!host) return undefined;

				const blob = new Blob([LAB_HTML], { type: 'text/html;charset=utf-8' });
				const url = URL.createObjectURL(blob);
				const frame = document.createElement('iframe');
				frame.src = '/haloflux-orbit/lab.html';
				frame.title = 'HALOFLUX';
				frame.setAttribute('allow', 'autoplay');
				frame.allowFullscreen = true;
				frame.style.cssText = 'display:block;width:100%;height:100%;border:0;background:#050608';

				const driver = createDriver(frame, faces);
				const timer = window.setInterval(driver.pump, PUSH_MS);
				const onLoad = () => {
					if (frame.getAttribute('src') !== url) {
						// Fall back to the embedded page if the host route is unavailable.
						let ready = false;
						try { ready = typeof frame.contentWindow?.setParam === 'function'; } catch {}
						if (!ready) {
							frame.src = url;
							return;
						}
					}
					driver.pump();
				};
				frame.addEventListener('load', onLoad);
				host.appendChild(frame);

				return () => {
					window.clearInterval(timer);
					frame.removeEventListener('load', onLoad);
					driver.destroy();
					frame.remove();
					try {
						URL.revokeObjectURL(url);
					} catch {}
				};
			}, [faces]);

			return React.createElement('div', {
				ref: hostRef,
				'data-dsh-plugin': 'haloflux-orbit',
				'data-dsh-haloflux-orbit-view': '',
				style: { position: 'relative', width: '100%', height: '100%', minHeight: 0, background: '#050608', overflow: 'hidden' },
			});
		}

		function HalofluxIcon({ size = 20, active }) {
			return React.createElement(
				'svg',
				{
					width: size || 20,
					height: size || 20,
					viewBox: '0 0 24 24',
					fill: 'none',
					stroke: 'currentColor',
					strokeWidth: 1.4,
					strokeLinecap: 'round',
					'aria-hidden': 'true',
					style: { opacity: active ? 1 : 0.72 },
				},
				React.createElement('ellipse', { cx: 12, cy: 12, rx: 9.5, ry: 4.2, transform: 'rotate(-24 12 12)' }),
				React.createElement('circle', { cx: 12, cy: 12, r: 2.6 }),
				React.createElement('circle', { cx: 19.4, cy: 9.2, r: 1.4, fill: 'currentColor', stroke: 'none' }),
				React.createElement('circle', { cx: 5.4, cy: 15.6, r: 1.4, fill: 'currentColor', stroke: 'none' })
			);
		}

		/* ------------------------------------------------------------------ *
		 * Registration
		 * ------------------------------------------------------------------ */

		const inject = ['slots', 'sessions', 'uiSession:sessionStatus', 'uiWorkspace'];

		function apply(ctx) {
			const get = (name) => {
				try {
					return ctx.get ? ctx.get(name) : undefined;
				} catch {
					return undefined;
				}
			};

			const faces = {
				get sessions() {
					return get('sessions');
				},
				get sessionStatus() {
					return get('uiSession:sessionStatus');
				},
				get uiWorkspace() {
					return get('uiWorkspace');
				},
				binding(id) {
					const sessions = get('sessions');
					if (!sessions || typeof sessions.binding !== 'function') return undefined;
					try {
						return sessions.binding(id);
					} catch {
						return undefined;
					}
				},
			};

			const disposers = [];
			try {
				disposers.push(
					ctx.slots.inject('sidebar.panellist', () =>
						ctx.slots.register(
							{ name: 'sidebar.panellist', id: PANEL_ID, order: PANEL_ORDER, label: () => '光环任务台' },
							HalofluxIcon
						)
					)
				);
				disposers.push(
					ctx.slots.inject('main', () =>
						ctx.slots.register({ name: 'main', key: PANEL_ID, inject: () => ({ faces }) }, HalofluxPanel)
					)
				);
			} catch (error) {
				console.warn('[haloflux-orbit] panel registration failed:', error);
			}

			ctx.effect(
				() => () => {
					for (let i = 0; i < disposers.length; i++) {
						try {
							disposers[i]();
						} catch {}
					}
					disposers.length = 0;
				},
				'haloflux-orbit: ui mounts'
			);
		}

		exports.apply = apply;
		exports.inject = inject;
		exports.name = 'dsh-haloflux-orbit';
		return module.exports;
	},
});
