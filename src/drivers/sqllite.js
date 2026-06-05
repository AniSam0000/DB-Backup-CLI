// src/drivers/sqlite.js
import fs from "fs";
import path from "path";
import logger from "../utils/logger.js";

export function testSqliteConnection(dbPath) {
  const absolutePath = path.resolve(dbPath);

  if (!fs.existsSync(absolutePath)) {
    logger.error(`SQLite file not found at: ${absolutePath}`);
    return false;
  }

  try {
    // Attempt to access/read the file
    fs.accessSync(absolutePath, fs.constants.R_OK | fs.constants.W_OK);
    logger.info("SQLite database file accessible!");
    return true;
  } catch (err) {
    logger.error(`SQLite file access error: ${err.message}`);
    return false;
  }
}
