// ===================== CẤU HÌNH ẢNH =====================
// Thêm ảnh: bỏ file vào thư mục public/images/, rồi khai báo ở đây.
// Đặt null để tắt ảnh ở vị trí đó. Muốn thêm vị trí mới: thêm một khóa và gọi picture('tenKhoa').
const IMAGES = {
  empty:    { src: 'images/tomcat.png', alt: 'Chú mèo xòe hai tay', width: 250 }, // chưa có công việc nào
  noResult: { src: 'images/tomcat2.jpg', alt: 'Chú mèo xòe hai tay', width: 220 },                                                     // lọc hoặc tìm không ra kết quả
  auth:     null,                                                     // màn hình đăng nhập
};
function picture(key) {
  const i = IMAGES[key];
  return i ? `<img class="pic" src="${i.src}" alt="${esc(i.alt)}" onerror="this.remove()">` : '';
}
// ========================================================

const $ = (s) => document.querySelector(s);
const LABEL = { TODO: 'Cần làm', DOING: 'Đang làm', DONE: 'Hoàn thành' };
const PRI = { LOW: 'Ưu tiên thấp', MEDIUM: 'Ưu tiên vừa', HIGH: 'Ưu tiên cao' };
const RANK = { HIGH: 0, MEDIUM: 1, LOW: 2 };
let token = localStorage.getItem('token');
let sessionEpoch = 0;
let tasks = [];
let all = [];
let loadSeq = 0;
let filter = { status: '', after: '', before: '', q: '' };
let editingId = null;
let editSubmitting = false;
let profileSeq = 0;
let profileLoaded = false;
let profileSubmitting = false;
let passwordSubmitting = false;
let accountDeleting = false;
let avatarSubmitting = false;
let emailSubmitting = false;
let avatarValue = null;
let profileName = '';
let avatarRevision = 0;
let emailRevision = 0;
let mode = 'login';

