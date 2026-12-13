// wait.js - patient sign-in and approximate wait time
const REFRESH_SECONDS = 20;

const signinCard = document.getElementById('signin-card');
const signinForm = document.getElementById('signin-form');
const messageBox = document.getElementById('signin-message');
const resultCard = document.getElementById('wait-result');
const signinBtn = document.getElementById('signin-btn');

let credentials = null;
let timer = null;

function render(w) {
  signinCard.hidden = true;
  resultCard.hidden = false;
  document.getElementById('who').textContent = w.patient;

  const waiting = w.status === 'waiting';
  document.getElementById('waiting-view').hidden = !waiting;
  const note = document.getElementById('status-note');
  note.hidden = waiting;

  if (waiting) {
    document.getElementById('wait-big').textContent = formatMinutes(w.approx_wait_minutes);
    document.getElementById('fact-ahead').textContent = w.patients_ahead;
    document.getElementById('fact-position').textContent = `${w.position} of ${w.queue_size}`;
    document.getElementById('fact-waited').textContent = formatMinutes(w.minutes_waiting) === 'No wait' ? '0 min' : formatMinutes(w.minutes_waiting);
    const badge = document.getElementById('fact-priority');
    badge.textContent = w.priority;
    badge.className = 'badge ' + String(w.priority).toLowerCase();
  } else if (w.status === 'in_treatment') {
    note.className = 'message success';
    note.textContent = w.message + (w.room ? ` Please go to room ${w.room}.` : '');
  } else {
    note.className = 'message info';
    note.textContent = w.message + ' If you just arrived, please check in first.';
  }
  document.getElementById('updated').textContent =
    'Updated ' + new Date(w.updated_at).toLocaleTimeString() + ` · refreshes every ${REFRESH_SECONDS} seconds`;
}

async function load(showErrors) {
  try {
    const w = await api('/api/signin', { method: 'POST', body: JSON.stringify(credentials) });
    sessionStorage.setItem('triageSignIn', JSON.stringify(credentials));
    hideMessage(messageBox);
    render(w);
    if (!timer) timer = setInterval(() => load(false), REFRESH_SECONDS * 1000);
    return true;
  } catch (err) {
    if (showErrors) showMessage(messageBox, 'error', err.message);
    else document.getElementById('updated').textContent = '⚠️ ' + err.message + ' Trying again soon…';
    return false;
  }
}

signinForm.addEventListener('submit', async e => {
  e.preventDefault();
  credentials = { name: document.getElementById('name').value.trim(), email: document.getElementById('email').value.trim() };
  signinBtn.disabled = true;
  signinBtn.textContent = 'Signing in…';
  await load(true);
  signinBtn.disabled = false;
  signinBtn.textContent = 'Show my wait time';
});

document.getElementById('refresh-btn').addEventListener('click', () => load(false));

function signOut() {
  clearInterval(timer); timer = null; credentials = null;
  sessionStorage.removeItem('triageSignIn');
  resultCard.hidden = true;
  signinCard.hidden = false;
  signinForm.reset();
  hideMessage(messageBox);
}
document.getElementById('signout-btn').addEventListener('click', signOut);
document.getElementById('menu-signout').addEventListener('click', signOut);

// Coming from the check-in page (or a refresh)? Sign in automatically.
const saved = sessionStorage.getItem('triageSignIn');
if (saved) {
  try { credentials = JSON.parse(saved); load(false); } catch (e) { sessionStorage.removeItem('triageSignIn'); }
}