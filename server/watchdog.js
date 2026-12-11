/* ============================================================
   WASHIVO WATCHDOG — keeps the app running forever.
   - Starts the app server, restarts it if it crashes or hangs
   - Keeps a phone tunnel alive; grabs a fresh URL when the old dies
   - Writes washivo-status.txt (current links + health) every 20s
   - Runs hidden at Windows login (see washivo-autostart.vbs)
   - Stop with stop-washivo.bat (never by closing random windows)
   Zero npm dependencies.
   ============================================================ */
'use strict';
const { spawn, execSync } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const ROOT = path.join(__dirname, '..');
const LOGS = path.join(ROOT, 'logs');
const PID_FILE = path.join(ROOT, 'washivo.pid');
const STATUS_FILE = path.join(ROOT, 'washivo-status.txt');
const CLOUDFLARED = path.join(os.homedir(), 'AppData', 'Local', 'Temp', 'cloudflared.exe');
const PORT = 4173;

fs.mkdirSync(LOGS, { recursive: true });
const serverLog = fs.createWriteStream(path.join(LOGS, 'server.log'), { flags: 'a' });
const wdLog = fs.createWriteStream(path.join(LOGS, 'watchdog.log'), { flags: 'a' });
const t0 = Date.now();

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  wdLog.write(line + '\n');
  console.log(line);
}

/* ---- single instance ---- */
if (fs.existsSync(PID_FILE)) {
  const old = Number(fs.readFileSync(PID_FILE, 'utf8').trim());
  if (old && old !== process.pid) {
    try { process.kill(old, 0); console.log('watchdog already running (pid ' + old + ') — exiting'); process.exit(0); }
    catch { /* stale pid */ }
  }
}
fs.writeFileSync(PID_FILE, String(process.pid));

/* ---- state ---- */
const VPS_HOST = 'ubuntu@92.60.36.177';
const VPS_PORT = 8794;
const VPS_KEY = require('node:path').join(os.homedir(), '.ssh', 'pa_server_key');
const PUBLIC_URL = `http://92.60.36.177:${VPS_PORT}`;
const PRETTY_URL = 'https://washivo.92.60.36.177.sslip.io'; // named HTTPS host via Caddy on the VPS

const state = {
  serverPid: null, serverRestarts: 0, serverStartedAt: 0,
  stablePid: null, stableRestarts: 0, stableOk: false,
  vpsPid: null, vpsRestarts: 0, vpsOk: false,
  tunnelPid: null, tunnelRestarts: 0, tunnelUrl: '',
  health: 'starting', healthFails: 0, checks: 0, lastCheck: 0,
};

function lanIp() {
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const i of ifs[name] || []) {
      if (i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254')) return i.address;
    }
  }
  return '127.0.0.1';
}

/* ================= app server ================= */
async function alreadyServing() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(2500) });
    return r.ok;
  } catch { return false; }
}

let starting = false;
let restartTimer = null;
let consecutiveFailures = 0;

/* true when nothing is listening on the app port */
function portFree() {
  return new Promise((resolve) => {
    const sock = net.connect({ port: PORT, host: '127.0.0.1' });
    const done = (free) => { try { sock.destroy(); } catch {} resolve(free); };
    sock.setTimeout(700);
    sock.once('connect', () => done(false));
    sock.once('timeout', () => done(true));
    sock.once('error', () => done(true));
  });
}