// Gọi API (cùng địa chỉ với trang web nên không cần cấu hình CORS)
async function api(path, method = 'GET', body) {
  const multipart = body instanceof FormData;
  const res = await fetch(path, {
    method,
    headers: {
      ...(!multipart ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: multipart ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (res.status === 401 && token) { const m = 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại'; logout(m); throw new Error(m); }
  if (!res.ok) {
    const m = data && data.message;
    throw new Error(Array.isArray(m) ? m.join(', ') : m || 'Có lỗi xảy ra');
  }
  return data;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const fmt = (d) => d.split('-').reverse().join('/');
// Chuẩn hóa để tìm không phân biệt hoa thường và dấu: "bao cao" khớp "Báo cáo"
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');

/* ---------- Đăng nhập / đăng ký ---------- */
function setMode(m) {
  mode = m;
  $('#tab-login').classList.toggle('on', m === 'login');
  $('#tab-register').classList.toggle('on', m === 'register');
  $('#f-name').hidden = m === 'login';
  $('#auth-btn').textContent = m === 'login' ? 'Đăng nhập' : 'Tạo tài khoản';
  $('#a-pass').autocomplete = m === 'login' ? 'current-password' : 'new-password';
  $('#auth-err').textContent = '';
}
$('#tab-login').onclick = () => setMode('login');
$('#tab-register').onclick = () => setMode('register');

$('#auth-form').onsubmit = async (e) => {
  e.preventDefault();
  const email = $('#a-email').value.trim(), password = $('#a-pass').value;
  $('#auth-err').textContent = '';
  try {
    if (mode === 'register') {
      await api('/auth/register', 'POST', { email, password, fullName: $('#a-name').value.trim() });
    }
    const r = await api('/auth/login', 'POST', { email, password });
    token = r.accessToken;
    sessionEpoch++;
    localStorage.setItem('token', token);
    localStorage.setItem('email', email);
    start();
  } catch (err) { $('#auth-err').textContent = err.message; }
};

function logout(msg = '') {
  $('#undo-notices').textContent = '';
  sessionEpoch++;
  history.replaceState(null, '', '#login');
  loadSeq++; // hủy mọi lần tải đang chờ
  profileSeq++;
  profileLoaded = false;
  $('#profile-email').value = $('#profile-name').value = '';
  profileName = '';
  setAvatar(null);
  $('#email-new').value = '';
  clearPasswordFields();
  $('#acc-pass').value = '';
  document.querySelectorAll('dialog[open]').forEach((dlg) => dlg.close());
  editingId = null;
  token = null;
  localStorage.removeItem('token');
  localStorage.removeItem('email');
  tasks = [];
  all = [];
  filter = { status: '', after: '', before: '', q: '' };
  try { sessionStorage.removeItem('filter'); } catch {}
  $('#app').hidden = true;
  $('#auth').hidden = false;
  $('#a-pass').value = '';
  $('#auth-err').textContent = msg;
}
$('#logout').onclick = () => logout();

/* ---------- Danh sách công việc ---------- */
async function load() {
  const seq = ++loadSeq;
  saveFilter();
  if (!all.length) $('#list').innerHTML = '<div class="empty">Đang tải...</div>';
  const p = new URLSearchParams();
  if (filter.status && filter.status !== 'TODAY') p.set('status', filter.status);
  if (filter.after) p.set('dueAfter', filter.after);
  if (filter.before) p.set('dueBefore', filter.before);
  try {
    const a = await api('/tasks'); // dùng cho thẻ thống kê (không bị ảnh hưởng bởi bộ lọc)
    const t = p.toString() ? await api('/tasks?' + p) : a.slice();
    if (seq !== loadSeq) return; // đã có lần tải mới hơn, bỏ kết quả cũ
    all = a;
    tasks = t;
    // Xếp theo hạn; cùng hạn thì ưu tiên cao lên trước; chưa có hạn xếp cuối
    tasks.sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || (RANK[a.priority] ?? 1) - (RANK[b.priority] ?? 1));
    $('#app-err').textContent = '';
    render();
  } catch (err) { if (seq === loadSeq) $('#app-err').textContent = err.message; }
}

function dueText(t, t0) {
  if (!t.dueDate) return 'Chưa có hạn';
  if (t.status === 'DONE') return 'Hạn ' + fmt(t.dueDate);
  const n = Math.round((new Date(t.dueDate) - new Date(t0)) / 86400000);
  if (n < 0) return 'Quá hạn ' + -n + ' ngày';
  if (n === 0) return 'Hôm nay';
  if (n === 1) return 'Ngày mai';
  if (n <= 7) return 'Còn ' + n + ' ngày';
  return 'Hạn ' + fmt(t.dueDate);
}
function dueClass(t, t0) {
  if (!t.dueDate || t.status === 'DONE') return '';
  return t.dueDate < t0 ? 'late' : t.dueDate === t0 ? 'today' : '';
}

function saveFilter() {
  try { sessionStorage.setItem('filter', JSON.stringify(filter)); } catch {}
}

function render() {
  renderCalendar();
  $('#n-all').textContent = all.length;
  $('#n-doing').textContent = all.filter((t) => t.status === 'DOING').length;
  $('#n-done').textContent = all.filter((t) => t.status === 'DONE').length;
  document.querySelectorAll('#stats .stat').forEach((b) => b.classList.toggle('on', b.dataset.s === filter.status));
  const list = $('#list');
  const key = norm(filter.q.trim());
  const t0 = today();
  let shown = key ? tasks.filter((t) => norm(t.title + ' ' + (t.description || '')).includes(key)) : tasks;
  if (filter.status === 'TODAY') {
    shown = shown.filter(t => t.status !== 'DONE' && t.dueDate && t.dueDate <= t0);
    shown.sort((a, b) => Number(a.dueDate === t0) - Number(b.dueDate === t0)
      || RANK[a.priority] - RANK[b.priority] || a.dueDate.localeCompare(b.dueDate));
  }
  if (!shown.length) {
    const filtered = filter.status || filter.after || filter.before || key;
    list.innerHTML = filtered
      ? '<div class="empty">' + picture('noResult') + '<p>Không có công việc nào khớp bộ lọc.</p><button type="button" class="btn" data-act="clear">Xóa bộ lọc</button></div>'
      : '<div class="empty">' + picture('empty') + '<p>Bạn chưa có công việc nào.</p><button type="button" class="btn primary" data-act="focus">Thêm công việc đầu tiên</button></div>';
    return;
  }
  list.innerHTML = shown.map((t) => {
    return `<div class="row ${t.status === 'DONE' ? 'done' : ''}" data-id="${t.id}">
      <select class="st ${t.status}" data-act="status" aria-label="Trạng thái">
        ${['TODO', 'DOING', 'DONE'].map((s) => `<option value="${s}" ${s === t.status ? 'selected' : ''}>${LABEL[s]}</option>`).join('')}
      </select>
      <div><div class="t">${esc(t.title)}${t.priority ? `<span class="pri ${t.priority}">${PRI[t.priority]}</span>` : ''}</div>${t.description ? `<div class="d" title="${esc(t.description)}">${esc(t.description)}</div>` : ''}</div>
      <span class="due ${dueClass(t, t0)}" title="${t.dueDate ? fmt(t.dueDate) : ''}">${dueText(t, t0)}</span>
      <span class="acts">
        <button class="btn link" data-act="edit">Sửa</button>
        <button class="btn link danger" data-act="del">Xóa</button>
      </span>
    </div>`;
  }).join('');
}

$('#list').onchange = async (e) => {
  if (e.target.dataset.act !== 'status') return;
  const select = e.target;
  if (select.disabled) return;
  const id = Number(select.closest('.row').dataset.id);
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  const previousStatus = task.status;
  const status = select.value;
  select.disabled = true;
  try {
    await api('/tasks/' + id, 'PATCH', { status });
    task.status = status;
    toast('Đã chuyển sang ' + LABEL[status]);
    await load();
  } catch (err) {
    select.value = previousStatus;
    $('#app-err').textContent = err.message;
  } finally { select.disabled = false; }
};

$('#list').onclick = async (e) => {
  const act = e.target.dataset.act;
  if (act === 'focus') return openDialog(null);
  if (act === 'clear') return clearFilter();
  if (act !== 'edit' && act !== 'del') return;
  const id = Number(e.target.closest('.row').dataset.id);
  const t = tasks.find((x) => x.id === id);
  if (act === 'del') {
    const session = sessionEpoch;
    if (!(await askDelete(t.title))) return;
    if (session !== sessionEpoch) return;
    try {
      await api('/tasks/' + id, 'DELETE');
      if (session !== sessionEpoch) return;
      offerUndo(t, session);
      await load();
    } catch (err) { if (session === sessionEpoch) $('#app-err').textContent = err.message; }
    return;
  }
  openDialog(t);
};

/* ---------- Thông báo nhỏ ---------- */
let toastTimer;
function offerUndo(task, session) {
  const notice = document.createElement('div');
  const button = document.createElement('button');
  notice.textContent = 'Đã xóa “' + task.title + '” ';
  button.className = 'btn';
  button.textContent = 'Hoàn tác';
  notice.append(button);
  $('#undo-notices').append(notice);
  const timer = setTimeout(() => notice.remove(), 15000);
  button.onclick = async () => {
    if (button.disabled || session !== sessionEpoch) return;
    button.disabled = true;
    try {
      await api('/tasks/' + task.id + '/restore', 'POST');
      if (session !== sessionEpoch) return;
      clearTimeout(timer);
      notice.remove();
      toast('Đã khôi phục công việc');
      await load();
    } catch (err) {
      if (session === sessionEpoch) $('#app-err').textContent = err.message;
      button.disabled = false;
    }
  };
}
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/* ---------- Chọn nhanh hạn ---------- */
function addDays(n) {
  const d = new Date(today());
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
$('#chips').onclick = (e) => {
  const d = e.target.dataset.d;
  if (d === undefined) return;
  $('#e-due').value = addDays(Number(d));
};

/* ---------- Xác nhận xóa (Hủy được chọn sẵn, Esc = Hủy) ---------- */
function askDelete(title) {
  $('#del-text').textContent = 'Xóa công việc “' + title + '”? Bạn có thể hoàn tác trong 15 giây.';
  const dlg = $('#dlg-del');
  return new Promise((resolve) => {
    const done = (v) => { resolve(v); dlg.close(); };
    $('#del-yes').onclick = () => done(true);
    $('#del-no').onclick = () => done(false);
    dlg.oncancel = () => resolve(false);
    dlg.onclose = () => resolve(false);
    dlg.showModal();
  });
}

/* ---------- Hộp thoại thêm / sửa (dùng chung) ---------- */
function openDialog(t) {
  editingId = t ? t.id : null;
  $('#dlg-title').textContent = t ? 'Sửa công việc' : 'Thêm công việc';
  $('#e-save').textContent = t ? 'Lưu thay đổi' : 'Thêm công việc';
  $('#e-title').value = t ? t.title : '';
  $('#e-desc').value = t ? t.description || '' : '';
  $('#e-status').value = t ? t.status : 'TODO';
  $('#e-pri').value = t ? t.priority || 'MEDIUM' : 'MEDIUM';
  $('#e-due').value = t ? t.dueDate || '' : '';
  $('#edit-err').textContent = '';
  $('#dlg').showModal();
  $('#e-title').focus();
}
$('#btn-add').onclick = () => openDialog(null);

// Phím tắt: nhấn N để thêm việc (khi không đang gõ chữ và không có hộp thoại nào mở)
document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return;
  if ($('#app').hidden || $('#tasks-page').hidden || document.querySelector('dialog[open]')) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
  e.preventDefault();
  openDialog(null);
});

/* ---------- Sửa (hộp thoại; nhấn Esc để đóng) ---------- */
$('#edit-form').onsubmit = async (e) => {
  e.preventDefault();
  if (editSubmitting) return;
  const body = {
    title: $('#e-title').value.trim(),
    description: $('#e-desc').value.trim() || null,
    status: $('#e-status').value,
    priority: $('#e-pri').value,
    dueDate: $('#e-due').value || null,
  };
  const adding = editingId === null;
  editSubmitting = true;
  $('#e-save').disabled = true;
  $('#edit-err').textContent = '';
  try {
    if (adding) await api('/tasks', 'POST', body);
    else await api('/tasks/' + editingId, 'PATCH', body);
    $('#dlg').close();
    toast(adding ? 'Đã thêm công việc' : 'Đã lưu thay đổi');
    load();
  } catch (err) { $('#edit-err').textContent = err.message; }
  finally {
    editSubmitting = false;
    $('#e-save').disabled = false;
  }
};
$('#e-cancel').onclick = () => $('#dlg').close();

/* ---------- Tài khoản cá nhân ---------- */
function accountMessage(selector, message, success = false) {
  const el = $(selector);
  el.textContent = message;
  el.classList.toggle('success', success);
  el.classList.toggle('error', !success && !!message);
}

function clearPasswordFields() {
  $('#password-current').value = $('#password-new').value = $('#password-confirm').value = '';
  $('#email-password').value = '';
}

function setAvatar(avatar) {
  avatarValue = avatar || null;
  const initials = profileName.trim().split(/\s+/).filter(Boolean).slice(-2).map((part) => Array.from(part)[0]).join('').toUpperCase() || '?';
  for (const prefix of ['header', 'profile']) {
    const img = $('#' + prefix + '-avatar');
    img.hidden = !avatarValue;
    if (avatarValue) img.src = avatarValue;
    else img.removeAttribute('src');
    const fallback = $('#' + prefix + '-initials');
    fallback.textContent = initials;
    fallback.hidden = !!avatarValue;
  }
  $('#avatar-remove').disabled = !avatarValue || avatarSubmitting;
}

async function avatarBlob(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Vui lòng chọn ảnh JPG, PNG hoặc WebP');
  if (file.size > 5 * 1024 * 1024) throw new Error('Ảnh không được vượt quá 5 MB');
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error('Không đọc được ảnh. Hãy chọn ảnh khác.'); }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);
    const size = Math.min(bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, 256, 256);
    return await new Promise((resolve, reject) => canvas.toBlob((blob) => {
      if (blob && blob.size <= 256 * 1024) resolve(blob);
      else reject(new Error('Không xử lý được ảnh. Hãy chọn ảnh khác.'));
    }, 'image/jpeg', 0.85));
  } finally { bitmap.close(); }
}

async function saveAvatar(file) {
  if (!profileLoaded || avatarSubmitting) return;
  const sessionId = sessionEpoch;
  avatarSubmitting = true;
  $('#avatar-file').disabled = $('#avatar-remove').disabled = true;
  accountMessage('#avatar-msg', 'Đang lưu ảnh...');
  try {
    let body;
    if (file) {
      const blob = await avatarBlob(file);
      if (sessionEpoch !== sessionId) return;
      body = new FormData();
      body.append('avatar', blob, 'avatar.jpg');
    }
    const result = await api('/auth/me/avatar', file ? 'POST' : 'DELETE', body);
    if (sessionEpoch !== sessionId) return;
    avatarRevision++;
    setAvatar(result.avatar);
    accountMessage('#avatar-msg', file ? 'Đã lưu ảnh đại diện' : 'Đã xóa ảnh đại diện', true);
  } catch (err) {
    if (sessionEpoch === sessionId) accountMessage('#avatar-msg', err.message);
  } finally {
    avatarSubmitting = false;
    $('#avatar-file').value = '';
    $('#avatar-file').disabled = !profileLoaded;
    $('#avatar-remove').disabled = !profileLoaded || !avatarValue;
  }
}
$('#avatar-file').onchange = (e) => { const file = e.target.files[0]; if (file) return saveAvatar(file); };
$('#avatar-remove').onclick = () => saveAvatar(null);

$('#email-form').onsubmit = async (e) => {
  e.preventDefault();
  if (emailSubmitting) return;
  const sessionId = sessionEpoch;
  emailSubmitting = true;
  $('#email-save').disabled = true;
  accountMessage('#email-msg', '');
  try {
    const result = await api('/auth/me/email', 'PATCH', {
      email: $('#email-new').value.trim(), currentPassword: $('#email-password').value,
    });
    if (sessionEpoch !== sessionId) return;
    token = result.accessToken;
    localStorage.setItem('token', token);
    localStorage.setItem('email', result.email);
    emailRevision++;
    $('#profile-email').value = $('#who').textContent = result.email;
    $('#email-new').value = $('#email-password').value = '';
    accountMessage('#email-msg', result.message, true);
  } catch (err) {
    if (sessionEpoch === sessionId) accountMessage('#email-msg', err.message);
  } finally {
    emailSubmitting = false;
    $('#email-save').disabled = false;
  }
};

function applyTheme(theme) {
  const value = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = value;
  $('#theme-select').value = value;
  try {
    localStorage.setItem('theme', value);
    accountMessage('#theme-msg', 'Đã lưu giao diện ' + (value === 'dark' ? 'tối' : 'sáng'), true);
  } catch { accountMessage('#theme-msg', 'Đã áp dụng. Trình duyệt không cho phép lưu lựa chọn.'); }
}
$('#theme-select').value = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
$('#theme-select').onchange = (e) => applyTheme(e.target.value);

async function loadProfile() {
  const seq = ++profileSeq;
  const avatarVersion = avatarRevision, emailVersion = emailRevision;
  profileLoaded = false;
  $('#profile-name').disabled = $('#profile-save').disabled = true;
  $('#avatar-file').disabled = $('#avatar-remove').disabled = true;
  $('#profile-retry').hidden = true;
  $('#profile-email').value = $('#profile-name').value = '';
  accountMessage('#profile-msg', 'Đang tải thông tin...');
  try {
    const profile = await api('/auth/me');
    if (seq !== profileSeq) return;
    if (emailVersion === emailRevision) {
      $('#profile-email').value = profile.email || '';
      $('#who').textContent = profile.email || '';
      if (profile.email) localStorage.setItem('email', profile.email);
    }
    $('#profile-name').value = profile.fullName;
    profileName = profile.fullName || '';
    if (avatarVersion === avatarRevision) setAvatar(profile.avatar);
    profileLoaded = true;
    accountMessage('#profile-msg', '');
  } catch (err) {
    if (seq !== profileSeq) return;
    accountMessage('#profile-msg', err.message);
    $('#profile-retry').hidden = false;
  } finally {
    if (seq === profileSeq) {
      $('#profile-name').disabled = !profileLoaded;
      $('#profile-save').disabled = !profileLoaded || profileSubmitting;
      $('#avatar-file').disabled = !profileLoaded || avatarSubmitting;
      $('#avatar-remove').disabled = !profileLoaded || !avatarValue || avatarSubmitting;
    }
  }
}

async function showAccount() {
  $('#tasks-page').hidden = true;
  $('#account-page').hidden = false;
  $('#account-heading').focus();
  clearPasswordFields();
  accountMessage('#password-msg', '');
  accountMessage('#email-msg', '');
  accountMessage('#avatar-msg', '');
  await loadProfile();
}
function openAccount() { return navigate('account'); }
$('#btn-account').onclick = openAccount;
$('#profile-retry').onclick = loadProfile;
function showTasks() {
  profileSeq++;
  $('#account-page').hidden = true;
  $('#tasks-page').hidden = false;
  clearPasswordFields();
  $('#btn-account').focus();
}
$('#back-to-tasks').onclick = () => navigate('tasks');

// Mỗi trang có một mục lịch sử; Back/Forward chỉ hiển thị lại trang,
// không thêm mục mới và không ép người dùng ở lại ứng dụng.
function navigate(page, replace = false) {
  if (!token) { logout(); return; }
  const target = page === 'account' ? 'account' : 'tasks';
  const hash = '#' + target;
  if (replace) history.replaceState(null, '', hash);
  else if (location.hash !== hash) history.pushState(null, '', hash);
  document.querySelectorAll('dialog[open]').forEach((dlg) => dlg.close());
  return target === 'account' ? showAccount() : showTasks();
}

window.addEventListener('popstate', () => {
  return navigate(location.hash === '#account' ? 'account' : 'tasks', true);
});
// Trình duyệt có thể khôi phục trang từ bộ nhớ sau khi người dùng đã đăng xuất.
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  token = localStorage.getItem('token');
  if (token) start();
  else logout();
});

