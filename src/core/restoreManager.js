import fs from "fs";
import readline from "readline";
import logger from "../utils/logger.js";
import { MongoClient } from "mongodb";
import pg from "pg";
import Database from "better-sqlite3";

/**
 * RestoreManager Class
 *
 * Manages all restore operations for multiple database types
 */
export class RestoreManager {
  /**
   * Constructor
   * @param {object} config - Configuration object containing database URIs
   * @param {string} config.atlasUri - MongoDB Atlas connection URI
   * @param {string} config.neonUri - Neon PostgreSQL connection string
   * @param {string} config.sqlitePath - Path to SQLite database file
   */
  constructor(config) {
    this.config = config;
  }

  /**
   * Restore a backup for MongoDB Atlas
   *
   * @async
   * @param {string} backupPath - Path to the .jsonl backup file
   * @returns {Promise<object>} Restore result with status
   */
  async restoreMongoDB(backupPath) {
    logger.info(`Starting MongoDB restore from: ${backupPath}`);

    const client = new MongoClient(this.config.atlasUri);

    try {
      if (!fs.existsSync(backupPath)) {
        throw new Error(`Backup file not found: ${backupPath}`);
      }

      // Infer metadata path
      const metadataPath = backupPath.replace(".jsonl", "_metadata.json");
      if (!fs.existsSync(metadataPath)) {
        throw new Error(`Metadata file not found: ${metadataPath}`);
      }

      const metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8"));
      await client.connect();
      const database = client.db(metadata.database);

      // Process the JSONL file stream line by line
      const fileStream = fs.createReadStream(backupPath);
      const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
      });

      const BATCH_SIZE = 1000;
      let currentBatch = [];
      let currentCollection = null;
      let totalRestored = 0;

      for await (const line of rl) {
        if (!line.trim()) continue;
        
        const parsed = JSON.parse(line);
        const collectionName = parsed.collection;
        const doc = parsed.document;

        if (!collectionName || !doc) {
          throw new Error("Invalid backup format. Expected { collection, document } format in JSONL.");
        }

        // If collection changes and we have pending documents, insert them
        if (currentCollection !== collectionName && currentBatch.length > 0) {
          const collection = database.collection(currentCollection);
          await collection.insertMany(currentBatch);
          logger.info(`Restored ${currentBatch.length} documents to collection: ${currentCollection}`);
          totalRestored += currentBatch.length;
          currentBatch = [];
        }

        currentCollection = collectionName;
        currentBatch.push(doc);

        // Insert in batches
        if (currentBatch.length >= BATCH_SIZE) {
          const collection = database.collection(currentCollection);
          await collection.insertMany(currentBatch);
          totalRestored += currentBatch.length;
          currentBatch = [];
        }
      }

      // Insert any remaining documents
      if (currentBatch.length > 0 && currentCollection) {
        const collection = database.collection(currentCollection);
        await collection.insertMany(currentBatch);
        totalRestored += currentBatch.length;
        logger.info(`Restored ${currentBatch.length} documents to collection: ${currentCollection}`);
      }

      logger.info(`MongoDB restore completed successfully. Total docs restored: ${totalRestored}`);
      return { success: true, message: "MongoDB restore completed", totalRestored };
    } catch (error) {
      logger.error(`MongoDB restore failed: ${error.message}`);
      return { success: false, error: error.message };
    } finally {
      await client.close();
    }
  }

  /**
   * Restore a backup for Neon PostgreSQL
   *
   * @async
   * @param {string} backupPath - Path to the .jsonl backup file
   * @returns {Promise<object>} Restore result with status
   */
  async restoreNeon(backupPath) {
    logger.info(`Starting Neon PostgreSQL restore from: ${backupPath}`);
    const client = new pg.Client({ connectionString: this.config.neonUri });

    try {
      if (!fs.existsSync(backupPath)) {
        throw new Error(`Backup file not found: ${backupPath}`);
      }

      await client.connect();

      // Read JSONL file line by line
      const fileStream = fs.createReadStream(backupPath);
      const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
      });

      let totalRestored = 0;

      for await (const line of rl) {
        if (!line.trim()) continue;
        
        const parsed = JSON.parse(line);
        const tableName = parsed.table;
        const row = parsed.row;

        if (!tableName || !row) {
          throw new Error("Invalid backup format. Expected { table, row } in JSONL.");
        }

        // Dynamically build the INSERT query for the row
        const columns = Object.keys(row);
        const values = Object.values(row);
        
        // Example: INSERT INTO "users" ("id", "name") VALUES ($1, $2)
        const placeholders = values.map((_, i) => `$${i + 1}`).join(", ");
        const colNames = columns.map(c => `"${c}"`).join(", ");
        
        const query = `INSERT INTO "${tableName}" (${colNames}) VALUES (${placeholders})`;
        
        // Execute the insert query
        // Note: For massive datasets, bulk inserts would be better, but this works reliably
        await client.query(query, values);
        totalRestored++;
      }

      logger.info(`Neon restore completed successfully. Total rows restored: ${totalRestored}`);
      return { success: true, message: "Neon PostgreSQL restore completed", totalRestored };
    } catch (error) {
      logger.error(`Neon restore failed: ${error.message}`);
      return { success: false, error: error.message };
    } finally {
      await client.end();
    }
  }

  /**
   * Restore a backup for SQLite
   *
   * @async
   * @param {string} backupPath - Path to the .jsonl backup file
   * @returns {Promise<object>} Restore result with status
   */
  async restoreSQLite(backupPath) {
    logger.info(`Starting SQLite restore from: ${backupPath}`);

    let db;
    try {
      if (!fs.existsSync(backupPath)) {
        throw new Error(`Backup file not found: ${backupPath}`);
      }

      // Open SQLite database
      db = new Database(this.config.sqlitePath);

      // Read JSONL file line by line
      const fileStream = fs.createReadStream(backupPath);
      const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
      });

      let totalRestored = 0;

      // Wrap the restore operation in a transaction for performance and safety
      const restoreTransaction = db.transaction((lines) => {
        for (const line of lines) {
          if (!line.trim()) continue;
          
          const parsed = JSON.parse(line);
          const tableName = parsed.table;
          const row = parsed.row;

          if (!tableName || !row) {
            throw new Error("Invalid backup format. Expected { table, row } in JSONL.");
          }

          // Build dynamic insert
          const columns = Object.keys(row);
          const placeholders = columns.map(() => "?").join(", ");
          const colNames = columns.map(c => `"${c}"`).join(", ");
          
          const stmt = db.prepare(`INSERT INTO "${tableName}" (${colNames}) VALUES (${placeholders})`);
          stmt.run(Object.values(row));
          totalRestored++;
        }
      });

      // To avoid loading the entire file into memory, batch the inserts
      const BATCH_SIZE = 1000;
      let batch = [];
      
      for await (const line of rl) {
        batch.push(line);
        if (batch.length >= BATCH_SIZE) {
          restoreTransaction(batch);
          batch = [];
        }
      }
      
      // Process remaining lines
      if (batch.length > 0) {
        restoreTransaction(batch);
      }

      logger.info(`SQLite restore completed successfully. Total rows restored: ${totalRestored}`);
      return { success: true, message: "SQLite restore completed", totalRestored };
    } catch (error) {
      logger.error(`SQLite restore failed: ${error.message}`);
      return { success: false, error: error.message };
    } finally {
      db.close();
    }
  }
}

export default RestoreManager;
