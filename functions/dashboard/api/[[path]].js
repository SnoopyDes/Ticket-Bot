import { accounts, authenticate, currentUser, startSession } from '../../../lib/accounts.js';
import { history } from '../../../lib/audit.js';
import { DashboardError } from '../../../lib/rules.js';
import { getStatus, guildRules, heartbeat, snapshot } from '../../../lib/store.js';

const root = '/dashboard/api/';
const cookie = '; Path=/dashboard; HttpOnly; Secure; SameSite=Strict';
const sessionSeconds = 12 * 60 * 60;
const json = (data, status = 200, headers = {}) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store', ...headers }
});

async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

async function matches(value, secret) {
  if (!secret || typeof value !== 'string') return false;
  const [a, b] = await Promise.all([digest(value), digest(secret)]);
  return a === b;
}

async function read(request, limit = 32 * 1024) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    throw new DashboardError(415, 'Kirim data JSON.');
  }
  const stream = request.body?.getReader();
  if (!stream) throw new DashboardError(400, 'Data JSON diperlukan.');
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  while (true) {
    const { value, done } = await stream.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await stream.cancel();
      throw new DashboardError(413, 'Permintaan terlalu besar.');
    }
    text += decoder.decode(value, { stream: true });
  }
  try { return JSON.parse(text + decoder.decode()); }
  catch { throw new DashboardError(400, 'Data JSON tidak valid.'); }
}

async function login(request, env) {
  const db = env.DB;
  const input = await read(request);
  const address = request.headers.get('CF-Connecting-IP') || 'local';
  const now = Date.now();
  const [, , attempts] = await db.batch([
    db.prepare('DELETE FROM login_attempts WHERE expires<=?').bind(now),
    db.prepare('DELETE FROM admin_sessions WHERE expires<=?').bind(now),
    db.prepare(`INSERT INTO login_attempts(address,count,expires) VALUES(?,1,?)
      ON CONFLICT(address) DO UPDATE SET count=count+1 RETURNING count`).bind(address, now + 60_000)
  ]);
  if (attempts.results[0].count > 10) throw new DashboardError(429, 'Coba lagi dalam satu menit.');
  const user = await authenticate(env, input, matches);
  if (!user) throw new DashboardError(401, 'Username atau password salah.');
  const token = crypto.randomUUID() + crypto.randomUUID();
  await startSession(db, user, await digest(token), now + sessionSeconds * 1000, address);
  return json({ success: true }, 200, { 'Set-Cookie': 'valoriaticket_dashboard=' + token + cookie + '; Max-Age=' + sessionSeconds });
}

export async function onRequest({ request, env }) {
  try {
    if (!env.DB) throw new DashboardError(503, 'Binding D1 DB belum dikonfigurasi.');
    const url = new URL(request.url);
    const path = url.pathname.slice(root.length);
    const method = request.method;
    if (path === 'sync' || path.startsWith('sync/')) {
      const bearer = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
      if (!await matches(bearer, env.BOT_SYNC_TOKEN)) throw new DashboardError(401, 'Token sinkronisasi ditolak.');
      if (method === 'POST' && path === 'sync') return json(await heartbeat(env.DB, await read(request, 2 * 1024 * 1024)));
      const match = /^sync\/guilds\/(\d{1,20})$/.exec(path);
      if (match && (method === 'GET' || method === 'PUT')) {
        const seed = method === 'PUT' ? await read(request, 32 * 1024 * 1024) : undefined;
        return json(await snapshot(env.DB, match[1], seed));
      }
      throw new DashboardError(404, 'Rute sinkronisasi tidak ditemukan.');
    }

    if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD) throw new DashboardError(503, 'Secret login admin belum dikonfigurasi.');
    if (method !== 'GET' && request.headers.get('x-dashboard-request') !== '1') {
      throw new DashboardError(403, 'Permintaan dashboard tidak valid.');
    }
    if (method === 'POST' && path === 'login') return await login(request, env);
    const token = request.headers.get('cookie')?.match(/(?:^|;\s*)valoriaticket_dashboard=([\w-]+)(?:;|$)/)?.[1];
    const hash = token && await digest(token);
    const user = hash && await currentUser(env, hash);
    if (!user) {
      throw new DashboardError(401, 'Silakan masuk ke dashboard.');
    }
    if (method === 'POST' && path === 'logout') {
      await env.DB.prepare('DELETE FROM dashboard_sessions WHERE token_hash=?').bind(hash).run();
      return json({ success: true }, 200, { 'Set-Cookie': 'valoriaticket_dashboard=' + cookie + '; Max-Age=0' });
    }
    if (method === 'GET' && path === 'status') return json({ ...await getStatus(env.DB), user });
    const account = /^accounts(?:\/([a-f0-9-]+))?$/.exec(path);
    if (account || path === 'audit') {
      if (user.role !== 'Owner') throw new DashboardError(403, 'Khusus Owner.');
      if (account) {
        const input = ['POST', 'PUT'].includes(method) ? await read(request) : null;
        return json({ data: await accounts(env.DB, user, method, account[1], input) });
      }
      if (method !== 'GET') throw new DashboardError(405, 'Metode tidak tersedia.');
      return json({ data: await history(env.DB, url) });
    }
    const route = /^guilds\/(\d{1,20})\/triggers(?:\/([\w-]+))?$/.exec(path);
    if (!route || !await env.DB.prepare(`SELECT 1 FROM bot_status,json_each(report,'$.guilds') g
      WHERE g.value->>'$.id'=? LIMIT 1`).bind(route[1]).first()) throw new DashboardError(404, 'Server tidak ditemukan.');
    const body = ['POST', 'PUT', 'PATCH'].includes(method) ? await read(request) : null;
    const search = (url.searchParams.get('search') || '').trim().toLowerCase();
    const data = await guildRules(env.DB, route[1], method, route[2], body, search, user);
    return json({ data }, method === 'POST' ? 201 : 200);
  } catch (error) {
    if (error instanceof DashboardError) return json({ error: error.message }, error.status);
    console.error('Dashboard D1 request failed:', error.name);
    return json({ error: 'Periksa koneksi D1 dan pastikan schema.sql sudah dijalankan.' }, 500);
  }
}
