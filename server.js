// server.js
// CST3106 Assignment #3 - Hospital Triage App
// Node.js + Express + MySQL.  Start with:  node server.js
//
// What this server does
//   * serves the web pages in /public
//   * Patients  : check in (POST /api/checkin) and sign in with name + unique
//                 email to see an approximate wait time (POST /api/signin)
//   * Staff     : sign in (POST /api/admin/login), see the FULL list of patients
//                 (GET /api/admin/queue) and manage it (attention up/down,
//                 start treatment, remove from triage)
//
// Queue order = severity AND time already waited:
//   queue score = necessary_attention (1-10, staff can change it)
//               + 1 point for every QUEUE_AGING_MINUTES waited (max +5)
// Highest score is seen first; ties go to whoever arrived first.

require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const mysql = require('mysql2/promise');

const app = express();
const port = process.env.PORT || 3000;

const ADMIN_PASSCODE = process.env.ADMIN_PASSCODE || '';
const AGING_MINUTES = Number(process.env.QUEUE_AGING_MINUTES) || 30;
const AGING_MAX_BONUS = 5;
const SESSION_HOURS = 8;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// A pool keeps a few connections open and reuses them
const pool = mysql.createPool({
  host:     process.env.DB_HOST     || '127.0.0.1',
  port:     process.env.DB_PORT     || 3306,
  user:     process.env.DB_USER     || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME     || 'hospital_triage',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true            // dates come back as plain text, e.g. "1998-04-12"
});

// ---------------------------------------------------------------- helpers
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);

