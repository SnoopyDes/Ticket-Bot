// D1 batches are atomic. Bot imports run outside this context.
export async function audited(db, user, statement) {
  const [, result] = await db.batch([
    db.prepare('INSERT INTO audit_context(id,actor,actor_id) VALUES(1,?,?)').bind(user.username,user.id),
    statement,
    db.prepare('DELETE FROM audit_context WHERE id=1')
  ]);
  return result.results[0];
}

export async function history(db, url) {
  const cursor = Number(url.searchParams.get('before'));
  const { results } = await db.prepare('SELECT * FROM dashboard_audit WHERE id < ? ORDER BY id DESC LIMIT 50')
    .bind(Number.isSafeInteger(cursor) && cursor > 0 ? cursor : Number.MAX_SAFE_INTEGER).all();
  return results;
}
