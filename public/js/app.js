import { api, getPasskey, isStandalone, passkeyErrorMessage, passkeysSupported } from './passkey.js';

const $ = (id) => document.getElementById(id);
const views = ['loading-view', 'login-view', 'home-view'];

function show(view) {
  for (const v of views) $(v).hidden = v !== view;
}

function setMessage(text, kind = 'error') {
  const el = $('message');
  el.textContent = text || '';
  el.dataset.kind = kind;
  el.hidden = !text;
}

const formatDate = (unix) =>
  new Date(unix * 1000).toLocaleDateString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric' });

async function refresh() {
  try {
    const me = await api('/api/me');
    $('user-name').textContent = me.user.name;
    $('user-email').textContent = me.user.email;
    $('expires').textContent = formatDate(me.session.expiresAt);
    show('home-view');
  } catch (e) {
    if (e.status === 401) show('login-view');
    else {
      show('login-view');
      setMessage(e.message);
    }
  }
}

async function login() {
  setMessage('');
  if (!passkeysSupported()) return setMessage('這個瀏覽器不支援 Face ID 登入。');
  const btn = $('login-btn');
  btn.disabled = true;
  try {
    const options = await api('/api/login/options', { method: 'POST' });
    const credential = await getPasskey(options);
    await api('/api/login/verify', { method: 'POST', body: credential });
    await refresh();
  } catch (e) {
    setMessage(e instanceof DOMException ? passkeyErrorMessage(e, 'login') : e.message);
  } finally {
    btn.disabled = false;
  }
}

async function logout(all) {
  setMessage('');
  if (all && !confirm('確定要登出所有裝置嗎？每支手機都需要重新用 Face ID 登入。')) return;
  try {
    const r = await api(all ? '/api/logout-all' : '/api/logout', { method: 'POST' });
    show('login-view');
    setMessage(all ? `已登出 ${r.count} 個裝置。` : '已登出這支裝置。', 'ok');
  } catch (e) {
    setMessage(e.message);
  }
}

$('mode').textContent = isStandalone() ? '主畫面 App（全螢幕）' : '瀏覽器';
$('login-btn').addEventListener('click', login);
$('logout-btn').addEventListener('click', () => logout(false));
$('logout-all-btn').addEventListener('click', () => logout(true));
refresh();
