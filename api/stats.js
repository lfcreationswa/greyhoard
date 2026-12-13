// Canonical /api/stats (fleet contract). Public counts only; CORS on so the
// morning brief and the Website Dashboard can read it cross-origin. Zeros -
// never an error - when no database is configured or the tables are absent.
const { query } = require('./_db');

const EMPTY = {
  site: 'greyhoard.com',
  yesterday: { visitors: 0, pageViews: 0 },
  last7Days: { visitors: 0 },
  previous7Days: { visitors: 0, pageViews: 0 },
  topPagesYesterday: [],
  clicksYesterday: [],
};

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  let payload = EMPTY;
  try {
    const rows = await query(
      `SELECT
         (SELECT COUNT(DISTINCT visitor) FROM greyhoard_page_views WHERE (created_at AT TIME ZONE 'America/Los_Angeles')::date = (now() AT TIME ZONE 'America/Los_Angeles')::date - 1) AS y_visitors,
         (SELECT COUNT(*) FROM greyhoard_page_views WHERE (created_at AT TIME ZONE 'America/Los_Angeles')::date = (now() AT TIME ZONE 'America/Los_Angeles')::date - 1) AS y_views,
         (SELECT COUNT(DISTINCT visitor) FROM greyhoard_page_views WHERE created_at > now() - interval '7 days') AS w_visitors,
         (SELECT COUNT(DISTINCT visitor) FROM greyhoard_page_views WHERE created_at > now() - interval '14 days' AND created_at <= now() - interval '7 days') AS p_visitors,
         (SELECT COUNT(*) FROM greyhoard_page_views WHERE created_at > now() - interval '14 days' AND created_at <= now() - interval '7 days') AS p_views`);
    if (rows && rows[0]) {
      const top = (await query(
        `SELECT path, COUNT(*) AS views FROM greyhoard_page_views
          WHERE (created_at AT TIME ZONE 'America/Los_Angeles')::date = (now() AT TIME ZONE 'America/Los_Angeles')::date - 1
          GROUP BY path ORDER BY views DESC LIMIT 5`)) || [];
      const clicks = (await query(
        `SELECT network, COUNT(*) AS clicks FROM greyhoard_clicks
          WHERE (created_at AT TIME ZONE 'America/Los_Angeles')::date = (now() AT TIME ZONE 'America/Los_Angeles')::date - 1
          GROUP BY network ORDER BY clicks DESC LIMIT 10`)) || [];
      const r = rows[0];
      payload = {
        site: 'greyhoard.com',
        yesterday: { visitors: Number(r.y_visitors || 0), pageViews: Number(r.y_views || 0) },
        last7Days: { visitors: Number(r.w_visitors || 0) },
        previous7Days: { visitors: Number(r.p_visitors || 0), pageViews: Number(r.p_views || 0) },
        topPagesYesterday: top.map((t) => ({ path: t.path, views: Number(t.views) })),
        clicksYesterday: clicks.map((c) => ({ network: c.network, clicks: Number(c.clicks) })),
      };
    }
  } catch { payload = EMPTY; }
  res.status(200).json(payload);
};