$('#profile-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!profileLoaded || profileSubmitting) return;
  const fullName = $('#profile-name').value.trim();
  if (!fullName) return accountMessage('#profile-msg', 'Vui lòng nhập họ tên');
  const sessionId = sessionEpoch;
  const seq = profileSeq;
  profileSubmitting = true;
  $('#profile-save').disabled = true;
  accountMessage('#profile-msg', '');
  try {
    const profile = await api('/auth/me', 'PATCH', { fullName });
    if (sessionEpoch !== sessionId || seq !== profileSeq) return;
    $('#profile-name').value = profile.fullName;
    profileName = profile.fullName;
    setAvatar(avatarValue);
    accountMessage('#profile-msg', 'Đã lưu thông tin cá nhân', true);
  } catch (err) {
    if (sessionEpoch === sessionId && seq === profileSeq) accountMessage('#profile-msg', err.message);
  } finally {
    profileSubmitting = false;
    $('#profile-save').disabled = !profileLoaded;
  }
};

$('#password-form').onsubmit = async (e) => {
  e.preventDefault();
  if (passwordSubmitting) return;
  const body = {
    currentPassword: $('#password-current').value,
    newPassword: $('#password-new').value,
    confirmPassword: $('#password-confirm').value,
  };
  if (body.newPassword !== body.confirmPassword) {
    return accountMessage('#password-msg', 'Xác nhận mật khẩu mới không khớp');
  }
  const sessionId = sessionEpoch;
  passwordSubmitting = true;
  $('#password-save').disabled = true;
  accountMessage('#password-msg', '');
  try {
    const result = await api('/auth/me/password', 'PATCH', body);
    if (sessionEpoch !== sessionId) return;
    clearPasswordFields();
    accountMessage('#password-msg', result.message, true);
  } catch (err) {
    if (sessionEpoch === sessionId) accountMessage('#password-msg', err.message);
  } finally {
    passwordSubmitting = false;
    $('#password-save').disabled = false;
  }
};

