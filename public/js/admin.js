// admin.js - staff sign-in and dashboard (full list of patients)
const REFRESH_SECONDS = 15;

const loginCard = document.getElementById('login-card');
const loginForm = document.getElementById('login-form');
const loginMessage = document.getElementById('login-message');
const dashboard = document.getElementById('dashboard');
const tbody = document.getElementById('queue-body');
const statusLine = document.getElementById('selection-status');
const actionMessage = document.getElementById('action-message');
const menuSignout = document.getElementById('menu-signout');

const incBtn = document.getElementById('inc-btn');
const decBtn = document.getElementById('dec-btn');
const treatBtn = document.getElementById('treat-btn');
const removeBtn = document.getElementById('remove-btn');

let token = sessionStorage.getItem('triageAdminToken');
let entries = [];
let selectedId = null;
let timer = null;

const auth = () => ({ headers: { Authorization: 'Bearer ' + token } });

// ---------------------------------------------------------- sign in / out
loginForm.addEventListener('submit', async e => {
  e.preventDefault();
  hideMessage(loginMessage);
  try {
    const data = await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ username: loginForm.username.value.trim(), passcode: loginForm.passcode.value })
    });
    token = data.token;
    sessionStorage.setItem('triageAdminToken', token);
    loginForm.reset();
    showDashboard();
  } catch (err) {
    showMessage(loginMessage, 'error', err.message);
  }
});

async function signOut() {
  try { await api('/api/admin/logout', { method: 'POST', ...auth() }); } catch (e) { /* already signed out */ }
  endSession();
}
function endSession(message) {
  token = null; entries = []; selectedId = null;
  sessionStorage.removeItem('triageAdminToken');
  clearInterval(timer); timer = null;
  dashboard.hidden = true;
  loginCard.hidden = false;
  menuSignout.hidden = true;
  if (message) showMessage(loginMessage, 'info', message);
}
document.getElementById('signout-btn').addEventListener('click', signOut);
menuSignout.addEventListener('click', signOut);

function showDashboard() {
  loginCard.hidden = true;
  dashboard.hidden = false;
  menuSignout.hidden = false;
  loadQueue();
  timer = setInterval(loadQueue, REFRESH_SECONDS * 1000);
}

// ------------------------------------------------------------ the list
async function loadQueue() {
  try {
    const data = await api('/api/admin/queue', auth());
    entries = data.entries;
    if (!entries.some(e => e.entry_id === selectedId)) selectedId = null;
    document.getElementById('staff-name').textContent = data.staff;
    document.getElementById('stat-waiting').textContent = data.summary.waiting;
    document.getElementById('stat-treating').textContent = data.summary.in_treatment;
    document.getElementById('stat-longest').textContent = formatMinutes(data.summary.longest_wait_minutes).replace('No wait', '0 min');
    document.getElementById('aging-note').textContent = data.aging_minutes;
    document.getElementById('updated').textContent = 'Updated ' + new Date().toLocaleTimeString() + ` · refreshes every ${REFRESH_SECONDS} seconds`;
    render();
  } catch (err) {
    if (err.status === 401) endSession('Your session ended. Please sign in again.');
    else document.getElementById('updated').textContent = '⚠️ ' + err.message;
  }
}

function render() {
  if (entries.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty">No patients are waiting right now. 🎉</td></tr>';
  } else {
    tbody.innerHTML = entries.map(e => {
      const treating = e.status === 'in_treatment';
      const level = levelFor(e.necessary_attention);
      const bonus = e.aging_bonus > 0 ? `<span class="sub">+${e.aging_bonus} for waiting</span>` : '';
      return `
      <tr class="${e.entry_id === selectedId ? 'selected' : ''} ${treating ? 'treating' : ''}">
        <td class="mono">${treating ? '—' : e.position}</td>
        <td>${esc(e.name)}<span class="sub">${esc(e.email)}</span></td>
        <td>${esc(e.injury_type)}</td>
        <td><span class="badge ${levelFor(e.pain_level)}">${e.pain_level}</span></td>
        <td><span class="badge ${level}" title="${esc(e.priority)}">${e.necessary_attention}</span></td>
        <td class="mono">${treating ? '—' : e.queue_score}${bonus}</td>
        <td>${formatMinutes(e.minutes_waiting).replace('No wait', '0 min')}</td>
        <td>${treating
              ? '<span class="badge neutral">In treatment' + (e.room ? ' · ' + esc(e.room) : '') + '</span>'
              : '<span class="badge ' + level + '">Waiting</span><span class="sub">≈ ' + formatMinutes(e.approx_wait_minutes) + '</span>'}</td>
        <td><button type="button" class="btn-secondary btn-select" data-id="${e.entry_id}"
              aria-label="Select ${esc(e.name)}">Select</button></td>
      </tr>`;
    }).join('');
  }
  updateActions();
}

tbody.addEventListener('click', e => {
  const b = e.target.closest('button[data-id]');
  if (!b) return;
  selectedId = Number(b.dataset.id);
  hideMessage(actionMessage);
  render();
});

function updateActions() {
  const sel = entries.find(e => e.entry_id === selectedId);
  statusLine.textContent = sel ? `Selected Entry: ${sel.entry_id} — ${sel.name}` : 'Selected Entry: none';
  const waiting = sel && sel.status === 'waiting';
  incBtn.disabled = decBtn.disabled = treatBtn.disabled = !waiting;
  removeBtn.disabled = !sel;
}

// --------------------------------------------------------- the actions
async function act(path, body, confirmText) {
  if (selectedId === null) return;
  if (confirmText && !window.confirm(confirmText)) return;
  hideMessage(actionMessage);
  try {
    const data = await api(`/api/admin/entries/${selectedId}/${path}`, {
      method: 'POST', body: JSON.stringify(body || {}), ...auth()
    });
    showMessage(actionMessage, 'success', data.message);
    if (path === 'remove') selectedId = null;
    await loadQueue();
  } catch (err) {
    if (err.status === 401) return endSession('Your session ended. Please sign in again.');
    showMessage(actionMessage, 'error', err.message);
    loadQueue();
  }
}
incBtn.addEventListener('click', () => act('attention', { direction: 'up' }));
decBtn.addEventListener('click', () => act('attention', { direction: 'down' }));
treatBtn.addEventListener('click', () => act('treat'));
removeBtn.addEventListener('click', () => {
  const sel = entries.find(e => e.entry_id === selectedId);
  act('remove', {}, `Remove ${sel ? sel.name : 'this patient'} from triage?`);
});

document.getElementById('refresh-btn').addEventListener('click', loadQueue);

if (token) showDashboard();