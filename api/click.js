// Outbound retailer-click counting (fleet pattern, fire-and-forget beacon
// variant). Hardened Dec 21, 2026 (code audit finding 6, from the Dec 19
// click audit): POST only, obvious bots skipped (same filter as
// api/track.js), retailer names whitelisted to the networks the site
// actually links, and a one-way hash of IP + user agent is stored for
// attribution so fake clicks can be cleaned up. Always succeeds silently
// so a click is never blocked or delayed.
const { createHash } = require('crypto');
const { query } = require('./_db');
const BOT_UA = /bot|crawl|spider|slurp|curl|wget|python-requests|headless|preview|monitor|pingdom|uptimerobot/i;
// Retailer/network names as emitted by the app's data-retailer attributes
// (catalog retailer rows) plus the fixed sponsored networks.
const NETWORKS = new Set(['Games Workshop', 'Amazon', 'Miniature Market', 'Noble Knight Games',
  'Element Games (UK)', 'Walmart', 'eBay', 'Cardhaus Games', 'Gilded Raven Games',
  'Resale (Miniswap)', 'Rogue Traders Gaming', 'Treasure Trove Keep', 'Pangaea Gaming',
  'Brookhurst Hobbies', 'Hometown Comics & Games', 'Frontline Gaming',
  'US FLGS stores (Brookhurst Hobbies / WargamesUSA / Flipside Gaming)', 'Dicehead Games',
  'Armada Games', 'Gootzy Gaming', 'Castle of Games', 'Flipside Gaming', 'Level One Game Shop',
  'Nexus Tabletop Games', 'PF Comics', 'Misfit Games', 'On Board Gaming', 'Golden Rhino Games',
  'Sabre Games', 'GameNerdz', 'Beach RC', 'TCB Games', 'BattlePub Games', 'Second City Games',
  'Hobby Gamez', 'Loot Card Shop', 'Collectible Squids', 'War Games USA', 'CMO Games',
  'Hard Knox Games', 'Shuffle and Cut Games', 'Games of Berkeley', 'GameRealm', 'Game Bunker',
  "Not Just Gamin'", 'Unplugged Game Store', 'Gamers Guild AZ', 'Herrick Games', 'Lazarus Games',
  'Warpfire Minis', 'Tabletop Heaven', 'Gamers Guild USA', 'Gamers N Geeks', 'Audible']);

function readBody(req) {
  if (!req.body) return Promise.resolve(null);
  if (typeof req.body === 'object') return Promise.resolve(req.body);
  try { return Promise.resolve(JSON.parse(String(req.body))); } catch { return Promise.resolve(null); }
}

module.exports = async (req, res) => {
  try {
    if (req.method === 'POST') {
      const ua = req.headers['user-agent'] || '';
      if (!BOT_UA.test(ua)) {
        const body = (await readBody(req)) || {};
        const network = String(body.network || '').slice(0, 80);
        const path = String(body.path || '').slice(0, 300);
        const target = String(body.target || '').slice(0, 1000);
        if (network && NETWORKS.has(network)) {
          const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
          const visitor = createHash('sha256').update(`${ip}|${ua}`).digest('hex').slice(0, 32);
          await query(`CREATE TABLE IF NOT EXISTS greyhoard_clicks (
            id BIGSERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            network TEXT, path TEXT, target TEXT)`);
          await query(`ALTER TABLE greyhoard_clicks ADD COLUMN IF NOT EXISTS visitor TEXT`);
          await query('INSERT INTO greyhoard_clicks (network, path, target, visitor) VALUES ($1,$2,$3,$4)', [network, path, target, visitor]);
        }
      }
    }
  } catch { /* never block the click */ }
  res.status(200).json({ ok: true });
};
