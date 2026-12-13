// common.js - small helpers shared by every page
async function api(url, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  let res;
  try { res = await fetch(url, { ...options, headers }); }
  catch (e) { throw new Error('Cannot reach the server. Is it running?'); }
  let data = null;
  try { data = await res.json(); } catch (e) {}
  if (!res.ok) {
    const err = new Error((data && data.error) || 'Something went wrong. Please try again.');
    err.status = res.status;
    throw err;
  }
  return data;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function levelFor(n) {
  if (n <= 3) return 'low';
  if (n <= 6) return 'moderate';
  if (n <= 8) return 'high';
  return 'critical';
}

function formatMinutes(m) {
  m = Math.max(0, Math.round(Number(m) || 0));
  if (m === 0) return 'No wait';
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

function showMessage(el, type, text) {
  el.className = 'message ' + type;
  el.textContent = text;
  el.hidden = false;
}
function hideMessage(el) { el.hidden = true; el.textContent = ''; }