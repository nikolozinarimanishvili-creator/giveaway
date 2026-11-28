import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scryptAsync = promisify(scrypt);
const root = path.dirname(fileURLToPath(import.meta.url));
function loadEnv() {
  if (!existsSync(path.join(root, '.env'))) return;
  for (const line of readFileSyncCompat(path.join(root, '.env')).split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
import { readFileSync as readFileSyncCompat } from 'node:fs';
loadEnv();
let { ADMIN_SALT, ADMIN_HASH, DATA_KEY, SESSION_SECRET } = process.env;
const dataDir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(root, 'data');
const dataFile = path.join(dataDir, 'submissions.enc');
const configFile = path.join(dataDir, 'admin-config.json');
let key;
let setupComplete = false;
if (ADMIN_SALT && ADMIN_HASH && DATA_KEY && SESSION_SECRET) {
  key = Buffer.from(DATA_KEY, 'hex');
  setupComplete = true;
} else {
  try {
    const saved = JSON.parse(await readFile(configFile, 'utf8'));
    ({ ADMIN_SALT, ADMIN_HASH, DATA_KEY, SESSION_SECRET } = saved);
    key = Buffer.from(DATA_KEY, 'hex');
    setupComplete = true;
  } catch (e) { if (e.code !== 'ENOENT') throw new Error('Could not read saved admin setup from persistent storage.'); }
}
if (setupComplete && (!key || key.length !== 32)) throw new Error('The saved DATA_KEY is invalid.');
let setupBusy = false;
const sessions = new Map();
const rate = new Map();
const MAX_BODY = 16_000;
let mutationQueue = Promise.resolve();

async function readEntries() {
  try {
    const packed = Buffer.from(await readFile(dataFile, 'utf8'), 'base64');
    const iv = packed.subarray(0, 12), tag = packed.subarray(12, 28), data = packed.subarray(28);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw new Error('Encrypted submission data could not be read. Check the data key and file integrity.');
  }
}
async function writeEntries(entries) {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  try { const { chmod } = await import('node:fs/promises'); await chmod(dataDir, 0o700); } catch {}
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(entries)), cipher.final()]);
  const packed = Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
  const tmp = `${dataFile}.${randomBytes(6).toString('hex')}.tmp`;
  await writeFile(tmp, packed, { mode: 0o600, flag: 'wx' });
  const { rename } = await import('node:fs/promises');
  await rename(tmp, dataFile);
  try { const { chmod } = await import('node:fs/promises'); await chmod(dataFile, 0o600); } catch {}
}
function mutateEntries(change) {
  const result = mutationQueue.then(async () => {
    const entries = await readEntries();
    const updated = await change(entries);
    if (updated.save) await writeEntries(updated.entries);
    return updated.value;
  });
  mutationQueue = result.catch(() => {});
  return result;
}
function send(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'", ...headers });
  res.end(JSON.stringify(data));
}
function cookieMap(req) { return Object.fromEntries((req.headers.cookie || '').split(';').map(x => x.trim().split('=').map(decodeURIComponent)).filter(x => x.length === 2)); }
function authenticated(req) {
  const token = cookieMap(req).giveaway_admin;
  if (!token) return false;
  const [id, sig] = token.split('.');
  if (!id || !sig) return false;
  const expected = createHmac('sha256', SESSION_SECRET).update(id).digest('hex');
  if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  const exp = sessions.get(id);
  if (!exp || exp < Date.now()) { sessions.delete(id); return false; }
  return true;
}
function limited(req, bucket, max, windowMs) {
  const ip = req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const key = `${bucket}:${ip}`;
  let item = rate.get(key);
  if (!item || item.reset < now) item = { count: 0, reset: now + windowMs };
  item.count++;
  rate.set(key, item);
  return item.count <= max;
}
function body(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; if (data.length > MAX_BODY) { reject(new Error('too_large')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { reject(new Error('invalid_json')); } });
    req.on('error', reject);
  });
}
function clean(value) { return typeof value === 'string' ? value.trim() : ''; }
function csvCell(v) { let value = String(v ?? ''); if (/^[\s]*[=+\-@]/.test(value)) value = `'${value}`; return `"${value.replaceAll('"', '""')}"`; }

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/') return serveFile(res, 'public/index.html', 'text/html; charset=utf-8');
    if (req.method === 'GET' && url.pathname === '/setup' && !setupComplete) return serveFile(res, 'public/setup.html', 'text/html; charset=utf-8');
    if (req.method === 'GET' && url.pathname === '/admin') return serveFile(res, 'public/admin.html', 'text/html; charset=utf-8');
    if (req.method === 'GET' && ['/styles.css', '/app.js', '/admin.js'].includes(url.pathname)) {
      const types = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
      return serveFile(res, `public${url.pathname}`, types[path.extname(url.pathname)]);
    }
    if (req.method === 'POST' && url.pathname === '/api/signup') {
      if (!setupComplete) return send(res, 503, { error: 'This giveaway is not ready yet.' });
      if (!limited(req, 'signup', 5, 15 * 60_000)) return send(res, 429, { error: 'Please wait before submitting again.' });
      const input = await body(req);
      const name = clean(input.name), email = clean(input.email).toLowerCase(), location = clean(input.location);
      if (name.length < 1 || name.length > 80) return send(res, 400, { error: 'Enter a display name of 1–80 characters.' });
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return send(res, 400, { error: 'Enter a valid email address.' });
      if (location.length < 2 || location.length > 100 || /[\x00-\x1f]/.test(location)) return send(res, 400, { error: 'Enter a city or location (2–100 characters).' });
      if (input.consent !== true) return send(res, 400, { error: 'Please confirm the consent notice before entering.' });
      const duplicate = await mutateEntries(entries => {
        if (entries.some(x => x.email === email)) return { value: true };
        entries.unshift({ id: randomBytes(12).toString('hex'), name, email, location, createdAt: new Date().toISOString() });
        return { entries, save: true, value: false };
      });
      if (duplicate) return send(res, 409, { error: 'That email already has an entry in this demo.' });
      return send(res, 201, { message: 'You’re in! This demo does not award a real prize.' });
    }
    if (req.method === 'POST' && url.pathname === '/api/setup') {
      if (setupComplete) return send(res, 409, { error: 'Admin setup is already complete.' });
      if (!process.env.SETUP_KEY || !limited(req, 'setup', 5, 15 * 60_000)) return send(res, 429, { error: 'Setup is unavailable or too many attempts were made.' });
      const input = await body(req);
      const submittedKey = Buffer.from(String(input.setupKey || ''));
      const expectedKey = Buffer.from(process.env.SETUP_KEY);
      const keyMatches = submittedKey.length === expectedKey.length && timingSafeEqual(submittedKey, expectedKey);
      if (!keyMatches) return send(res, 401, { error: 'Setup key is incorrect.' });
      const password = String(input.password || '');
      if (password.length < 14 || password.length > 1024) return send(res, 400, { error: 'Choose an admin password of 14–1024 characters.' });
      if (password !== String(input.confirmPassword || '')) return send(res, 400, { error: 'The passwords did not match.' });
      if (setupBusy) return send(res, 409, { error: 'Setup is already in progress.' });
      setupBusy = true;
      try {
        await mkdir(dataDir, { recursive: true, mode: 0o700 });
        try { await readFile(configFile); return send(res, 409, { error: 'Admin setup is already complete.' }); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        const salt = randomBytes(16);
        const hash = await scryptAsync(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
        const saved = { ADMIN_SALT: salt.toString('hex'), ADMIN_HASH: hash.toString('hex'), DATA_KEY: randomBytes(32).toString('hex'), SESSION_SECRET: randomBytes(48).toString('hex') };
        const temporary = `${configFile}.${randomBytes(6).toString('hex')}.tmp`;
        await writeFile(temporary, JSON.stringify(saved), { flag: 'wx', mode: 0o600 });
        const { rename } = await import('node:fs/promises');
        await rename(temporary, configFile);
        ({ ADMIN_SALT, ADMIN_HASH, DATA_KEY, SESSION_SECRET } = saved);
        key = Buffer.from(DATA_KEY, 'hex');
        setupComplete = true;
        return send(res, 201, { ok: true });
      } finally { setupBusy = false; }
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/login') {
      if (!setupComplete) return send(res, 503, { error: 'Admin setup is not complete yet. Open /setup.' });
      if (!limited(req, 'login', 8, 15 * 60_000)) return send(res, 429, { error: 'Too many login attempts. Try again later.' });
      const { password = '' } = await body(req);
      const candidate = await scryptAsync(password, Buffer.from(ADMIN_SALT, 'hex'), 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
      const expected = Buffer.from(ADMIN_HASH, 'hex');
      const valid = candidate.length === expected.length && timingSafeEqual(candidate, expected);
      if (!valid) return send(res, 401, { error: 'Incorrect password.' });
      const id = randomBytes(32).toString('hex');
      sessions.set(id, Date.now() + 8 * 60 * 60_000);
      const sig = createHmac('sha256', SESSION_SECRET).update(id).digest('hex');
      return send(res, 200, { ok: true }, { 'Set-Cookie': `giveaway_admin=${id}.${sig}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.NODE_ENV === 'production' ? '; Secure' : ''}` });
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/logout') {
      const token = cookieMap(req).giveaway_admin || '';
      sessions.delete(token.split('.')[0]);
      return send(res, 200, { ok: true }, { 'Set-Cookie': 'giveaway_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
    }
    if (url.pathname.startsWith('/api/admin/')) {
      if (!authenticated(req)) return send(res, 401, { error: 'Please sign in.' });
      if (req.method === 'GET' && url.pathname === '/api/admin/submissions') {
        const entries = await readEntries();
        const q = clean(url.searchParams.get('q') || '').toLowerCase();
        const filtered = entries.filter(x => !q || [x.name, x.email, x.location].some(v => v.toLowerCase().includes(q)));
        if (url.searchParams.get('format') === 'csv') {
          const csv = ['Display name,Email,City / location,Submitted at', ...filtered.map(x => [x.name, x.email, x.location, x.createdAt].map(csvCell).join(','))].join('\r\n');
          res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="giveaway-demo-entries.csv"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
          return res.end(csv);
        }
        return send(res, 200, { entries: filtered, total: entries.length });
      }
      if (req.method === 'DELETE' && url.pathname.startsWith('/api/admin/submissions/')) {
        const id = url.pathname.split('/').pop();
        const removed = await mutateEntries(entries => {
          const next = entries.filter(x => x.id !== id);
          if (next.length === entries.length) return { value: false };
          return { entries: next, save: true, value: true };
        });
        if (!removed) return send(res, 404, { error: 'Entry not found.' });
        return send(res, 200, { ok: true });
      }
    }
    return send(res, 404, { error: 'Not found.' });
  } catch (e) {
    if (!res.headersSent && !res.destroyed) send(res, e.message === 'too_large' ? 413 : 400, { error: e.message === 'too_large' ? 'Request is too large.' : 'Could not process that request.' });
  }
});
async function serveFile(res, relative, type) {
  try { const content = await readFile(path.join(root, relative)); res.writeHead(200, { 'Content-Type': type, 'Cache-Control': relative.endsWith('.html') ? 'no-cache' : 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" }); res.end(content); }
  catch { send(res, 404, { error: 'Not found.' }); }
}
const port = Number(process.env.PORT || 3000);
server.listen(port, '0.0.0.0', () => console.log(`Giveaway demo listening on http://localhost:${port}`));
setInterval(() => { const now = Date.now(); for (const [k,v] of sessions) if (v < now) sessions.delete(k); for (const [k,v] of rate) if (v.reset < now) rate.delete(k); }, 60_000).unref();
