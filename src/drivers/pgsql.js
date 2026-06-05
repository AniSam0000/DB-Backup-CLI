// src/drivers/neon.js
import pg from "pg";
import logger from "../utils/logger.js";

export async function testNeonConnection(connectionString) {
  const client = new pg.Client({ connectionString });
  try {
    await client.connect();
    await client.query("SELECT 1"); // Lightweight ping
    logger.info("Neon connection successful!");
    return true;
  } catch (err) {
    logger.error(`Neon connection failed: ${err.message}`);
    return false;
  } finally {
    await client.end();
  }
}
