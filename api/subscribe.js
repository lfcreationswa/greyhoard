// Blog subscribe capture (fleet pattern; mirrors api/track.js). Validates a
// plausible email and stores it in greyhoard_subscribers when a database is
// present. Answers 200 {ok:true} for valid input whether or not DATABASE_URL
// is attached, so the form never breaks; 400 {ok:false} for invalid email.
const { query } = require('./_db');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readBody(req) {
  if (!req.body) return Promise.resolve(null);
  if (typeof req.body === 'object') return Promise.resolve(req.body);
  try { return Promise.resolve(JSON.parse(String(req.body))); } catch { return Promise.resolve(null); }
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.status(200).json({ ok: true });
    return;
  }
  const body = await readBody(req);
  // Honeypot spam trap (Dec 21, 2026, code audit finding 10): real forms
  // never fill the hidden "website" field; bots do. Answer 200 and store
  // nothing so the trap stays invisible.
  if (body && String(body.website || '').trim()) {
    res.status(200).json({ ok: true });
    return;
  }
  const email = String((body && body.email) || '').trim();
  const source = String((body && body.source) || '').slice(0, 40);
  if (email.length > 254 || !EMAIL.test(email)) {
    res.status(400).json({ ok: false });
    return;
  }
  try {
    await query(`CREATE TABLE IF NOT EXISTS greyhoard_subscribers (
      id SERIAL PRIMARY KEY, email TEXT UNIQUE, source TEXT, created_at TIMESTAMPTZ DEFAULT now())`);
    await query('INSERT INTO greyhoard_subscribers (email, source) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING',
      [email, source || null]);
  } catch { /* capture must never break the form */ }
  res.status(200).json({ ok: true });
};
