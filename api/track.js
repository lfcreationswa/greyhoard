// First-party pageview counter (fleet pattern; lookup-core template model).
// Stores the path plus a one-way hash of IP + user agent (never the raw IP).
// Obvious bots are skipped. DB-optional: without DATABASE_URL it is a no-op
// that still answers 200 {ok:true}.
const { createHash } = require('crypto');
const { query } = require('./_db');
const BOT_UA = /bot|crawl|spider|slurp|curl|wget|python-requests|headless|preview|monitor|pingdom|uptimerobot/i;

function readBody(req) {
  if (!req.body) return Promise.resolve(null);
  if (typeof req.body === 'object') return Promise.resolve(req.body);
  try { return Promise.resolve(JSON.parse(String(req.body))); } catch { return Promise.resolve(null); }
}

module.exports = async (req, res) => {
  try {
    const ua = req.headers['user-agent'] || '';
    if (!BOT_UA.test(ua)) {
      const body = await readBody(req);
      const path = String((body && body.path) || '').slice(0, 300);
      if (path.startsWith('/')) {
        const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
        const visitor = createHash('sha256').update(`${ip}|${ua}`).digest('hex').slice(0, 32);
        await query(`CREATE TABLE IF NOT EXISTS greyhoard_page_views (
          id BIGSERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), path TEXT, visitor TEXT)`);
        await query('INSERT INTO greyhoard_page_views (path, visitor) VALUES ($1, $2)', [path, visitor]);
      }
    }
  } catch { /* counting must never break the page */ }
  res.status(200).json({ ok: true });
};
