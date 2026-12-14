const { Pool, types } = require("pg");

// numeric/bigint -> number, DATE tetap string "YYYY-MM-DD" (hindari geser zona waktu)
types.setTypeParser(20, (v) => parseInt(v, 10));
types.setTypeParser(1700, (v) => parseFloat(v));
types.setTypeParser(1082, (v) => v);

const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL })
  : new Pool({
      host: process.env.DB_HOST || "localhost",
      port: Number(process.env.DB_PORT || 5432),
      database: process.env.DB_NAME || "db_kos",
      user: process.env.DB_USER || "postgres",
      password: process.env.DB_PASSWORD,
    });

// Helper transaksi: BEGIN ... COMMIT / ROLLBACK
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = pool;
module.exports.tx = tx;
