import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';

// Run the real browser script with a minimal DOM and controlled network responses.
class ElementStub {
  value = '';
  hidden = false;
  disabled = false;
  open = false;
  textContent = '';
  innerHTML = '';
  src = '';
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  dataset: Record<string, string> = {};
  classList = { add: jest.fn(), remove: jest.fn(), toggle: jest.fn() };
  onsubmit!: (event: { preventDefault: () => void }) => Promise<void>;
  onchange!: (event: { target: ElementStub }) => Promise<void>;
  onclose?: () => void;
  closest = () => ({ dataset: { id: '1' } });
  focus() {}
  showModal() { this.open = true; }
  close() { this.open = false; this.onclose?.(); }
}

const response = (status: number, data: unknown) => ({
  status, ok: status >= 200 && status < 300, json: async () => data,
});
const source = readFileSync(join(__dirname, '../public/app.js'), 'utf8');

function setup(initialTheme?: string) {
  const elements = new Map<string, ElementStub>();
  const element = (selector: string) => {
    if (!elements.has(selector)) elements.set(selector, new ElementStub());
    return elements.get(selector)!;
  };
  const storage = () => {
    const values = new Map<string, string>();
    return {
      getItem: jest.fn((key: string) => values.get(key) ?? null),
      setItem: jest.fn((key: string, value: string) => { values.set(key, value); }),
      removeItem: jest.fn((key: string) => { values.delete(key); }),
    };
  };
  const location = { hash: '' };
  const entries = [''];
  let index = 0;
  const events = new Map<string, (event: { persisted?: boolean }) => unknown>();
  const history = {
    replaceState: jest.fn((_state: unknown, _title: string, hash: string) => {
      entries[index] = location.hash = hash;
    }),
    pushState: jest.fn((_state: unknown, _title: string, hash: string) => {
      entries.splice(index + 1);
      entries.push(hash);
      index++;
      location.hash = hash;
    }),
    back: () => { if (index > 0) { location.hash = entries[--index]; return events.get('popstate')?.({}); } },
    forward: () => { if (index < entries.length - 1) { location.hash = entries[++index]; return events.get('popstate')?.({}); } },
  };
  const fetch = jest.fn(async () => response(200, []));
  const context = createContext({
    location, history,
    window: { addEventListener: (name: string, listener: (event: { persisted?: boolean }) => unknown) => events.set(name, listener) },
    document: {
      documentElement: { dataset: {} },
      querySelector: element,
      querySelectorAll: (selector: string) => selector === 'dialog[open]'
        ? [...elements.values()].filter((el) => el.open) : [],
      addEventListener: jest.fn(),
    },
    localStorage: storage(), sessionStorage: storage(),
    URLSearchParams, FormData, fetch, setTimeout: jest.fn(), clearTimeout: jest.fn(),
  });
  if (initialTheme) runInContext(`localStorage.setItem('theme', ${JSON.stringify(initialTheme)})`, context);
  runInContext(readFileSync(join(__dirname, '../public/theme.js'), 'utf8'), context);
  runInContext(source, context);
  runInContext("token = 'test-token'; localStorage.setItem('token', token)", context);
  return { element, fetch, history, location, entries, events, run: (code: string) => runInContext(code, context) };
}

