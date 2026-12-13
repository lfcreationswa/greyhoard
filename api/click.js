// Outbound retailer-click counting (fleet pattern, fire-and-forget beacon
// variant). Records network + page + target when a database is present;
// always succeeds silently so a click is never blocked or delayed.
const { query } = require('./_db');

function readBody(req) {
  if (!req.body) return Promise.resolve(null);
  if (typeof req.body === 'object') return Promise.resolve(req.body);
  try { return Promise.resolve(JSON.parse(String(req.body))); } catch { return Promise.resolve(null); }
}

module.exports = async (req, res) => {
  try {
    const q = req.query || {};
    const body = req.method === 'POST' ? (await readBody(req)) || {} : {};
    const network = String(body.network || q.network || '').slice(0, 40);
    const path = String(body.path || q.path || '').slice(0, 300);
    const target = String(body.target || q.target || q.to || '').slice(0, 1000);
    if (network) {
      await query(`CREATE TABLE IF NOT EXISTS greyhoard_clicks (
        id BIGSERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        network TEXT, path TEXT, target TEXT)`);
      await query('INSERT INTO greyhoard_clicks (network, path, target) VALUES ($1,$2,$3)', [network, path, target]);
    }
  } catch { /* never block the click */ }
  res.status(200).json({ ok: true });
};