async function withTransaction(work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const sameText = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

// Which urgency band (Low/Moderate/High/Critical) does an attention value belong to?
async function priorityIdFor(db, attention) {
  const [rows] = await db.query(
    'SELECT priority_id FROM priorities WHERE ? BETWEEN min_attention AND max_attention LIMIT 1',
    [attention]
  );
  if (rows.length === 0) throw new HttpError(500, 'No priority band covers this attention level.');
  return rows[0].priority_id;
}

// ------------------------------------------------------------- the queue
// Loads everyone who is waiting or being treated, ranks the waiting patients
// and works out each one's position and approximate wait.
async function loadQueue(db = pool) {
  const [rows] = await db.query(`
    SELECT  e.entry_id, e.patient_id, e.pain_level, e.necessary_attention,
            e.status, e.submitted_at,
            TIMESTAMPDIFF(MINUTE, e.submitted_at, NOW()) AS minutes_waiting,
            p.first_name, p.last_name, p.email, p.phone, p.date_of_birth,
            i.name AS injury_type,
            pr.name AS priority, pr.avg_treatment_minutes,
            r.room_number
    FROM    triage_entries e
    JOIN    Patient      p  ON p.patient_id     = e.patient_id
    JOIN    injury_types i  ON i.injury_type_id = e.injury_type_id
    JOIN    priorities   pr ON pr.priority_id   = e.priority_id
    LEFT JOIN rooms      r  ON r.room_id        = e.room_id
    WHERE   e.status IN ('waiting', 'in_treatment')`);

  const waiting = rows.filter(r => r.status === 'waiting').map(r => {
    const minutes = Math.max(0, Number(r.minutes_waiting));
    const bonus = Math.min(Math.floor(minutes / AGING_MINUTES), AGING_MAX_BONUS);
    return { ...r, minutes_waiting: minutes, aging_bonus: bonus,
             queue_score: r.necessary_attention + bonus };
  });

  waiting.sort((a, b) =>
    b.queue_score - a.queue_score ||
    (a.submitted_at < b.submitted_at ? -1 : a.submitted_at > b.submitted_at ? 1 : 0) ||
    a.entry_id - b.entry_id);

  // Approximate wait = treatment time of every waiting patient ranked ahead
  let running = 0;
  waiting.forEach((e, index) => {
    e.position = index + 1;
    e.patients_ahead = index;
    e.approx_wait_minutes = running;
    running += Number(e.avg_treatment_minutes);
  });

  const inTreatment = rows.filter(r => r.status === 'in_treatment').map(r => ({
    ...r, minutes_waiting: Math.max(0, Number(r.minutes_waiting)),
    aging_bonus: 0, queue_score: r.necessary_attention,
    position: null, patients_ahead: 0, approx_wait_minutes: 0
  }));

  return { waiting, inTreatment };
}

// ---------------------------------------------------------- patient API
app.get('/api/injury-types', wrap(async (req, res) => {
  const [rows] = await pool.query(
    'SELECT injury_type_id, name FROM injury_types ORDER BY injury_type_id');
  res.json(rows);
}));

// Looks a patient up by name + email and describes their place in the queue
async function waitInfoFor(name, email) {
  const [patients] = await pool.query(
    `SELECT patient_id, first_name, last_name FROM Patient
      WHERE email = ? AND LOWER(CONCAT(first_name, ' ', last_name)) = LOWER(?)`,
    [String(email).trim(), String(name).trim().replace(/\s+/g, ' ')]
  );
  if (patients.length === 0) {
    throw new HttpError(401, 'No patient found with that name and email.');
  }
  const patient = patients[0];
  const who = `${patient.first_name} ${patient.last_name}`;
  const { waiting, inTreatment } = await loadQueue();

  const mine = waiting.find(e => e.patient_id === patient.patient_id);
  if (mine) {
    return {
      patient: who, status: 'waiting',
      position: mine.position,
      patients_ahead: mine.patients_ahead,
      approx_wait_minutes: mine.approx_wait_minutes,
      queue_size: waiting.length,
      priority: mine.priority,
      injury_type: mine.injury_type,
      minutes_waiting: mine.minutes_waiting,
      updated_at: new Date().toISOString()
    };
  }
  const treated = inTreatment.find(e => e.patient_id === patient.patient_id);
  if (treated) {
    return { patient: who, status: 'in_treatment', approx_wait_minutes: 0,
             room: treated.room_number, injury_type: treated.injury_type,
             message: 'You are being treated now.',
             updated_at: new Date().toISOString() };
  }
  return { patient: who, status: 'not_waiting',
           message: 'You are not currently on the waiting list.',
           updated_at: new Date().toISOString() };
}

// Patient sign-in: name + unique identifier (email) -> approximate wait time
app.post('/api/signin', wrap(async (req, res) => {
  const { name, email } = req.body || {};
  if (!name || !email) throw new HttpError(400, 'Please provide both your name and your email.');
  res.json(await waitInfoFor(name, email));
}));

// Patient check-in: creates the patient (if new) and a triage entry
app.post('/api/checkin', wrap(async (req, res) => {
  const b = req.body || {};
  const firstName = String(b.firstName || '').trim().replace(/\s+/g, ' ');
  const lastName  = String(b.lastName  || '').trim().replace(/\s+/g, ' ');
  const email     = String(b.email     || '').trim();
  const dob       = String(b.dateOfBirth || '').trim();
  const phone     = String(b.phone || '').trim() || null;
  const injuryTypeId = Number(b.injuryTypeId);
  const painLevel    = Number(b.painLevel);

  // ---- validation
  if (!firstName || firstName.length > 50) throw new HttpError(400, 'Please enter a first name (max 50 characters).');
  if (!lastName  || lastName.length  > 50) throw new HttpError(400, 'Please enter a last name (max 50 characters).');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 100) {
    throw new HttpError(400, 'Please enter a valid email address.');
  }
  const dobDate = new Date(dob + 'T00:00:00');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || isNaN(dobDate) ||
      dobDate > new Date() || dobDate.getFullYear() < 1900) {
    throw new HttpError(400, 'Please enter a valid date of birth.');
  }
  if (phone && phone.length > 20) throw new HttpError(400, 'Phone number is too long (max 20 characters).');
  if (!Number.isInteger(injuryTypeId)) throw new HttpError(400, 'Please choose a type of injury.');
  if (!Number.isInteger(painLevel) || painLevel < 1 || painLevel > 10) {
    throw new HttpError(400, 'Pain level must be a whole number from 1 to 10.');
  }

  const entryId = await withTransaction(async conn => {
    const [injury] = await conn.query(
      'SELECT injury_type_id FROM injury_types WHERE injury_type_id = ?', [injuryTypeId]);
    if (injury.length === 0) throw new HttpError(400, 'That type of injury does not exist.');

    // Find or create the patient. The email is the unique identifier.
    const [existing] = await conn.query(
      'SELECT patient_id, first_name, last_name FROM Patient WHERE email = ? FOR UPDATE', [email]);
    let patientId;
    if (existing.length > 0) {
      const p = existing[0];
      if (!sameText(`${p.first_name} ${p.last_name}`, `${firstName} ${lastName}`)) {
        throw new HttpError(409, 'That email is already registered under a different name.');
      }
      patientId = p.patient_id;
    } else {
      const [ins] = await conn.query(
        'INSERT INTO Patient (first_name, last_name, email, date_of_birth, phone) VALUES (?, ?, ?, ?, ?)',
        [firstName, lastName, email, dob, phone]);
      patientId = ins.insertId;
    }

    const [active] = await conn.query(
      `SELECT entry_id FROM triage_entries
        WHERE patient_id = ? AND status IN ('waiting', 'in_treatment')`, [patientId]);
    if (active.length > 0) {
      throw new HttpError(409, 'You are already on the waiting list. Use "My wait time" to see your place in line.');
    }

    // The patient's pain level is the starting attention level; staff can adjust it later
    const priorityId = await priorityIdFor(conn, painLevel);
    const [entry] = await conn.query(
      `INSERT INTO triage_entries
         (patient_id, injury_type_id, priority_id, pain_level, necessary_attention, status)
       VALUES (?, ?, ?, ?, ?, 'waiting')`,
      [patientId, injuryTypeId, priorityId, painLevel, painLevel]);
    return entry.insertId;
  });

  res.status(201).json({
    message: 'You are checked in.',
    entry_id: entryId,
    wait: await waitInfoFor(`${firstName} ${lastName}`, email)
  });
}));