/* ---------- Xóa tài khoản (cần nhập lại mật khẩu) ---------- */
$('#btn-del-acc').onclick = () => {
  $('#acc-pass').value = '';
  $('#acc-err').textContent = '';
  $('#dlg-acc').showModal();
};
$('#acc-cancel').onclick = () => $('#dlg-acc').close();
$('#acc-form').onsubmit = async (e) => {
  e.preventDefault();
  if (accountDeleting) return;
  accountDeleting = true;
  $('#acc-submit').disabled = true;
  $('#acc-err').textContent = '';
  try {
    await api('/auth/me', 'DELETE', { password: $('#acc-pass').value });
    $('#dlg-acc').close();
    logout();
    toast('Tài khoản đã được xóa');
  } catch (err) { $('#acc-err').textContent = err.message; }
  finally {
    accountDeleting = false;
    $('#acc-submit').disabled = false;
  }
};

/* ---------- Tìm kiếm ---------- */
$('#search').oninput = (e) => { filter.q = e.target.value; saveFilter(); render(); };
$('#search').onkeydown = (e) => {
  if (e.key === 'Escape' && e.target.value) { e.target.value = ''; filter.q = ''; saveFilter(); render(); }
};
// Phím tắt: nhấn / để nhảy vào ô tìm kiếm
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  if ($('#app').hidden || $('#tasks-page').hidden || document.querySelector('dialog[open]')) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
  e.preventDefault();
  $('#search').focus();
});