async function waitForPortFree(limitMs = 15000) {
  const until = Date.now() + limitMs;
  while (Date.now() < until) {
    if (await portFree()) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

function scheduleRestart(delay = 2000) {
  if (shuttingDown || restartTimer) return;         // exactly one pending restart, ever
  restartTimer = setTimeout(() => { restartTimer = null; startServer(); }, delay);
}

function startServer() {
  if (starting) return;
  if (state.serverPid) {                            // a child is already alive — never spawn a twin
    try { process.kill(state.serverPid, 0); return; } catch { state.serverPid = null; }
  }
  starting = true;
  (async () => {
    // never spawn a second copy onto a port that is already answering
    if (await alreadyServing()) {
      log('port ' + PORT + ' already serving — not starting another copy');
      starting = false;
      return;
    }
    // wait for the previous process to release the socket, otherwise the new one
    // dies with EADDRINUSE and we restart in a loop
    if (!(await waitForPortFree(15000))) {
      log('port ' + PORT + ' still held after 15s — will retry');
      starting = false;
      scheduleRestart(5000);
      return;
    }
    spawnServer();
    starting = false;
  })();
}

function spawnServer() {
  log('starting app server…');
  const child = spawn(process.execPath, [path.join(__dirname, 'index.js')], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  state.serverPid = child.pid;
  state.serverStartedAt = Date.now();
  child.stdout.on('data', d => serverLog.write(d));
  child.stderr.on('data', d => serverLog.write(d));
  child.on('exit', (code, sig) => {
    serverLog.write(`\n[watchdog] server exited code=${code} sig=${sig} at ${new Date().toISOString()}\n`);
    state.serverPid = null;
    if (!shuttingDown) {
      state.serverRestarts++;
      consecutiveFailures = code === 0 ? 0 : consecutiveFailures + 1;
      const delay = Math.min(30000, 2000 * Math.max(1, consecutiveFailures));
      log(`server DIED (code ${code}) — restarting in ${Math.round(delay / 1000)}s`);
      scheduleRestart(delay);
    }
  });
}

function healthCheck(cb) {
  const req = http.get({ host: '127.0.0.1', port: PORT, path: '/', timeout: 6000 }, (res) => {
    res.resume();
    cb(res.statusCode >= 200 && res.statusCode < 500);
  });
  req.on('timeout', () => { req.destroy(); cb(false); });
  req.on('error', () => cb(false));
}

function healthLoop() {
  state.checks++;
  state.lastCheck = Date.now();
  healthCheck(ok => {
    if (ok) {
      state.health = 'healthy';
      state.healthFails = 0;
      // a server that has served traffic for a minute is healthy again — reset the backoff
      if (state.serverStartedAt && Date.now() - state.serverStartedAt > 60000) consecutiveFailures = 0;
    }
    else {
      state.healthFails++;
      state.health = `FAILING (${state.healthFails})`;
      // server process alive but not answering, or died without exit event → restart
      if (state.healthFails >= 3) {
        state.healthFails = 0;
        log('server not responding to health checks — force restarting');
        try { if (state.serverPid) process.kill(state.serverPid); } catch { }
        state.serverRestarts++;
        // killing the child triggers its exit handler, which schedules the one restart
        scheduleRestart(2500);
      }
    }
    writeStatus();
    setTimeout(healthLoop, 15000);
  });
}

/* ============ STABLE mobile link (fixed subdomain, always the same URL) ============
   npx localtunnel with a reserved subdomain: the phone shortcut points here once
   and never breaks, even when tunnels restart. Watchdog keeps it connected. */
/* ========== PERMANENT public link: SSH reverse tunnel through his own VPS ==========
   Phone (any network) -> http://92.60.36.177:8794 -> SSH -> this PC:4173.
   Fixed URL forever, no third-party gates, no URL rotation. Auto-reconnects. */
function startVpsTunnel() {
  /* 2026-11: the app itself now runs on the VPS (systemd: washivo.service) and Caddy
     proxies the host straight to it — no reverse tunnel, nothing that can expire. */
  if (process.env.WASHIVO_LOCAL_TUNNEL !== '1') {
    state.vpsOk = true;
    log('public site is hosted on the VPS — no tunnel needed');
    writeStatus();
    return;
  }
  log('connecting permanent public tunnel via VPS (' + PUBLIC_URL + ')…');
  const child = spawn('ssh', [
    '-i', VPS_KEY, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=no',
    '-o', 'ServerAliveInterval=20', '-o', 'ServerAliveCountMax=3',
    '-o', 'ExitOnForwardFailure=yes', '-o', 'ConnectTimeout=15',
    '-N', '-R', `0.0.0.0:${VPS_PORT}:127.0.0.1:${PORT}`, VPS_HOST, // pin IPv4: 'localhost' can resolve to ::1 on some networks
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  state.vpsPid = child.pid;
  state.vpsOk = true; // ExitOnForwardFailure means we only stay alive if the bind worked
  log('public tunnel connected: ' + PUBLIC_URL);
  writeStatus();
  const errScan = (buf) => {
    const s = buf.toString();
    if (/error|failed|denied/i.test(s)) wdLog.write('[vps-tunnel] ' + s);
  };
  child.stdout.on('data', errScan);
  child.stderr.on('data', errScan);
  child.on('exit', (code) => {
    state.vpsPid = null; state.vpsOk = false;
    if (!shuttingDown) {
      state.vpsRestarts++;
      log(`public tunnel dropped (code ${code}) — reconnecting in ${Math.min(2 + state.vpsRestarts, 20)}s (try #${state.vpsRestarts})`);
      writeStatus();
      setTimeout(startVpsTunnel, Math.min(2 + state.vpsRestarts * 2, 20) * 1000);
    }
  });
}

function startStableTunnel() {
  log('starting stable mobile tunnel (' + STABLE_URL + ')…');
  const child = spawn('npx', ['-y', 'localtunnel', '--port', String(PORT), '--subdomain', STABLE_SUBDOMAIN],
    { shell: true, stdio: ['ignore', 'pipe', 'pipe'], cwd: ROOT, windowsHide: true });
  state.stablePid = child.pid;
  const scan = (buf) => {
    const s = buf.toString();
    if (/your url is:/i.test(s)) {
      state.stableOk = true;
      log('stable mobile tunnel ready: ' + STABLE_URL);
      writeStatus();
    }
    if (/error|taken|subdomain/i.test(s)) wdLog.write('[stable-tunnel] ' + s);
  };
  child.stdout.on('data', scan);
  child.stderr.on('data', scan);
  child.on('exit', (code) => {
    state.stablePid = null;
    const wasOk = state.stableOk;
    state.stableOk = false;
    if (!shuttingDown) {
      state.stableRestarts++;
      log(`stable tunnel exited (code ${code}) — restarting in ${wasOk ? 4 : 15}s (restart #${state.stableRestarts})`);
      writeStatus();
      setTimeout(startStableTunnel, wasOk ? 4000 : 15000);
    }
  });
}

/* ================= phone tunnel (auto-renewing backup) ================= */
let tunnelErrCount = 0;
function startTunnel() {
  if (!fs.existsSync(CLOUDFLARED)) { log('cloudflared not found at ' + CLOUDFLARED + ' — tunnel disabled (LAN link still works)'); return; }
  log('starting phone tunnel…');
  const child = spawn(CLOUDFLARED, ['tunnel', '--url', `http://localhost:${PORT}`, '--no-autoupdate'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  state.tunnelPid = child.pid;
  tunnelErrCount = 0;
  const scan = (buf) => {
    const s = buf.toString();
    for (const line of s.split(/\r?\n/)) {
      const m = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m && m[0] !== state.tunnelUrl) {
        state.tunnelUrl = m[0];
        log('phone tunnel URL: ' + state.tunnelUrl);
        writeStatus();
      }
      // free tunnels eventually get reclaimed — force a fresh one when seen
      if (/Tunnel not found|Unauthorized/i.test(line)) {
        if (++tunnelErrCount >= 3 && state.tunnelPid) {
          tunnelErrCount = 0;
          log('tunnel reclaimed by Cloudflare — rotating to a fresh URL');
          try { child.kill(); } catch { }
        }
      }
    }
  };
  child.stdout.on('data', scan);
  child.stderr.on('data', scan);
  child.on('exit', () => {
    state.tunnelPid = null; state.tunnelUrl = '';
    if (!shuttingDown) {
      state.tunnelRestarts++;
      log(`tunnel exited — restarting in 5s (restart #${state.tunnelRestarts})`);
      setTimeout(startTunnel, 5000);
    }
  });
}

/* ============ stable-link liveness probe ============
   Every 5 min, fetch the public mobile link end-to-end (internet -> tunnel -> PC).
   3 consecutive failures while the local app is healthy = wedge -> restart tunnel. */
let probeFails = 0, probeRuns = 0;
function probeStable() {
  if (!state.vpsPid) { setTimeout(probeStable, 60000); return; }
  probeRuns++;
  const httpMod = require('node:http');
  const req = httpMod.get(PUBLIC_URL, { timeout: 25000, headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
    res.resume();
    const ok = res.statusCode >= 200 && res.statusCode < 500;
    handleProbe(ok);
    setTimeout(probeStable, 5 * 60 * 1000);
  });
  req.on('timeout', () => { req.destroy(); handleProbe(false); setTimeout(probeStable, 5 * 60 * 1000); });
  req.on('error', () => { handleProbe(false); setTimeout(probeStable, 5 * 60 * 1000); });
}
function handleProbe(ok) {
  if (ok) { probeFails = 0; return; }
  probeFails++;
  log(`stable link probe failed (${probeFails}/3)`);
  if (probeFails >= 3 && state.health === 'healthy' && state.vpsPid) {
    probeFails = 0;
    log('public tunnel looks wedged — recycling it (same URL comes back)');
    try { process.kill(state.vpsPid); } catch { }
  }
}

/* ================= status file ================= */
function uptimeText(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
}
function writeStatus() {
  const ip = lanIp();
  const healthy = state.health === 'healthy';
  const txt =
`WASHIVO — always-on status
updated           : ${new Date().toString()}
overall           : ${healthy ? 'RUNNING OK' : state.health}
app server        : ${state.serverPid ? 'up (pid ' + state.serverPid + ')' : 'DOWN'} · restarted ${state.serverRestarts}× · up ${state.serverStartedAt ? uptimeText(Date.now() - state.serverStartedAt) : '—'}
open on this PC   : http://localhost:${PORT}
APP LINK          : ${state.vpsOk ? PRETTY_URL + '   <- put THIS on your home screen (any network, HTTPS, never changes)' : '(reconnecting…)'}
tunnel (raw)      : ${state.vpsOk ? PUBLIC_URL + '   <- direct backup' : '(reconnecting…)'}
same-Wi-Fi link   : http://${ip}:${PORT}     <- fastest at home
backup tunnel     : ${state.tunnelUrl || '(not running)'}     <- auto-renewing fallback
health checks     : ${state.checks} done · last ${state.lastCheck ? new Date(state.lastCheck).toLocaleString() : '—'} · failures in a row: ${state.healthFails}
watchdog up       : ${uptimeText(Date.now() - t0)} · pid ${process.pid}
log files         : logs\\server.log · logs\\watchdog.log
stop everything   : stop-washivo.bat   (start again: start-washivo.bat)
`;
  try { fs.writeFileSync(STATUS_FILE, txt); } catch { }
}

/* ================= shutdown ================= */
let shuttingDown = false;
function shutdown() {
  shuttingDown = true;
  log('watchdog shutting down — stopping children');
  for (const pid of [state.serverPid, state.tunnelPid, state.stablePid, state.vpsPid]) {
    try { if (pid) process.kill(pid); } catch { }
  }
  try { fs.unlinkSync(PID_FILE); } catch { }
  writeStatus();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', e => { log('uncaught: ' + e.message); });
process.on('unhandledRejection', e => { log('unhandled: ' + e); });

/* ================= go ================= */
log('washivo watchdog started (pid ' + process.pid + ')');
startServer();
startVpsTunnel();
startTunnel(); // rotating cloudflare backup
healthLoop();
writeStatus();
setInterval(writeStatus, 20000);
setTimeout(probeStable, 90 * 1000);