// ------------------------------------------------------------ staff API
const sessions = new Map();     // token -> { staffId, name, expires }

function sameSecret(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function requireStaff(req, res, next) {
  const header = req.get('Authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const session = sessions.get(token);
  if (!session || session.expires < Date.now()) {
    sessions.delete(token);
    return res.status(401).json({ error: 'Please sign in as staff.' });
  }
  req.staff = session;
  next();
}

app.post('/api/admin/login', wrap(async (req, res) => {
  const { username, passcode } = req.body || {};
  if (!ADMIN_PASSCODE) {
    throw new HttpError(500, 'Staff sign-in is not set up. Add ADMIN_PASSCODE to the .env file.');
  }
  if (!username || !passcode) throw new HttpError(400, 'Please enter your username and passcode.');

  const [rows] = await pool.query(
    'SELECT staff_id, full_name, role FROM staff WHERE username = ?', [String(username).trim()]);
  if (rows.length === 0 || !sameSecret(passcode, ADMIN_PASSCODE)) {
    throw new HttpError(401, 'Wrong username or passcode.');
  }
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { staffId: rows[0].staff_id, name: rows[0].full_name,
                        expires: Date.now() + SESSION_HOURS * 3600 * 1000 });
  res.json({ token, name: rows[0].full_name, role: rows[0].role });
}));

app.post('/api/admin/logout', requireStaff, (req, res) => {
  const token = (req.get('Authorization') || '').slice(7);
  sessions.delete(token);
  res.json({ ok: true });
});

// The FULL list of patients: waiting (ranked) followed by those being treated
app.get('/api/admin/queue', requireStaff, wrap(async (req, res) => {
  const { waiting, inTreatment } = await loadQueue();
  const shape = e => ({
    entry_id: e.entry_id, patient_id: e.patient_id,
    name: `${e.first_name} ${e.last_name}`, email: e.email, phone: e.phone,
    date_of_birth: e.date_of_birth, injury_type: e.injury_type,
    pain_level: e.pain_level, necessary_attention: e.necessary_attention,
    aging_bonus: e.aging_bonus, queue_score: e.queue_score,
    priority: e.priority, minutes_waiting: e.minutes_waiting,
    status: e.status, room: e.room_number, position: e.position,
    approx_wait_minutes: e.approx_wait_minutes
  });
  res.json({
    staff: req.staff.name,
    aging_minutes: AGING_MINUTES,
    summary: {
      waiting: waiting.length,
      in_treatment: inTreatment.length,
      longest_wait_minutes: waiting.reduce((m, e) => Math.max(m, e.minutes_waiting), 0)
    },
    entries: [...waiting, ...inTreatment].map(shape)
  });
}));

// Increase / decrease necessary attention (recorded in attention_log)
app.post('/api/admin/entries/:id/attention', requireStaff, wrap(async (req, res) => {
  const id = Number(req.params.id);
  const direction = (req.body || {}).direction;
  if (!Number.isInteger(id)) throw new HttpError(400, 'Invalid entry.');
  if (direction !== 'up' && direction !== 'down') {
    throw new HttpError(400, 'Direction must be "up" or "down".');
  }

  const result = await withTransaction(async conn => {
    const [rows] = await conn.query(
      'SELECT necessary_attention, status FROM triage_entries WHERE entry_id = ? FOR UPDATE', [id]);
    if (rows.length === 0) throw new HttpError(404, 'That entry no longer exists.');
    if (rows[0].status !== 'waiting') throw new HttpError(409, 'Only waiting patients can be re-prioritised.');

    const oldValue = rows[0].necessary_attention;
    const newValue = clamp(oldValue + (direction === 'up' ? 1 : -1), 1, 10);
    if (newValue === oldValue) {
      return { entry_id: id, old_value: oldValue, new_value: newValue,
               message: `Attention is already at the ${direction === 'up' ? 'maximum (10)' : 'minimum (1)'}.` };
    }
    const priorityId = await priorityIdFor(conn, newValue);
    await conn.query(
      'UPDATE triage_entries SET necessary_attention = ?, priority_id = ? WHERE entry_id = ?',
      [newValue, priorityId, id]);
    await conn.query(
      'INSERT INTO attention_log (entry_id, staff_id, old_value, new_value) VALUES (?, ?, ?, ?)',
      [id, req.staff.staffId, oldValue, newValue]);
    return { entry_id: id, old_value: oldValue, new_value: newValue,
             message: `Attention changed from ${oldValue} to ${newValue}.` };
  });
  res.json(result);
}));

// Start treatment: waiting -> in_treatment (and take a free room if there is one)
app.post('/api/admin/entries/:id/treat', requireStaff, wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new HttpError(400, 'Invalid entry.');

  const result = await withTransaction(async conn => {
    const [rows] = await conn.query(
      'SELECT status FROM triage_entries WHERE entry_id = ? FOR UPDATE', [id]);
    if (rows.length === 0) throw new HttpError(404, 'That entry no longer exists.');
    if (rows[0].status !== 'waiting') throw new HttpError(409, 'This patient is not waiting.');

    const [rooms] = await conn.query(
      'SELECT room_id, room_number FROM rooms WHERE is_available = TRUE ORDER BY room_id LIMIT 1 FOR UPDATE');
    let roomId = null, roomNumber = null;
    if (rooms.length > 0) {
      roomId = rooms[0].room_id; roomNumber = rooms[0].room_number;
      await conn.query('UPDATE rooms SET is_available = FALSE WHERE room_id = ?', [roomId]);
    }
    await conn.query(
      "UPDATE triage_entries SET status = 'in_treatment', room_id = ? WHERE entry_id = ?", [roomId, id]);
    return { entry_id: id, room: roomNumber,
             message: roomNumber ? `Treatment started in room ${roomNumber}.`
                                 : 'Treatment started (no room was free).' };
  });
  res.json(result);
}));

// Remove from triage (patient has been seen or has left); frees their room
app.post('/api/admin/entries/:id/remove', requireStaff, wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new HttpError(400, 'Invalid entry.');

  await withTransaction(async conn => {
    const [rows] = await conn.query(
      'SELECT status, room_id FROM triage_entries WHERE entry_id = ? FOR UPDATE', [id]);
    if (rows.length === 0) throw new HttpError(404, 'That entry no longer exists.');
    if (rows[0].status === 'removed') throw new HttpError(409, 'Already removed.');
    if (rows[0].room_id) {
      await conn.query('UPDATE rooms SET is_available = TRUE WHERE room_id = ?', [rows[0].room_id]);
    }
    await conn.query("UPDATE triage_entries SET status = 'removed' WHERE entry_id = ?", [id]);
  });
  res.json({ entry_id: id, message: 'Patient removed from triage.' });
}));

// ------------------------------------------------------------- errors
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err && err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ error: 'That email is already registered.' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid request.' });
  }
  console.error('Server error:', err);
  res.status(500).json({ error: 'Server error. Please try again.' });
});

app.listen(port, () => {
  console.log(`Hospital Triage running at http://localhost:${port}`);
});