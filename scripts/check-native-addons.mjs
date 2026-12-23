// Build with scripts/native-acceptance.conf.json first. Runs real IPC; never mocks the player.
// node scripts/check-native-addons.mjs --exe <acceptance-built aideo.exe>
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { access, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const args = process.argv.slice(2);
const executable = args[args.indexOf('--exe') + 1];
assert(args.includes('--exe') && executable, 'Pass --exe pointing to an acceptance-configured executable');
const scratch = await mkdtemp(join(tmpdir(), 'aideo-native-acceptance-'));
const id = `net.acceptance.tone-${randomUUID()}`;
const identifier = 'com.alirul.aideo-acceptance';
const profile = join(process.env.APPDATA, identifier);
await assert.rejects(access(profile), { code: 'ENOENT' }, 'Remove or preserve the existing acceptance profile before running');
const evidence = { identifier, executable: resolve(executable), addonId: id, checks: [] };
const audio = Buffer.alloc(44 + 44100 * 30 * 2);
audio.write('RIFF'); audio.writeUInt32LE(audio.length - 8, 4); audio.write('WAVEfmt ', 8);
audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
audio.writeUInt32LE(44100, 24); audio.writeUInt32LE(88200, 28);
audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34); audio.write('data', 36);
audio.writeUInt32LE(audio.length - 44, 40);
for (let i = 44; i < audio.length; i += 2) audio.writeInt16LE(Math.round(Math.sin((i - 44) / 2 * 2 * Math.PI * 440 / 44100) * 1000), i);
let mode = 'healthy';
let audioRequests = 0;
const requests = [];
const server = createServer((req, res) => {
  if (req.headers.host !== `127.0.0.1:${server.address().port}`) { res.writeHead(403).end(); return; }
  const url = new URL(req.url, base);
  requests.push(url.pathname);
  const json = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
  if (mode === 'offline') { json({ error: 'Fixture unavailable' }, 503); return; }
  if (url.pathname === '/manifest.json') {
    json({ id: mode === 'bad-manifest' ? 'INVALID' : id, name: 'Independent Acceptance Tone', version: '1.0.0', resources: ['search', 'stream'], contentType: 'music' });
  } else if (url.pathname === '/search') {
    if (mode === 'bad-json') { res.writeHead(200, { 'Content-Type': 'application/json' }).end('{broken'); return; }
    json({ tracks: [{ id: 'tone', title: 'Independent Acceptance Tone', artist: 'Disposable Fixture', duration: 30, codec: 'wav', sampleRate: 44100, bitDepth: 16 }] });
  } else if (url.pathname === '/stream/tone') {
    json({ url: mode === 'bad-stream' ? 'file:///C:/Windows/win.ini' : `${base}/audio.wav`, codec: 'wav', sampleRate: 44100, bitDepth: 16 });
  } else if (url.pathname === '/audio.wav') {
    audioRequests++;
    const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const start = match ? Number(match[1]) : 0;
    const end = match?.[2] ? Math.min(Number(match[2]), audio.length - 1) : audio.length - 1;
    if (start > end || start >= audio.length) { res.writeHead(416, { 'Content-Range': `bytes */${audio.length}` }).end(); return; }
    const headers = { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 };
    if (match) headers['Content-Range'] = `bytes ${start}-${end}/${audio.length}`;
    res.writeHead(match ? 206 : 200, headers);
    if (req.method === 'HEAD') res.end(); else res.end(audio.subarray(start, end + 1));
  } else json({ error: 'Not found' }, 404);
});
await new Promise((yes, no) => { server.once('error', no); server.listen(0, '127.0.0.1', yes); });
const base = `http://127.0.0.1:${server.address().port}`;
const portServer = createServer();
await new Promise(yes => portServer.listen(0, '127.0.0.1', yes));
const cdpPort = portServer.address().port;
await new Promise(yes => portServer.close(yes));
let child, socket, installed = false, verifiedProfile = false, sequence = 0;
const pending = new Map();
async function until(label, action, timeout = 20000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    last = await action();
    if (last) return last;
    await delay(100);
  }
  throw new Error(`Timed out: ${label}; last=${JSON.stringify(last)}`);
}
function cdp(method, params) {
  const n = ++sequence;
  return new Promise((yes, no) => {
    const timer = setTimeout(() => { pending.delete(n); no(new Error(`CDP timeout: ${method}`)); }, 15000);
    pending.set(n, { yes, no, timer });
    socket.send(JSON.stringify({ id: n, method, params }));
  });
}
async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  assert(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
async function invoke(command, values = {}) {
  const response = await evaluate(`(async()=>{try{return {ok:true,value:await window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)},${JSON.stringify(values)})}}catch(error){return {ok:false,error:String(error)}}})()`);
  if (!response.ok) throw new Error(response.error);
  return response.value;
}
async function launch() {
  await mkdir(join(scratch, 'temp'), { recursive: true });
  child = spawn(resolve(executable), [], { cwd: scratch, stdio: 'ignore', env: { ...process.env, TEMP: join(scratch, 'temp'), TMP: join(scratch, 'temp'), WEBVIEW2_USER_DATA_FOLDER: join(scratch, 'webview'), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${cdpPort}` } });
  child.on('error', error => { evidence.launchError = error.message; });
  const target = await until('native WebView endpoint', async () => {
    assert(child.exitCode === null, `Native app exited ${child.exitCode}`);
    try { const pages = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`, { signal: AbortSignal.timeout(1000) })).json(); return pages.find(page => page.type === 'page' && page.webSocketDebuggerUrl); } catch { return false; }
  });
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await once(socket, 'open');
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id); clearTimeout(waiter.timer);
    if (message.error) waiter.no(new Error(message.error.message)); else waiter.yes(message.result);
  });
  await until('Tauri IPC ready', () => evaluate('Boolean(window.__TAURI_INTERNALS__)'));
  assert.equal(await invoke('plugin:app|identifier'), identifier, 'Refusing to mutate a non-acceptance profile');
  const nativeProfile = await invoke('plugin:path|resolve_directory', { directory: 14 });
  assert.equal(resolve(nativeProfile), resolve(profile), 'Unexpected acceptance profile location');
  verifiedProfile = true;
  evidence.origin = await evaluate('location.origin');
  assert.notEqual(evidence.origin, 'http://localhost:1420', 'Use a bundled build, not a development server');
  await invoke('set_volume', { volume: 0 });
}
async function stopApp() {
  if (socket?.readyState === WebSocket.OPEN) { if (verifiedProfile) { try { await invoke('stop_track'); await invoke('set_close_to_tray', { enabled: false }); await invoke('plugin:window|close', { label: 'main' }); } catch {} } socket.close(); }
  if (child && child.exitCode === null) {
    try { await Promise.race([once(child, 'exit'), delay(3000)]); } catch {}
    if (child.exitCode === null) { child.kill(); await once(child, 'exit'); }
  }
}
function checked(name, data) { evidence.checks.push({ name, ...data }); console.log(`PASS ${name}`); }
try {
  await launch();
  assert.equal(await invoke('get_library_count'), 0, 'Acceptance profile must have an empty library');
  assert((await invoke('addon_list')).every(addon => addon.builtin), 'Acceptance profile must not contain user add-ons');
  mode = 'bad-manifest';
  await assert.rejects(invoke('addon_install', { manifestUrl: `${base}/manifest.json` }), /manifest is invalid/i);
  mode = 'healthy';
  const addon = await invoke('addon_install', { manifestUrl: `${base}/manifest.json` }); installed = true;
  assert.equal(addon.id, id); assert.equal(addon.builtin, false); checked('external install');
  const tracks = await invoke('addon_search', { addonId: id, query: 'tone' });
  assert.equal(tracks[0].id, `${id}:tone`); checked('namespaced search');
  mode = 'bad-json'; await assert.rejects(invoke('addon_search', { addonId: id, query: 'tone' }), /invalid JSON/i);
  mode = 'bad-stream'; await assert.rejects(invoke('addon_resolve_source', { trackId: `${id}:tone` }), /http\(s\)/i);
  mode = 'offline'; await assert.rejects(invoke('addon_search', { addonId: id, query: 'tone' }), /503/);
  mode = 'healthy'; checked('invalid manifest, malformed JSON, unsafe stream and unavailable server rejected');
  const music = join(scratch, 'music');
  await mkdir(music);
  const localPath = join(music, 'Acceptance Tone.wav');
  await writeFile(localPath, audio);
  await invoke('scan_and_save', { dirs: [music] });
  const library = await invoke('get_library');
  assert.equal(library.length, 1);
  assert.equal(resolve(library[0].path), resolve(localPath));
  const playlistId = await invoke('create_playlist', { name: 'Disposable Acceptance Playlist' });
  await invoke('add_to_playlist', { playlistId, path: library[0].path });
  assert.equal((await invoke('get_playlist_tracks', { playlistId }))[0].path, library[0].path);
  await invoke('add_to_queue', { path: library[0].path });
  assert.deepEqual(await invoke('get_queue'), [library[0].path]);
  await invoke('clear_queue');
  checked('local scan, playlist add and native queue');
  await invoke('addon_set_enabled', { addonId: id, enabled: false });
  await assert.rejects(invoke('addon_search', { addonId: id, query: 'tone' }), /disabled/i);
  await stopApp(); await launch();
  assert.equal((await invoke('addon_list')).find(addon => addon.id === id).enabled, false);
  await assert.rejects(invoke('addon_search', { addonId: id, query: 'tone' }), /disabled/i);
  await invoke('addon_set_enabled', { addonId: id, enabled: true });
  assert.equal((await invoke('addon_search', { addonId: id, query: 'tone' }))[0].id, `${id}:tone`);
  checked('registry, keyring and disabled preference survive restart');
  assert.equal((await invoke('get_playlist_tracks', { playlistId }))[0].path, library[0].path);
  await invoke('remove_from_playlist', { playlistId, path: library[0].path });
  assert.deepEqual(await invoke('get_playlist_tracks', { playlistId }), []);
  await invoke('delete_playlist', { id: playlistId });
  assert(!(await invoke('get_playlists')).some(playlist => playlist.id === playlistId));
  checked('playlist survives restart, removal and deletion');
  const stream = await invoke('addon_resolve_source', { trackId: `${id}:tone`, requestedQuality: 'best_available' });
  assert.equal(stream.url, `${base}/audio.wav`);
  const attemptId = `acceptance-${randomUUID()}`;
  await invoke('play_track', { path: stream.url, startPos: 0, attemptId });
  const playing = await until('native playback progress', async () => { const s = await invoke('get_playback_status'); return s.status === 'Playing' && s.is_buffering === false && s.attempt_id === attemptId && s.position_secs > 0.2 ? s : false; }, 30000);
  assert.equal(playing.current_track, stream.url); assert(audioRequests > 0);
  const source = playing.signal_path.stages.find(stage => stage.stage_id === 'source');
  assert(source, 'Source telemetry missing');
  assert(source.details.some(([key, value]) => key === 'Channels' && /1.*Mono/.test(value)), JSON.stringify(source));
  assert(source.details.some(([key, value]) => key === 'Bit Depth' && value === '16-bit'), JSON.stringify(source));
  checked('muted playback advances with truthful mono16 source', { position: playing.position_secs, source });
  await until('sustained native playback', async () => { const s = await invoke('get_playback_status'); assert.equal(s.status, 'Playing'); return s.position_secs >= 3 ? s : false; });
  checked('three seconds of real native progress');
  await invoke('pause_track');
  const paused = await until('paused', async () => { const s = await invoke('get_playback_status'); return s.status === 'Paused' ? s : false; });
  await delay(350);
  assert(Math.abs((await invoke('get_playback_status')).position_secs - paused.position_secs) < 0.1, 'Paused clock advanced');
  await invoke('seek_track', { secs: 5 }); await invoke('resume_track');
  const resumed = await until('seek/resume progress', async () => { const s = await invoke('get_playback_status'); return s.status === 'Playing' && !s.is_buffering && s.position_secs >= 5.1 ? s : false; });
  assert.deepEqual(resumed.source_format, playing.source_format, 'Seek changed original source metadata');
  await invoke('stop_track'); checked('pause, seek, resume and stop');
  const localAttempt = `local-${randomUUID()}`;
  await invoke('play_track', { path: library[0].path, startPos: 0, attemptId: localAttempt });
  await until('switch from external stream to local file', async () => { const s = await invoke('get_playback_status'); return s.attempt_id === localAttempt && s.current_track === library[0].path && s.position_secs > 0.2 ? s : false; });
  await invoke('stop_track');
  await until('stopped', async () => (await invoke('get_playback_status')).status === 'Stopped');
  checked('stream to local source switch');
  mode = 'offline';
  await assert.rejects(invoke('addon_resolve_source', { trackId: `${id}:tone` }), /503/);
  mode = 'healthy';
  assert.equal((await invoke('addon_resolve_source', { trackId: `${id}:tone` })).url, `${base}/audio.wav`);
  checked('unavailable provider resolves again after network recovery');
  const endAttempt = `complete-${randomUUID()}`;
  await invoke('play_track', { path: library[0].path, startPos: 0, attemptId: endAttempt });
  await until('full-track start', async () => { const s = await invoke('get_playback_status'); return s.attempt_id === endAttempt && s.position_secs > 0.2 ? s : false; });
  await until('full 30-second track finishes', async () => { const s = await invoke('get_playback_status'); return s.status === 'Stopped' ? s : false; }, 45000);
  checked('complete 30-second native track drains to stopped');
  if (args.includes('--inspect')) {
    console.log(`INSPECT native pid=${child.pid} CDP=${cdpPort}; create ${join(scratch, 'continue')} to finish`);
    await until('manual native inspection', async () => { try { await access(join(scratch, 'continue')); return true; } catch { return false; } }, 900000);
  }
  await invoke('addon_remove', { addonId: id }); installed = false;
  assert(!(await invoke('addon_list')).some(addon => addon.id === id));
  await assert.rejects(invoke('addon_search', { addonId: id, query: 'tone' }), /not installed/i);
  checked('remove denies further dispatch');
} finally {
  if (installed && socket?.readyState === WebSocket.OPEN) { try { await invoke('addon_remove', { addonId: id }); installed = false; } catch(error) { evidence.cleanupError = error.message; } }
  if (socket?.readyState === WebSocket.OPEN && verifiedProfile) { try { await invoke('stop_track'); await invoke('delete_cached_track', { streamUrl: `${base}/audio.wav` }); } catch(error) { evidence.cacheCleanupError = error.message; } }
  await stopApp();
  server.closeAllConnections(); await new Promise(yes => server.close(yes));
  evidence.requests = requests; evidence.keyringEntryRemoved = !installed;
  console.log(JSON.stringify(evidence, null, 2));
  await rm(scratch, { recursive: true, force: true });
  if (verifiedProfile) await rm(profile, { recursive: true });
}
