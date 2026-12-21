// Price history tracker (Luke approved Dec 11, 2026). GET returns recorded
// observations for one box plus the daily best tracked US price. POST is the
// sweep write path, guarded by SWEEP_SECRET; Amazon rows are always rejected
// (Amazon prices are never recorded or printed). DB-optional like the other
// endpoints: GET answers an empty series, POST answers 503 so the sweep
// knows the write did not land.
const { query } = require('./_db');

const CREATE = `CREATE TABLE IF NOT EXISTS price_history (
  id BIGSERIAL PRIMARY KEY,
  box_id TEXT NOT NULL,
  retailer TEXT NOT NULL,
  price NUMERIC NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  in_stock BOOLEAN NOT NULL DEFAULT true,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  url TEXT)`;

function readBody(req) {
  if (!req.body) return null;
  if (typeof req.body === 'object') return req.body;
  try { return JSON.parse(String(req.body)); } catch { return null; }
}

function validObservation(o) {
  if (!o || typeof o !== 'object') return null;
  const box_id = String(o.box_id || '').trim();
  const retailer = String(o.retailer || '').trim();
  const price = Number(o.price);
  if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(box_id)) return null;
  if (!retailer || retailer.length > 80) return null;
  if (/amazon/i.test(retailer)) return null;
  if (!isFinite(price) || price <= 0 || price > 100000) return null;
  const currency = String(o.currency || 'USD').trim().toUpperCase().slice(0, 3) || 'USD';
  const in_stock = o.in_stock === undefined ? true : !!o.in_stock;
  let checked_at = null;
  if (o.checked_at) {
    const d = new Date(o.checked_at);
    if (isNaN(d.getTime())) return null;
    checked_at = d.toISOString();
  }
  const url = o.url ? String(o.url).slice(0, 1000) : null;
  if (url && /amazon\./i.test(url)) return null;
  return { box_id, retailer, price, currency, in_stock, checked_at, url };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'POST') {
    const secret = process.env.SWEEP_SECRET;
    if (!secret) return res.status(503).json({ ok: false, error: 'sweep writes disabled' });
    if ((req.headers['x-sweep-secret'] || '') !== secret) {
      return res.status(401).json({ ok: false, error: 'unauthorized' });
    }
    const body = readBody(req);
    let list = [];
    if (Array.isArray(body)) list = body;
    else if (body && Array.isArray(body.observations)) list = body.observations;
    else if (body) list = [body];
    if (list.length > 1000) list = list.slice(0, 1000);
    const rows = list.map(validObservation);
    const good = rows.filter(Boolean);
    const rejected = rows.length - good.length;
    if (!good.length) return res.status(200).json({ ok: true, inserted: 0, rejected });
    const created = await query(CREATE);
    if (created === null) return res.status(503).json({ ok: false, error: 'database unavailable' });
    let inserted = 0;
    for (const r of good) {
      const out = await query(
        `INSERT INTO price_history (box_id, retailer, price, currency, in_stock, checked_at, url)
         VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, now()), $7) RETURNING id`,
        [r.box_id, r.retailer, r.price, r.currency, r.in_stock, r.checked_at, r.url]);
      if (out === null) return res.status(503).json({ ok: false, error: 'database unavailable', inserted, rejected });
      inserted++;
    }
    return res.status(200).json({ ok: true, inserted, rejected });
  }
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'method not allowed' });
  // Read path hardened Dec 21, 2026 (code audit finding 5): the full
  // observation trail is only returned to the sweep secret holder; public
  // callers get the daily-best aggregate the hidden display needs.
  const fullAccess = !!process.env.SWEEP_SECRET && (req.headers['x-sweep-secret'] || '') === process.env.SWEEP_SECRET;
  const box = String((req.query && req.query.box) || '').trim();
  const empty = { ok: true, box, available: false, rows: [], dailyBest: [], lastChecked: null, trackingSince: '2026-12' };
  if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(box)) return res.status(200).json(empty);
  try {
    const created = await query(CREATE);
    if (created === null) return res.status(200).json(empty);
    const rows = await query(
      `SELECT retailer, price, currency, in_stock, checked_at, url FROM price_history
       WHERE box_id = $1 ORDER BY checked_at ASC LIMIT 2000`, [box]);
    if (rows === null) return res.status(200).json(empty);
    const daily = await query(
      `SELECT DISTINCT ON (day) day, price, retailer FROM (
         SELECT (checked_at AT TIME ZONE 'America/Los_Angeles')::date AS day, price, retailer
         FROM price_history
         WHERE box_id = $1 AND in_stock AND currency = 'USD'
       ) s ORDER BY day ASC, price ASC`, [box]);
    const outRows = fullAccess ? rows.map((r) => ({
      retailer: r.retailer,
      price: Number(r.price),
      currency: r.currency,
      in_stock: !!r.in_stock,
      checked_at: r.checked_at instanceof Date ? r.checked_at.toISOString() : String(r.checked_at),
      url: r.url || null,
    })) : [];
    const dailyBest = (daily || []).map((r) => ({
      day: r.day instanceof Date ? r.day.toISOString().slice(0, 10) : String(r.day).slice(0, 10),
      price: Number(r.price),
      retailer: r.retailer,
    }));
    return res.status(200).json({
      ok: true,
      box,
      available: true,
      rows: outRows,
      dailyBest,
      lastChecked: outRows.length ? outRows[outRows.length - 1].checked_at : null,
      trackingSince: '2026-12',
    });
  } catch {
    return res.status(200).json(empty);
  }
};
