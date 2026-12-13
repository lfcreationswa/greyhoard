// Shared lazy pg Pool singleton (fleet lookup-core pattern). Every caller
// tolerates a missing DATABASE_URL: no pool, no writes, zero counts - the
// endpoints record for real the moment DATABASE_URL appears on the project.
let pool = null;
function getPool() {
  if (!process.env.DATABASE_URL) return null;
  if (!pool) {
    const { Pool } = require('pg');
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false }, // Neon requires TLS
      max: 5,
    });
  }
  return pool;
}
async function query(text, params) {
  const p = getPool();
  if (!p) return null;
  try {
    const res = await p.query(text, params || []);
    return res.rows;
  } catch (err) {
    console.error('[db] query failed:', err && err.message);
    return null;
  }
}
module.exports = { getPool, query };
