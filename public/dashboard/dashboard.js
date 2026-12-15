const $ = id => document.getElementById(id);
const modes = { contains: 'Mengandung', exact: 'Sama persis', starts_with: 'Diawali', whole_word: 'Kata utuh' };
let rules = [];
let editingId;
let revision = 0;
let authRevision = 0;
let guildKey;
let botStatus;
let removeAccounts;

function showSyncState() {
  const guild = botStatus?.guilds.find(g => g.id === $('guild').value);
  let text = '';
  if (botStatus?.lastSeen) {
    text = 'Kontak terakhir ' + new Date(botStatus.lastSeen).toLocaleString('id-ID');
    if (guild) text += guild.synced ? ' · Aturan sudah diterapkan' : ' · Menunggu bot menerapkan aturan';
  } else if (botStatus?.lastSeen === null) text = 'Menunggu koneksi pertama dari Yupra.';
  $('syncState').textContent = text;
}

function markPending(id) {
  const guild = botStatus?.guilds.find(g => g.id === id);
  if (guild) guild.synced = false;
  showSyncState();
}

function showLogin() {
  removeAccounts?.();
  removeAccounts = undefined;
  authRevision++;
  revision++;
  guildKey = undefined;
  botStatus = undefined;
  rules = [];
  $('rows').replaceChildren();
  $('guild').replaceChildren();
  $('editor').close();
  $('manager').hidden = $('logout').hidden = true;
  $('login').hidden = false;
}

