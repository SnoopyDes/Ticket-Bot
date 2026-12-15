import { DashboardError } from './rules.js';
import { audited } from './audit.js';

async function derive(password, salt) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', bytes.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name:'PBKDF2', hash:'SHA-256', salt:bytes.encode(salt), iterations:100000
  }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}

export async function authenticate(env, input, matches) {
  const { username, password } = input ?? {};
  if (typeof username !== 'string' || typeof password !== 'string') return null;
  if (username.toLowerCase() === env.ADMIN_USERNAME.toLowerCase()) {
    return await matches(password, env.ADMIN_PASSWORD) ? {id:null,username:env.ADMIN_USERNAME} : null;
  }
  const row = await env.DB.prepare('SELECT * FROM dashboard_accounts WHERE username=? AND active=1').bind(username).first();
  if (!row || !await matches(await derive(password,row.salt),row.password_hash)) return null;
  return row;
}

export async function startSession(db, user, hash, expires, address) {
  const statements = [db.prepare('DELETE FROM login_attempts WHERE address=?').bind(address)];
  if (user.id) statements.push(db.prepare('UPDATE dashboard_accounts SET last_login=? WHERE id=?').bind(Date.now(),user.id));
  // Recheck credentials in the transaction in case the owner just reset them.
  const [,session] = await db.batch([
    db.prepare('DELETE FROM dashboard_sessions WHERE expires<=?').bind(Date.now()),
    db.prepare(`INSERT INTO dashboard_sessions(token_hash,expires,account_id)
      SELECT ?,?,? WHERE ? IS NULL OR EXISTS(SELECT 1 FROM dashboard_accounts
      WHERE id=? AND active=1 AND password_hash=? AND username=?) RETURNING expires`)
      .bind(hash,expires,user.id,user.id,user.id,user.password_hash ?? null,user.username),
    ...statements,
    db.prepare(`INSERT INTO dashboard_audit(actor,actor_id,action)
      SELECT ?,?,'Masuk' WHERE EXISTS(SELECT 1 FROM dashboard_sessions WHERE token_hash=?)`).bind(user.username,user.id,hash)
  ]);
  if (!session.results.length) throw new DashboardError(401,'Silakan masuk lagi.');
}

export async function currentUser(env, hash) {
  const row = await env.DB.prepare(`SELECT s.account_id AS id,a.username FROM dashboard_sessions s
    LEFT JOIN dashboard_accounts a ON a.id=s.account_id
    WHERE s.token_hash=? AND s.expires>? AND (s.account_id IS NULL OR a.active=1)`).bind(hash,Date.now()).first();
  if (!row) return null;
  return row.id ? {...row,role:'Admin'} : {id:null,username:env.ADMIN_USERNAME,role:'Owner'};
}

export async function accounts(db, owner, method, id, input) {
  if (!id && method==='GET') {
    return (await db.prepare('SELECT id,username,active,created_by,last_login FROM dashboard_accounts ORDER BY username').all()).results;
  }
  if (id && method==='DELETE') {
    const row = await audited(db,owner,db.prepare('DELETE FROM dashboard_accounts WHERE id=? RETURNING id').bind(id));
    if (!row) throw new DashboardError(404,'Akun tidak ditemukan.');
    return row;
  }
  if (method !== (id ? 'PUT' : 'POST')) throw new DashboardError(405,'Metode tidak tersedia.');
  const { username, password='', active=true } = input ?? {};
  if (typeof username !== 'string' || !/^[a-zA-Z0-9_.-]{3,40}$/.test(username) ||
      username.toLowerCase()===owner.username.toLowerCase() || typeof active !== 'boolean')
    throw new DashboardError(400,'Gunakan username unik 3–40 karakter (huruf, angka, titik, garis bawah atau tanda hubung).');
  if (typeof password !== 'string' || ((!id || password) && (password.length<12 || password.length>256)))
    throw new DashboardError(400,'Password harus 12–256 karakter.');
  const salt = password ? crypto.randomUUID() : null;
  const hash = password ? await derive(password,salt) : null;
  const statement = id
    ? db.prepare(`UPDATE OR IGNORE dashboard_accounts SET username=?,active=?,salt=coalesce(?,salt),
        password_hash=coalesce(?,password_hash) WHERE id=? RETURNING id`).bind(username,Number(active),salt,hash,id)
    : db.prepare(`INSERT OR IGNORE INTO dashboard_accounts(id,username,salt,password_hash,active,created_by)
        VALUES(?,?,?,?,?,?) RETURNING id`).bind(crypto.randomUUID(),username,salt,hash,Number(active),owner.username);
  const row = await audited(db,owner,statement);
  if (!row) throw new DashboardError(409,'Username sudah dipakai atau akun tidak ditemukan.');
  return row;
}
