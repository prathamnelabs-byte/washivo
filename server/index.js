'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { handle, expireStaleBookings } = require('./api');
const { all, get } = require('./db');
const { notify } = require('./lib');

const PORT = Number(process.env.PORT) || 4173;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req, res, pathname) {
  let file = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return false;
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(file).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(parsed.pathname);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    return res.end();
  }

  if (pathname.startsWith('/api/')) {
    try {
      const matched = await handle(req, res, parsed);
      if (!matched) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
      }
    } catch (e) {
      if (!res.writableEnded) {
        res.writeHead(e.status || 500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message || 'Server error' }));
      }
    }
    return;
  }

  // ---- security headers on every response ----
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",          // the UI is plain HTML with inline handlers
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",                          // fetch + SSE only to this origin
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; '));
  if (String(req.headers['x-forwarded-proto'] || '').includes('https')) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // Google Search Console verification (meta token or uploaded html file)
  if (require('./google-verify')(req, res, pathname) !== false) return;

  // crawler files, built for whichever host is serving (absolute URLs are required)
  if (pathname === '/sitemap.xml' || pathname === '/robots.txt') {
    const host = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost:4173').split(',')[0].trim();
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
    const proto = local ? 'http' : ((req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim());
    const base = `${proto}://${host}`;
    const day = new Date().toISOString().slice(0, 10);
    if (pathname === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
      return res.end(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\nDisallow: /centre\n\nSitemap: ${base}/sitemap.xml\n`);
    }
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${base}/</loc><lastmod>${day}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>
  <url><loc>${base}/join</loc><lastmod>${day}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>
  <url><loc>${base}/owner</loc><lastmod>${day}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>
</urlset>`);
  }

  // SPA routes
  const routes = {
    '/': '/app/customer/index.html',
    '/centre': '/app/centre/index.html',
    '/dash': '/app/centre/dash.html',
    '/admin': '/app/admin/index.html',
    '/receipt': '/app/customer/index.html',
  };
  if (routes[pathname]) return serveStatic(req, res, routes[pathname]);
  if (serveStatic(req, res, pathname)) return;
  // unknown path -> customer app (SPA fallback)
  if (!path.extname(pathname)) return serveStatic(req, res, '/app/customer/index.html');
  res.writeHead(404); res.end('Not found');
});

require('./seed').ensureSeed();
try { require('./seal-secrets').run(); } catch (e) { console.error('[security] seal migration failed', e.message); }

/* keep the assistant's model warm (no-op when no LLM is configured) */
try {
  const Assistant = require('./assistant');
  setTimeout(() => Assistant.warm().catch(() => {}), 3000);
  setInterval(() => Assistant.warm().catch(() => {}), 4 * 60 * 1000).unref();
} catch {}
try { expireStaleBookings(); sendDueReminders(); } catch (e) { console.error('boot sweep', e); }
setInterval(() => {
  try { expireStaleBookings(); sendDueReminders(); } catch (e) { console.error('sweep', e); }
}, 60000).unref();

/* Booking reminders (1h before slot) + delay notices (only when a car waits past its slot).
   Slot times are IST wall-clock, so the window must be computed on IST too — not UTC. */
function sendDueReminders() {
  const nowTs = Date.now();
  const istFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const istNow = (t) => istFmt.format(new Date(t)).replace(' ', 'T'); // 'YYYY-MM-DDTHH:MM' in IST
  const soon = all(
    `SELECT b.*, c.name AS centre_name, v.reg_no FROM bookings b
     JOIN centres c ON c.id=b.centre_id JOIN vehicles v ON v.id=b.vehicle_id
     WHERE b.status='confirmed' AND b.date || 'T' || b.slot_start <= ?
       AND b.date || 'T' || b.slot_start > ?`,
    istNow(nowTs + 3600000), istNow(nowTs - 60000));
  for (const b of soon) {
    const key = 'remind_' + b.id;
    const seen = get('SELECT id FROM notifications WHERE user_id=? AND data LIKE ?', b.user_id, '%\"' + key + '\"%');
    if (seen) continue;
    notify(b.user_id, 'booking', 'Wash in 1 hour',
      `${b.reg_no} · ${b.centre_name} at ${b.slot_start}. Head over — your bay is reserved.`,
      { booking_id: b.id, tag: key });
  }
  // delays: confirmed cars whose slot started >15 min ago but still queued
  const late = all(
    `SELECT b.*, c.name AS centre_name, v.reg_no FROM bookings b
     JOIN centres c ON c.id=b.centre_id JOIN vehicles v ON v.id=b.vehicle_id
     WHERE b.status='confirmed' AND b.stage='queued'
       AND datetime(b.date || ' ' || b.slot_start, '+15 minutes') < datetime('now', 'localtime')`);
  for (const b of late) {
    const key = 'delay_' + b.id;
    const seen = get('SELECT id FROM notifications WHERE user_id=? AND data LIKE ?', b.user_id, '%\"' + key + '\"%');
    if (seen) continue;
    notify(b.user_id, 'wash', 'Running late',
      `${b.reg_no} at ${b.centre_name} is still queued (was due ${b.slot_start}). Expected start in ~${Math.max(5, Math.round((nowTs - Date.parse(b.date + 'T' + b.slot_start + ':00+05:30')) / 60000))} min. Track it live in the app.`,
      { booking_id: b.id, tag: key });
  }
}

server.listen(PORT, process.env.HOST || '0.0.0.0', () => {
  const P = require('./payments');
  console.log(`
  ┌──────────────────────────────────────────────┐
  │  Washivo server running                      │
  │  Customer app   http://localhost:${PORT}/      │
  │  Centre dashboard  http://localhost:${PORT}/centre │
  │  Admin dashboard   http://localhost:${PORT}/admin  │
  │  Payments: ${P.providerName}${P.LIVE ? ' (LIVE keys)' : ' (sandbox)'}${' '.repeat(Math.max(0, 18 - P.providerName.length))}│
  └──────────────────────────────────────────────┘`);
});
