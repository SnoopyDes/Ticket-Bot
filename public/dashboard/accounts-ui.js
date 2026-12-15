const date = value => value ? new Date(value).toLocaleString('id-ID') : 'Belum pernah';

function describe(json) {
  if (!json) return '—';
  const v = JSON.parse(json);
  const text = v.username ?? (v.keyword + ' → ' + v.response + ' · ' + v.match_type);
  return text + (v.active ? ' · Aktif' : ' · Nonaktif');
}

export function mount(api, action, user) {
  const root = document.createElement('div');
  document.getElementById('manager').prepend(root);
  const identity = document.createElement('strong');
  identity.textContent = user.username + ' · ' + user.role;
  const nav = document.createElement('div');
  nav.className = 'toolbar';
  nav.append(identity);
  root.append(nav, document.createElement('br'));
  const dialog = document.createElement('dialog');
  const panel = document.createElement('section');
  let revision = 0;
  function close() {
    revision++;
    panel.replaceChildren();
    panel.hidden = true;
  }
  if (user.role === 'Owner') {
    nav.append(action('Akun Admin', () => show(false)), action('Log aktivitas', () => show(true)));
    panel.className = 'panel';
    panel.hidden = true;
    root.append(panel, dialog);
  }

  function edit(account) {
    dialog.innerHTML = `<h2></h2><form>
      <label>Username<input name="username" required minlength="3" maxlength="40" autocomplete="off"></label>
      <label>Password baru<input name="password" type="password" minlength="12" maxlength="256" autocomplete="new-password"></label>
      <p class="hint"></p>
      <label class="check"><input name="active" type="checkbox"> Aktif</label>
      <p role="alert"></p>
      <div class="actions"><button type="button">Batal</button><button class="primary">Simpan</button></div>
    </form>`;
    const form = dialog.querySelector('form');
    dialog.querySelector('h2').textContent = account ? 'Edit Admin' : 'Tambah Admin';
    form.querySelector('.hint').textContent = account
      ? 'Kosongkan untuk mempertahankan password. Menyimpan perubahan akan mengakhiri sesi Admin.'
      : 'Gunakan minimal 12 karakter.';
    form.elements.username.value = account?.username ?? '';
    form.elements.active.checked = account ? Boolean(account.active) : true;
    form.elements.password.required = !account;
    form.querySelector('button').onclick = () => dialog.close();
    form.onsubmit = async event => {
      event.preventDefault();
      const save = form.querySelector('.primary');
      save.disabled = true;
      try {
        await api(account ? 'accounts/' + account.id : 'accounts', account ? 'PUT' : 'POST', {
          username:form.elements.username.value.trim(), password:form.elements.password.value,
          active:form.elements.active.checked
        });
        dialog.close();
        if (root.isConnected) await show(false);
      } catch (error) { form.querySelector('[role=alert]').textContent = error.message; }
      finally { save.disabled = false; }
    };
    dialog.showModal();
  }

  async function show(log, before) {
    const current = ++revision;
    panel.hidden = false;
    panel.innerHTML = `<div class="toolbar"><h2></h2></div><p role="status">Memuat…</p>
      <div class="scroll"><table><thead></thead><tbody></tbody></table></div>`;
    const bar = panel.querySelector('.toolbar');
    bar.firstChild.textContent = log ? 'Log aktivitas' : 'Akun Admin';
    if (!log) bar.append(action('Tambah Admin', () => edit()));
    bar.append(action('Tutup', close));
    const note = panel.querySelector('p');
    const table = panel.querySelector('table');
    const head = table.tHead.insertRow();
    for (const label of log ? ['Waktu','Pelaku','Aktivitas','ID server','Sebelum','Sesudah']
      : ['Username','Status','Dibuat oleh','Login terakhir','Aksi']) {
      const th = document.createElement('th');
      th.textContent = label;
      head.append(th);
    }
    try {
      const { data } = await api(log ? 'audit' + (before ? '?before=' + before : '') : 'accounts');
      if (current !== revision) return;
      note.textContent = data.length ? '' : 'Belum ada data.';
      for (const item of data) {
        const row = table.tBodies[0].insertRow();
        const values = log
          ? [date(item.at),item.actor,item.action,item.guild_id ?? '—',describe(item.before_json),describe(item.after_json)]
          : [item.username,item.active ? 'Aktif' : 'Nonaktif',item.created_by,date(item.last_login)];
        for (const value of values) row.insertCell().textContent = value;
        if (!log) row.insertCell().append(action('Edit', () => edit(item)), action('Hapus', async button => {
          if (!confirm('Hapus akun ' + item.username + ' dan akhiri semua sesinya?')) return;
          button.disabled = true;
          try {
            await api('accounts/' + item.id,'DELETE');
            if (current === revision) await show(false);
          } catch (error) { note.textContent = error.message; button.disabled = false; }
        }));
      }
      if (log && data.length === 50) panel.append(action('Lebih lama', () => show(true,data.at(-1).id)));
    } catch (error) { note.textContent = error.message; }
  }
  return () => { close(); dialog.close(); root.remove(); };
}
