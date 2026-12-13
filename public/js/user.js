// user.js - patient check-in page
const EMOJI = { 'Head': '🧠', 'Heart': '❤️', 'Lung': '🫁', 'Neck': '🧍',
                'Stomach': '🤢', 'Bone or Muscle': '🦴', 'Burn or Cut': '🩹' };

let injuryTypeId = null;
let painLevel = null;

const form = document.getElementById('checkin-form');
const injuryGroup = document.getElementById('injury-group');
const painGroup = document.getElementById('pain-group');
const submitBtn = document.getElementById('submit-btn');
const messageBox = document.getElementById('form-message');
const resultCard = document.getElementById('result-card');
const dobInput = document.getElementById('dob');

dobInput.max = new Date().toISOString().slice(0, 10);   // no future birth dates

function refreshSubmit() { submitBtn.disabled = !(injuryTypeId && painLevel); }

function selectOne(group, target) {
  group.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', 'false'));
  target.setAttribute('aria-pressed', 'true');
}

// Pain scale 1-10
for (let i = 1; i <= 10; i++) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pain-btn';
  b.textContent = i;
  b.dataset.value = i;
  b.dataset.level = levelFor(i);
  b.setAttribute('aria-pressed', 'false');
  b.setAttribute('aria-label', `Pain level ${i} of 10`);
  painGroup.appendChild(b);
}
painGroup.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  painLevel = Number(b.dataset.value);
  selectOne(painGroup, b);
  refreshSubmit();
});

// Injury types come from the database
async function loadInjuryTypes() {
  try {
    const types = await api('/api/injury-types');
    injuryGroup.innerHTML = types.map(t => `
      <button type="button" class="chip" aria-pressed="false" data-id="${esc(t.injury_type_id)}">
        <span aria-hidden="true">${EMOJI[t.name] || '🩺'}</span> ${esc(t.name)}
      </button>`).join('');
  } catch (err) {
    injuryGroup.textContent = '';
    showMessage(messageBox, 'error', err.message);
  }
}
injuryGroup.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  injuryTypeId = Number(b.dataset.id);
  selectOne(injuryGroup, b);
  refreshSubmit();
});

form.addEventListener('submit', async e => {
  e.preventDefault();
  hideMessage(messageBox);
  submitBtn.disabled = true;
  submitBtn.textContent = 'Submitting…';

  const firstName = form.firstName.value.trim();
  const lastName = form.lastName.value.trim();
  const email = form.email.value.trim();

  try {
    const data = await api('/api/checkin', {
      method: 'POST',
      body: JSON.stringify({
        firstName, lastName, email,
        dateOfBirth: form.dateOfBirth.value,
        phone: form.phone.value.trim(),
        injuryTypeId, painLevel
      })
    });
    // Remember the sign-in so "My wait time" opens straight away
    sessionStorage.setItem('triageSignIn', JSON.stringify({ name: `${firstName} ${lastName}`, email }));
    showResult(data.wait);
  } catch (err) {
    showMessage(messageBox, 'error', err.message);
    submitBtn.textContent = 'Submit Entry';
    refreshSubmit();
  }
});

function showResult(w) {
  form.hidden = true;
  document.getElementById('intro').hidden = true;
  resultCard.hidden = false;
  document.getElementById('result-name').textContent = w.patient;
  document.getElementById('result-wait').textContent = formatMinutes(w.approx_wait_minutes);
  document.getElementById('result-ahead').textContent = w.patients_ahead;
  document.getElementById('result-position').textContent = `${w.position} of ${w.queue_size}`;
  const badge = document.getElementById('result-priority');
  badge.textContent = w.priority;
  badge.className = 'badge ' + (w.priority || '').toLowerCase();
  resultCard.focus();
}

loadInjuryTypes();