async function api(path, method = 'GET', body) {
  const currentAuth = authRevision;
  const res = await fetch('/dashboard/api/' + path, {
    method, headers: { 'Content-Type': 'application/json', 'X-Dashboard-Request': '1' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (res.status === 401 && path !== 'login' && currentAuth === authRevision) showLogin();
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Permintaan gagal.');
  return data;
}

function action(text, fn) {
  const button = document.createElement('button');
  button.textContent = text;
  button.addEventListener('click', () => fn(button));
  return button;
}

function render() {
  const query = $('search').value.trim().toLowerCase();
  const visible = rules.filter(rule => [rule.keyword, rule.response].some(value => value.toLowerCase().includes(query)));
  $('total').textContent = rules.length;
  $('active').textContent = rules.filter(rule => rule.active).length;
  $('inactive').textContent = rules.length - Number($('active').textContent);
  $('empty').textContent = visible.length ? '' : query && rules.length ? 'Tidak ada hasil pencarian.' : 'Belum ada kata kunci di server ini.';
  $('rows').replaceChildren();
  for (const rule of visible) {
    const row = $('rows').insertRow();
    for (const value of [rule.keyword, rule.response, modes[rule.matchType]]) row.insertCell().textContent = value;
    const toggle = action(rule.active ? 'Aktif' : 'Nonaktif', button => change(rule, 'PATCH', button));
    toggle.classList.toggle('on', rule.active);
    toggle.setAttribute('aria-label', (rule.active ? 'Nonaktifkan ' : 'Aktifkan ') + rule.keyword);
    row.insertCell().append(toggle);
    row.insertCell().append(action('Edit', () => openEditor(rule)), action('Hapus', button => change(rule, 'DELETE', button)));
  }
}

function rulePath(guild, id) {
  return 'guilds/' + encodeURIComponent(guild) + '/triggers' + (id ? '/' + encodeURIComponent(id) : '');
}

async function load() {
  const current = ++revision;
  const guild = $('guild').value;
  $('add').disabled = true;
  rules = [];
  render();
  $('empty').textContent = guild ? 'Memuat kata kunci…' : 'Bot belum terhubung ke server Discord.';
  if (!guild) return;
  try {
    const { data } = await api(rulePath(guild));
    if (current !== revision) return;
    rules = data;
    render();
    $('add').disabled = false;
  } catch (error) {
    if (current === revision) {
      $('empty').textContent = error.message + ' ';
      $('empty').append(action('Coba lagi', load));
    }
  }
}

async function status() {
  const current = authRevision;
  const data = await api('status');
  if (current !== authRevision) return;
  if (JSON.stringify(data.user) !== JSON.stringify(botStatus?.user)) {
    const { mount } = await import('./accounts-ui.js');
    if (current !== authRevision) return;
    removeAccounts?.();
    removeAccounts = data.user ? mount(api, action, data.user) : undefined;
  }
  botStatus = data;
  $('login').hidden = true;
  $('manager').hidden = $('logout').hidden = false;
  $('status').textContent = (data.online ? data.tag + ' online · ' + data.guilds.length + ' server · ' + data.ping + ' ms' : 'Bot offline')
    + (data.responderEnabled ? '' : ' · Auto-responder dinonaktifkan di konfigurasi');
  const key = JSON.stringify(data.guilds);
  if (key !== guildKey) {
    const selected = $('guild').value;
    guildKey = key;
    $('guild').replaceChildren(...data.guilds.map(g => new Option(g.name, g.id)));
    if (data.guilds.some(g => g.id === selected)) $('guild').value = selected;
    if (selected !== $('guild').value || !selected || $('add').disabled) {
      $('editor').close();
      await load();
    }
  }
  showSyncState();
}

function openEditor(rule) {
  const form = $('ruleForm');
  form.reset();
  editingId = rule?.id;
  $('editorTitle').textContent = rule ? 'Edit kata kunci' : 'Tambah kata kunci';
  $('formError').textContent = '';
  if (rule) {
    for (const name of ['keyword', 'response', 'matchType']) form.elements[name].value = rule[name];
    form.elements.active.checked = rule.active;
  }
  $('editor').showModal();
}

async function change(rule, method, button) {
  if (method === 'DELETE' && !window.confirm('Hapus kata kunci “' + rule.keyword + '”?')) return;
  const guild = $('guild').value;
  button.disabled = true;
  try {
    await api(rulePath(guild, rule.id), method, method === 'PATCH' ? { active: !rule.active } : undefined);
    markPending(guild);
    if (guild === $('guild').value) {
      $('notice').textContent = method === 'DELETE' ? 'Kata kunci dihapus.' : 'Status diperbarui.';
      await load();
    }
  } catch (error) { $('notice').textContent = error.message; }
  finally { button.disabled = false; }
}

$('ruleForm').addEventListener('submit', async event => {
  event.preventDefault();
  const guild = $('guild').value;
  const form = event.currentTarget;
  const button = form.querySelector('.primary');
  button.disabled = true;
  const body = Object.fromEntries(new FormData(form));
  body.active = form.elements.active.checked;
  try {
    await api(rulePath(guild, editingId), editingId ? 'PUT' : 'POST', body);
    markPending(guild);
    $('editor').close();
    $('notice').textContent = 'Kata kunci disimpan.';
    if (guild === $('guild').value) await load();
  } catch (error) { ($('editor').open ? $('formError') : $('notice')).textContent = error.message; }
  finally { button.disabled = false; }
});

$('loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    await api('login', 'POST', Object.fromEntries(new FormData(form)));
    authRevision++;
    form.reset();
    $('notice').textContent = '';
    await status();
  } catch (error) { $('notice').textContent = error.message; }
  finally { button.disabled = false; }
});
$('logout').onclick = async () => {
  try {
    await api('logout', 'POST');
    showLogin();
    $('notice').textContent = '';
  } catch (error) { $('notice').textContent = error.message; }
};
$('add').onclick = () => openEditor();
$('cancel').onclick = () => $('editor').close();
$('guild').onchange = () => { $('search').value = ''; $('notice').textContent = ''; showSyncState(); load(); };
$('search').oninput = () => { if (!$('add').disabled) render(); };
async function refreshStatus() {
  try { await status(); }
  catch (error) { $('notice').textContent = error.message; }
}
$('notice').textContent = '';
await refreshStatus();
setInterval(() => { if ($('login').hidden) refreshStatus(); }, 15_000);