describe('task form submission', () => {
  it('shows overdue tasks before today and orders each group by priority', () => {
    const { run, element } = setup();
    run(`filter.status = 'TODAY';
      tasks = [
        [1,'2000-01-01','LOW'], [2,today(),'HIGH'], [3,'2001-01-01','HIGH'],
        [4,today(),'LOW'], [5,null,'HIGH'], [6,'2999-01-01','HIGH'], [7,today(),'HIGH']
      ].map(([id,dueDate,priority]) => ({id,title:'Task',dueDate,priority,status:id === 7 ? 'DONE' : 'TODO'}));
      render()`);
    expect(element('#list').innerHTML.match(/data-id="\d+"/g)).toEqual(
      [3,1,2,4].map(id => `data-id="${id}"`),
    );
  });
  it.each(['POST', 'PATCH'])('sends only one %s while saving', async (method) => {
    const { element, fetch, run } = setup();
    run(method === 'POST' ? 'openDialog(null)' : "openDialog({ id: 1, title: 'Review', status: 'TODO' })");
    let finish!: (value: ReturnType<typeof response>) => void;
    fetch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const submit = () => element('#edit-form').onsubmit({ preventDefault() {} });
    const first = submit();
    await submit();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(method === 'POST' ? '/tasks' : '/tasks/1', expect.objectContaining({ method }));
    expect(element('#e-save').disabled).toBe(true);
    finish(response(200, { id: 1 }));
    await first;
    expect(element('#e-save').disabled).toBe(false);
    expect(element('#dlg').open).toBe(false);
  });

  it('allows retry after a failed save', async () => {
    const { element, fetch, run } = setup();
    run('openDialog(null)');
    fetch.mockRejectedValueOnce(new Error('Offline'));
    const submit = () => element('#edit-form').onsubmit({ preventDefault() {} });
    await submit();
    expect(element('#edit-err').textContent).toBe('Offline');
    expect(element('#dlg').open).toBe(true);
    expect(element('#e-save').disabled).toBe(false);
    await submit();
    expect(element('#edit-err').textContent).toBe('');
    expect(element('#dlg').open).toBe(false);
  });
});

describe('status changes', () => {
  it.each(['server', 'network'])('restores the saved status after a %s failure', async (failure) => {
    const { element, fetch, run } = setup();
    run("tasks = [{ id: 1, title: 'Review', status: 'TODO' }]; all = tasks.slice(); render()");
    const select = new ElementStub();
    select.dataset.act = 'status';
    select.value = 'DONE';
    if (failure === 'server') fetch.mockResolvedValueOnce(response(500, { message: 'Failed' }));
    else fetch.mockRejectedValueOnce(new Error('Failed'));
    await element('#list').onchange({ target: select });
    expect(select.value).toBe('TODO');
    expect(select.disabled).toBe(false);
    expect(element('#app-err').textContent).toBe('Failed');
    expect(element('#n-done').textContent).toBe(0);
    expect(run('tasks[0].status')).toBe('TODO');
  });
});

describe('session expiry', () => {
  it.each(['#dlg', '#dlg-acc', '#dlg-del'])('closes %s when an API call returns 401', async (dialog) => {
    const { element, fetch, run } = setup();
    run("token = 'expired-token'");
    element(dialog).showModal();
    fetch.mockResolvedValueOnce(response(401, { message: 'Expired' }));
    await expect(run("api('/tasks')")).rejects.toThrow();
    expect(element(dialog).open).toBe(false);
    expect(element('#auth').hidden).toBe(false);
    expect(element('#app').hidden).toBe(true);
    expect(element('#auth-err').textContent).not.toBe('');
  });

  it('cancels a pending delete confirmation on logout', async () => {
    const { run } = setup();
    const decision = run("askDelete('Review')");
    run('logout()');
    await expect(decision).resolves.toBe(false);
  });
});

