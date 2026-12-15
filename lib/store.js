import { audited } from './audit.js';
import { DashboardError, validateRule } from './rules.js';

const columns = 'id, keyword, response, match_type AS matchType, active';
const selectRules = `SELECT ${columns} FROM rules WHERE guild_id = ? ORDER BY rowid`;
const asRule = row => ({ ...row, active: Boolean(row.active) });
const missing = () => new DashboardError(404, 'Kata kunci tidak ditemukan.');
const duplicate = () => new DashboardError(409, 'Kata kunci tersebut sudah terdaftar.');

export async function guildRules(db, guild, method, id, input, search, user) {
  const ready = await db.prepare('SELECT initialized FROM rule_sets WHERE guild_id = ?').bind(guild).first();
  if (!ready?.initialized) throw new DashboardError(409, 'Menunggu impor pertama dari bot.');
  if (!id && method === 'GET') {
    const { results } = await db.prepare(selectRules).bind(guild).all();
    return results.map(asRule).filter(r => !search || [r.keyword, r.response].some(v => v.toLowerCase().includes(search)));
  }
  if (id && method === 'DELETE') {
    const row = await audited(db, user, db.prepare('DELETE FROM rules WHERE guild_id = ? AND id = ? RETURNING id').bind(guild, id));
    if (!row) throw missing();
    return null;
  }
  if (id && method === 'PATCH') {
    if (typeof input?.active !== 'boolean') throw new DashboardError(400, 'Status tidak valid.');
    const row = await audited(db, user, db.prepare(`UPDATE rules SET active = ? WHERE guild_id = ? AND id = ? RETURNING ${columns}`)
      .bind(Number(input.active), guild, id));
    if (!row) throw missing();
    return asRule(row);
  }
  if ((!id && method === 'POST') || (id && method === 'PUT')) {
    const rule = validateRule(input);
    const values = [rule.keyword, rule.keyword.toLowerCase(), rule.response, rule.matchType, Number(rule.active)];
    if (!id) {
      const row = await audited(db, user, db.prepare(`INSERT INTO rules(keyword,keyword_fold,response,match_type,active,guild_id,id)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(guild_id,keyword_fold) DO NOTHING RETURNING ${columns}`)
        .bind(...values, guild, crypto.randomUUID()));
      if (!row) throw duplicate();
      return asRule(row);
    }
    const row = await audited(db, user, db.prepare(`UPDATE OR IGNORE rules SET keyword=?, keyword_fold=?, response=?, match_type=?, active=?
      WHERE guild_id=? AND id=? RETURNING ${columns}`).bind(...values, guild, id));
    if (row) return asRule(row);
    const exists = await db.prepare('SELECT id FROM rules WHERE guild_id=? AND id=?').bind(guild, id).first();
    throw exists ? duplicate() : missing();
  }
  throw new DashboardError(405, 'Metode tidak tersedia.');
}

const membershipVersions = `SELECT member.value ->> '$.id' AS id, s.version
  FROM json_each(?) member LEFT JOIN rule_sets s
  ON s.guild_id = member.value ->> '$.id' AND s.initialized = 1`;

export async function heartbeat(db, report) {
  if (!Array.isArray(report?.guilds) || typeof report.tag !== 'string' || !Number.isFinite(report.ping) ||
      typeof report.responderEnabled !== 'boolean' || report.guilds.some(g =>
        typeof g?.id !== 'string' || !/^\d{1,20}$/.test(g.id) || typeof g.name !== 'string' ||
        !(g.version === null || typeof g.version === 'string'))) {
    throw new DashboardError(400, 'Laporan bot tidak valid.');
  }
  const [, versions] = await db.batch([
    db.prepare('INSERT OR REPLACE INTO bot_status(id,report,seen_at) VALUES(1,?,?)').bind(JSON.stringify(report), Date.now()),
    db.prepare(membershipVersions).bind(JSON.stringify(report.guilds))
  ]);
  const applied = new Map(report.guilds.map(g => [g.id, g.version]));
  return { changes: versions.results.filter(g => !g.version || applied.get(g.id) !== g.version) };
}

export async function getStatus(db) {
  const status = await db.prepare('SELECT report, seen_at FROM bot_status WHERE id=1').first();
  if (!status) return { online: false, responderEnabled: true, guilds: [], lastSeen: null };
  const report = JSON.parse(status.report);
  const { results } = await db.prepare(membershipVersions).bind(JSON.stringify(report.guilds)).all();
  const versions = new Map(results.map(row => [row.id, row.version]));
  const guilds = report.guilds.map(({ id, name, version }) => ({
    id, name, synced: Boolean(version && version === versions.get(id))
  }));
  return { ...report, guilds, online: Date.now() - status.seen_at < 60_000, lastSeen: status.seen_at };
}

export async function snapshot(db, guild, seed) {
  const statements = [];
  if (seed !== undefined) {
    if (!Array.isArray(seed)) throw new DashboardError(400, 'Daftar impor tidak valid.');
    statements.push(db.prepare('INSERT OR IGNORE INTO rule_sets(guild_id) VALUES(?)').bind(guild));
    // Batch atomically. A retry after a lost response cannot overwrite later admin edits.
    for (let i = 0; i < seed.length; i += 100) {
      const chunk = seed.slice(i, i + 100).map(r => {
        if (typeof r?.id !== 'string' || !/^[\w-]+$/.test(r.id)) throw new DashboardError(400, 'ID kata kunci tidak valid.');
        const rule = validateRule(r);
        return { ...rule, id: r.id, fold: rule.keyword.toLowerCase() };
      });
      statements.push(db.prepare(`INSERT INTO rules(guild_id,id,keyword,keyword_fold,response,match_type,active)
        SELECT ?, value->>'$.id', value->>'$.keyword', value->>'$.fold', value->>'$.response',
          value->>'$.matchType', value->>'$.active' FROM json_each(?)
        WHERE EXISTS (SELECT 1 FROM rule_sets WHERE guild_id=? AND initialized=0)`)
        .bind(guild, JSON.stringify(chunk), guild));
    }
    statements.push(db.prepare('UPDATE rule_sets SET initialized=1 WHERE guild_id=? AND initialized=0').bind(guild));
  }
  statements.push(db.prepare('SELECT version FROM rule_sets WHERE guild_id=? AND initialized=1').bind(guild),
    db.prepare(selectRules).bind(guild));
  const [meta, rows] = (await db.batch(statements)).slice(-2);
  if (!meta.results.length) throw new DashboardError(409, 'Server belum diinisialisasi.');
  return { version: meta.results[0].version, rules: rows.results.map(asRule) };
}
