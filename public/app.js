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
let tasks = [];
let all = [];
let loadSeq = 0;
let filter = { status: '', after: '', before: '', q: '' };
let editingId = null;
let mode = 'login';

// Gọi API (cùng địa chỉ với trang web nên không cần cấu hình CORS)
async function api(path, method = 'GET', body) {
  const res = await fetch(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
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
    localStorage.setItem('token', token);
    localStorage.setItem('email', email);
    start();
  } catch (err) { $('#auth-err').textContent = err.message; }
};

function logout(msg = '') {
  loadSeq++; // hủy mọi lần tải đang chờ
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
  if (filter.status) p.set('status', filter.status);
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
  $('#n-all').textContent = all.length;
  $('#n-doing').textContent = all.filter((t) => t.status === 'DOING').length;
  $('#n-done').textContent = all.filter((t) => t.status === 'DONE').length;
  document.querySelectorAll('#stats .stat').forEach((b) => b.classList.toggle('on', b.dataset.s === filter.status));
  const list = $('#list');
  const key = norm(filter.q.trim());
  const shown = key ? tasks.filter((t) => norm(t.title + ' ' + (t.description || '')).includes(key)) : tasks;
  if (!shown.length) {
    const filtered = filter.status || filter.after || filter.before || key;
    list.innerHTML = filtered
      ? '<div class="empty">' + picture('noResult') + '<p>Không có công việc nào khớp bộ lọc.</p><button type="button" class="btn" data-act="clear">Xóa bộ lọc</button></div>'
      : '<div class="empty">' + picture('empty') + '<p>Bạn chưa có công việc nào.</p><button type="button" class="btn primary" data-act="focus">Thêm công việc đầu tiên</button></div>';
    return;
  }
  const t0 = today();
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
  const id = e.target.closest('.row').dataset.id;
  try { await api('/tasks/' + id, 'PATCH', { status: e.target.value }); toast('Đã chuyển sang ' + LABEL[e.target.value]); load(); }
  catch (err) { $('#app-err').textContent = err.message; }
};

$('#list').onclick = async (e) => {
  const act = e.target.dataset.act;
  if (act === 'focus') return openDialog(null);
  if (act === 'clear') return clearFilter();
  if (act !== 'edit' && act !== 'del') return;
  const id = Number(e.target.closest('.row').dataset.id);
  const t = tasks.find((x) => x.id === id);
  if (act === 'del') {
    if (!(await askDelete(t.title))) return;
    try { await api('/tasks/' + id, 'DELETE'); toast('Đã xóa công việc'); load(); }
    catch (err) { $('#app-err').textContent = err.message; }
    return;
  }
  openDialog(t);
};

/* ---------- Thông báo nhỏ ---------- */
let toastTimer;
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
  $('#del-text').textContent = 'Công việc "' + title + '" sẽ bị xóa vĩnh viễn.';
  const dlg = $('#dlg-del');
  return new Promise((resolve) => {
    const done = (v) => { dlg.close(); resolve(v); };
    $('#del-yes').onclick = () => done(true);
    $('#del-no').onclick = () => done(false);
    dlg.oncancel = () => resolve(false);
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
  if ($('#app').hidden || document.querySelector('dialog[open]')) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
  e.preventDefault();
  openDialog(null);
});

/* ---------- Sửa (hộp thoại; nhấn Esc để đóng) ---------- */
$('#edit-form').onsubmit = async (e) => {
  e.preventDefault();
  const body = {
    title: $('#e-title').value.trim(),
    description: $('#e-desc').value.trim() || null,
    status: $('#e-status').value,
    priority: $('#e-pri').value,
    dueDate: $('#e-due').value || null,
  };
  const adding = editingId === null;
  try {
    if (adding) await api('/tasks', 'POST', body);
    else await api('/tasks/' + editingId, 'PATCH', body);
    $('#dlg').close();
    toast(adding ? 'Đã thêm công việc' : 'Đã lưu thay đổi');
    load();
  } catch (err) { $('#edit-err').textContent = err.message; }
};
$('#e-cancel').onclick = () => $('#dlg').close();

/* ---------- Xóa tài khoản (cần nhập lại mật khẩu) ---------- */
$('#btn-del-acc').onclick = () => {
  $('#acc-pass').value = '';
  $('#acc-err').textContent = '';
  $('#dlg-acc').showModal();
};
$('#acc-cancel').onclick = () => $('#dlg-acc').close();
$('#acc-form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api('/auth/me', 'DELETE', { password: $('#acc-pass').value });
    $('#dlg-acc').close();
    logout();
    toast('Tài khoản đã được xóa');
  } catch (err) { $('#acc-err').textContent = err.message; }
};

/* ---------- Tìm kiếm ---------- */
$('#search').oninput = (e) => { filter.q = e.target.value; saveFilter(); render(); };
$('#search').onkeydown = (e) => {
  if (e.key === 'Escape' && e.target.value) { e.target.value = ''; filter.q = ''; saveFilter(); render(); }
};
// Phím tắt: nhấn / để nhảy vào ô tìm kiếm
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  if ($('#app').hidden || document.querySelector('dialog[open]')) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
  e.preventDefault();
  $('#search').focus();
});

/* ---------- Bộ lọc ---------- */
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
}
$('#auth-pic').innerHTML = picture('auth');
if (token) start(); else $('#auth').hidden = false;