/* ---------- Bộ lọc ---------- */
let month = new Date();
function renderCalendar() {
  const now = today();
  const tomorrow = addDays(1);
  const pending = all.filter(t => t.status !== 'DONE' && t.dueDate);
  const important = pending.filter(t => t.priority === 'HIGH');
  const urgent = important.some(t => t.dueDate <= now);
  const soon = important.some(t => t.dueDate === tomorrow);
  const tab = $('#seg [data-s="TODAY"]');
  tab.dataset.urgency = urgent ? 'urgent' : soon ? 'soon' : '';
  tab.title = urgent ? 'Việc ưu tiên cao đến hạn hôm nay hoặc đã quá hạn' : soon ? 'Việc ưu tiên cao đến hạn ngày mai' : 'Việc đến hạn hôm nay hoặc đã quá hạn';
  const year = month.getFullYear(), m = month.getMonth();
  $('#month-label').textContent = 'Tháng ' + (m + 1) + ', ' + year;
  const counts = new Map();
  for (const t of all) counts.set(t.dueDate, (counts.get(t.dueDate) || 0) + 1);
  const offset = (new Date(year,m,1).getDay() + 6) % 7;
  const days = [];
  for (let n = 1; n <= new Date(year,m+1,0).getDate(); n++) {
    const date = [year,String(m+1).padStart(2,'0'),String(n).padStart(2,'0')].join('-');
    const count = counts.get(date) || 0;
    days.push(`<button data-date="${date}" aria-label="${fmt(date)}, ${count} công việc" aria-pressed="${date === filter.after && date === filter.before}" ${date === now ? 'aria-current="date"' : ''} ${n === 1 ? 'style="grid-column-start:'+(offset+1)+'"' : ''}>${n}${count ? '<small>• '+count+'</small>' : ''}</button>`);
  }
  $('#month-days').innerHTML = days.join('');
  const upcoming = pending.filter(t => t.dueDate >= now).sort((a,b) => a.dueDate.localeCompare(b.dueDate) || RANK[a.priority]-RANK[b.priority]).slice(0,3);
  $('#upcoming').innerHTML = upcoming.map(t => `<p><strong>${esc(t.title)}</strong><small>${dueText(t,now)}</small></p>`).join('') || '<p>Chưa có việc sắp đến hạn.</p>';
  $('#range-label').textContent = filter.after === filter.before && filter.after ? fmt(filter.after)
    : [filter.after && 'Từ '+fmt(filter.after), filter.before && 'đến '+fmt(filter.before)].filter(Boolean).join(' ') || 'Khoảng ngày';
}
function moveMonth(step) {
  month = new Date(month.getFullYear(),month.getMonth()+step,1);
  renderCalendar();
}
$('#prev-month').onclick = () => moveMonth(-1);
$('#next-month').onclick = () => moveMonth(1);
$('#month-days').onclick = e => {
  const date = e.target.closest('button')?.dataset.date;
  if (!date) return;
  filter.after = filter.before = $('#f-after').value = $('#f-before').value = date;
  filter.q = $('#search').value = '';
  setStatus('');
};
$('.calendar-toggle').onclick = e => {
  const button = e.currentTarget;
  const expanded = button.getAttribute('aria-expanded') !== 'true';
  button.setAttribute('aria-expanded', String(expanded));
  button.textContent = expanded ? 'Thu gọn lịch' : 'Xem lịch';
};
function setStatus(s) {
  filter.status = s;
  document.querySelectorAll('#seg button').forEach((b) => b.classList.toggle('on', b.dataset.s === s));
  load();
}
$('#seg').onclick = (e) => { if ('s' in e.target.dataset) setStatus(e.target.dataset.s); };
$('#stats').onclick = (e) => { const b = e.target.closest('.stat'); if (b) setStatus(b.dataset.s); };
$('#f-after').onchange = (e) => { filter.after = e.target.value; load(); };
$('#f-before').onchange = (e) => { filter.before = e.target.value; load(); };
function clearFilter() {
  filter = { status: '', after: '', before: '', q: '' };
  $('#f-after').value = $('#f-before').value = '';
  $('#search').value = '';
  document.querySelectorAll('#seg button').forEach((b) => b.classList.toggle('on', b.dataset.s === ''));
  load();
}
$('#f-clear').onclick = clearFilter;

/* ---------- Khởi động ---------- */
function start() {
  $('#auth').hidden = true;
  $('#app').hidden = false;
  $('#app-err').textContent = '';
  $('#who').textContent = localStorage.getItem('email') || '';
  try { filter = { ...filter, ...JSON.parse(sessionStorage.getItem('filter') || '{}') }; } catch {}
  $('#f-after').value = filter.after;
  $('#f-before').value = filter.before;
  $('#search').value = filter.q;
  document.querySelectorAll('#seg button').forEach((b) => b.classList.toggle('on', b.dataset.s === filter.status));
  load();
  navigate(location.hash === '#account' ? 'account' : 'tasks', true);
  if (location.hash !== '#account') loadProfile();
}
$('#auth-pic').innerHTML = picture('auth');
if (token) start(); else logout();