describe('personal account page', () => {
  it('loads the profile and saves only the edited name', async () => {
    const { element, fetch, run } = setup();
    fetch.mockResolvedValueOnce(response(200, { email: 'me@example.com', fullName: 'Original' }));
    await run('openAccount()');
    expect(element('#tasks-page').hidden).toBe(true);
    expect(element('#account-page').hidden).toBe(false);
    expect(element('#profile-email').value).toBe('me@example.com');
    expect(element('#profile-name').value).toBe('Original');
    element('#profile-name').value = '  Changed  ';
    fetch.mockResolvedValueOnce(response(200, { email: 'me@example.com', fullName: 'Changed' }));
    await element('#profile-form').onsubmit({ preventDefault() {} });
    expect(fetch).toHaveBeenLastCalledWith('/auth/me', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ fullName: 'Changed' }) }));
    expect(element('#profile-msg').textContent).toBe('Đã lưu thông tin cá nhân');
  });

  it('offers retry and blocks saving if profile loading fails', async () => {
    const { element, fetch, run } = setup();
    fetch.mockRejectedValueOnce(new Error('Offline'));
    await run('openAccount()');
    expect(element('#profile-retry').hidden).toBe(false);
    expect(element('#profile-save').disabled).toBe(true);
    await element('#profile-form').onsubmit({ preventDefault() {} });
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockResolvedValueOnce(response(200, { email: 'me@example.com', fullName: 'Original' }));
    await run('loadProfile()');
    expect(element('#profile-save').disabled).toBe(false);
  });

  it('reports password mismatch without sending a request', async () => {
    const { element, fetch } = setup();
    element('#password-new').value = 'new-password';
    element('#password-confirm').value = 'different-password';
    await element('#password-form').onsubmit({ preventDefault() {} });
    expect(fetch).not.toHaveBeenCalled();
    expect(element('#password-msg').textContent).toBe('Xác nhận mật khẩu mới không khớp');
  });

  it('keeps the session on wrong password and clears fields after successful retry', async () => {
    const { element, fetch, run } = setup();
    run("token = 'valid-token'");
    element('#password-current').value = 'old-password';
    element('#password-new').value = element('#password-confirm').value = 'new-password';
    fetch.mockResolvedValueOnce(response(403, { message: 'Mật khẩu hiện tại không đúng' }));
    await element('#password-form').onsubmit({ preventDefault() {} });
    expect(run('token')).toBe('valid-token');
    expect(element('#password-msg').textContent).toBe('Mật khẩu hiện tại không đúng');
    expect(element('#password-save').disabled).toBe(false);
    fetch.mockResolvedValueOnce(response(200, { message: 'Đã đổi mật khẩu thành công' }));
    await element('#password-form').onsubmit({ preventDefault() {} });
    expect(element('#password-msg').textContent).toBe('Đã đổi mật khẩu thành công');
    for (const field of ['current', 'new', 'confirm']) expect(element('#password-' + field).value).toBe('');
  });

  it('discards a pending profile response after logout', async () => {
    const { element, fetch, run } = setup();
    let finish!: (value: ReturnType<typeof response>) => void;
    fetch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const loading = run('openAccount()');
    run('logout()');
    finish(response(200, { email: 'old@example.com', fullName: 'Old user' }));
    await loading;
    expect(element('#profile-email').value).toBe('');
    expect(element('#profile-name').value).toBe('');
  });
});

describe('avatar, email and appearance settings', () => {
  it('loads the stored theme before rendering and keeps it after logout', () => {
    const { run, element } = setup('dark');
    expect(run('document.documentElement.dataset.theme')).toBe('dark');
    expect(element('#theme-select').value).toBe('dark');
    run('logout()');
    expect(run('localStorage.getItem("theme")')).toBe('dark');
    expect(run('document.documentElement.dataset.theme')).toBe('dark');
  });

  it('changes the theme immediately and persists the choice', async () => {
    const { run, element } = setup();
    element('#theme-select').value = 'dark';
    await element('#theme-select').onchange({ target: element('#theme-select') });
    expect(run('document.documentElement.dataset.theme')).toBe('dark');
    expect(run('localStorage.getItem("theme")')).toBe('dark');
    run('applyTheme("light")');
    expect(run('document.documentElement.dataset.theme')).toBe('light');
  });

  it('shows initials, loads an avatar and removes it after confirmation from the API', async () => {
    const { run, element, fetch } = setup();
    run("profileName = 'Test User'; setAvatar(null)");
    expect(element('#header-initials').textContent).toBe('TU');
    fetch.mockResolvedValueOnce(response(200, { email: 'me@example.com', fullName: 'Test User', avatar: 'data:image/png;base64,test' }));
    await run('openAccount()');
    expect(element('#header-avatar').src).toBe('data:image/png;base64,test');
    expect(element('#profile-initials').hidden).toBe(true);
    fetch.mockResolvedValueOnce(response(200, { avatar: null }));
    await run('saveAvatar(null)');
    expect(element('#profile-avatar').hidden).toBe(true);
    expect(element('#header-avatar').src).toBe('');
    expect(element('#avatar-msg').textContent).toBe('Đã xóa ảnh đại diện');
  });

  it('rejects unsupported and oversized pictures before sending a request', async () => {
    const { run, fetch, element } = setup();
    run('profileLoaded = true');
    await run("saveAvatar({ type: 'image/svg+xml', size: 50 })");
    expect(element('#avatar-msg').textContent).toContain('JPG, PNG');
    await run("saveAvatar({ type: 'image/png', size: 6 * 1024 * 1024 })");
    expect(element('#avatar-msg').textContent).toContain('5 MB');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('updates the visible email and token after success', async () => {
    const { run, fetch, element } = setup();
    element('#email-new').value = 'new@example.com';
    element('#email-password').value = 'current-password';
    fetch.mockResolvedValueOnce(response(200, { email: 'new@example.com', accessToken: 'new-token', message: 'Email changed' }));
    await element('#email-form').onsubmit({ preventDefault() {} });
    expect(element('#profile-email').value).toBe('new@example.com');
    expect(element('#who').textContent).toBe('new@example.com');
    expect(run('localStorage.getItem("email")')).toBe('new@example.com');
    expect(run('token')).toBe('new-token');
    expect(element('#email-password').value).toBe('');
    expect(element('#email-msg').textContent).toBe('Email changed');
  });

  it('preserves email and session on duplicate-email errors', async () => {
    const { run, fetch, element } = setup();
    element('#profile-email').value = 'old@example.com';
    fetch.mockResolvedValueOnce(response(409, { message: 'Email đã được sử dụng' }));
    await element('#email-form').onsubmit({ preventDefault() {} });
    expect(element('#profile-email').value).toBe('old@example.com');
    expect(run('token')).toBe('test-token');
    expect(element('#email-msg').textContent).toBe('Email đã được sử dụng');
    expect(element('#email-save').disabled).toBe(false);
  });
});

describe('browser navigation', () => {
  it('replaces the login entry, then supports Back and Forward between pages', async () => {
    const { run, history, entries, location, element } = setup();
    run('start()');
    expect(entries).toEqual(['#tasks']);
    await run('openAccount()');
    expect(entries).toEqual(['#tasks', '#account']);
    await history.back();
    expect(location.hash).toBe('#tasks');
    expect(element('#tasks-page').hidden).toBe(false);
    expect(element('#account-page').hidden).toBe(true);
    await history.forward();
    expect(location.hash).toBe('#account');
    expect(element('#account-page').hidden).toBe(false);
    expect(entries).toEqual(['#tasks', '#account']);
  });

  it('does not add duplicate entries for the current page', async () => {
    const { run, entries } = setup();
    run('start()');
    await run('openAccount()');
    await run('openAccount()');
    expect(entries).toEqual(['#tasks', '#account']);
    run('navigate("tasks")');
    expect(entries).toEqual(['#tasks', '#account', '#tasks']);
  });

  it('keeps a direct account URL on startup while authenticated', () => {
    const { run, location, element } = setup();
    location.hash = '#account';
    run('start()');
    expect(location.hash).toBe('#account');
    expect(element('#account-page').hidden).toBe(false);
  });

  it('does not restore private views with Back or Forward after logout', async () => {
    const { run, history, element, location, fetch } = setup();
    run('start()');
    await run('openAccount()');
    run('logout()');
    fetch.mockClear();
    await history.back();
    expect(location.hash).toBe('#login');
    expect(element('#app').hidden).toBe(true);
    await history.forward();
    expect(element('#app').hidden).toBe(true);
    expect(element('#auth').hidden).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('checks stored login when a browser-cached page is restored', () => {
    const { run, events, element, location } = setup();
    run('start(); localStorage.removeItem("token")');
    events.get('pageshow')?.({ persisted: true });
    expect(element('#app').hidden).toBe(true);
    expect(location.hash).toBe('#login');
  });

  it('closes open dialogs when going Back to the task list', async () => {
    const { run, history, element } = setup();
    run('start()');
    await run('openAccount()');
    element('#dlg-acc').showModal();
    await history.back();
    expect(element('#dlg-acc').open).toBe(false);
  });
});
