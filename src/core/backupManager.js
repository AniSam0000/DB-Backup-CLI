/**
 * Backup Manager Module
 *
 * This module handles all backup operations for supported databases:
 * - MongoDB Atlas
 * - Neon PostgreSQL
 * - SQLite
 *
 * Responsibilities:
 * - Execute database backups
 * - Manage backup metadata and history
 * - Handle backup file storage and organization
 * - Provide backup status and retrieval
 */

import fs from "fs";
import path from "path";
import { exec } from "child_process";
import { promisify } from "util";
import logger from "../utils/logger.js";
import { MongoClient } from "mongodb";
import pg from "pg";
import Database from "better-sqlite3";

// Promisify exec for async/await usage
const execAsync = promisify(exec);

/**
 * BackupManager Class
 *
 * Manages all backup operations and metadata for multiple database types
 */
export class BackupManager {
  /**
   * Constructor
   * @param {object} config - Configuration object containing database URIs and backup directory
   * @param {string} config.atlasUri - MongoDB Atlas connection URI
   * @param {string} config.neonUri - Neon PostgreSQL connection string
   * @param {string} config.sqlitePath - Path to SQLite database file
   * @param {string} config.backupsDir - Directory to store backups
   */
  constructor(config) {
    this.config = config;
    this.backupsDir = config.backupsDir || path.resolve("./backups");
    this.initializeDirectories();
  }

  /**
   * Initialize backup directories for each database type
   * Creates directories if they don't exist
   */
  initializeDirectories() {
    const dbTypes = ["mongodb", "neon", "sqlite"];

    dbTypes.forEach((dbType) => {
      const dirPath = path.join(this.backupsDir, dbType);
      if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
        logger.info(`Created backup directory: ${dirPath}`);
      }
    });
  }

  /**
   * Create a backup for MongoDB Atlas
   *
   * @async
   * @param {string} dbName - Name of the database to backup
   * @returns {Promise<object>} Backup result with status and file path
   * @throws {Error} If backup operation fails
   *
   * @example
   * const result = await backupManager.backupMongoDB("my-database");
   * // Returns: { success: true, filePath: "./backups/mongodb/...", timestamp: "..." }
   */
  async backupMongoDB(dbName) {
    logger.info(`Starting MongoDB backup for database: ${dbName}`);

    const client = new MongoClient(this.config.atlasUri);
    const backupDir = path.join(this.backupsDir, "mongodb");

    try {
      // Ensure backup directory exists
      if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
      }

      // Connect to MongoDB
      await client.connect();
      const database = client.db(dbName);
      const collections = await database.listCollections().toArray();

      // Get database server timestamp (MongoDB) for filename
      const serverStatus = await database.admin().serverStatus();
      const dbTimestamp = serverStatus.localTime
        .toISOString()
        .replace(/[T:.-]/g, "")
        .slice(0, 14);
      const backupPath = path.join(backupDir, `backup_${dbTimestamp}.jsonl`);

      // Backup metadata file
      const metadataPath = path.join(
        backupDir,
        `backup_${dbTimestamp}_metadata.json`,
      );
      const metadata = {
        database: dbName,
        timestamp: serverStatus.localTime.toISOString(),
        backupCreatedAt: new Date().toISOString(),
        collections: {},
      };

      // Process each collection with batch streaming
      const BATCH_SIZE = 1000; // Process 1000 documents at a time
      let totalDocuments = 0;

      for (const collectionInfo of collections) {
        const collectionName = collectionInfo.name;
        const collection = database.collection(collectionName);
        const docCount = await collection.countDocuments();

        logger.info(
          `Backing up collection: ${collectionName} (${docCount} documents)`,
        );

        // Process collection in batches
        let processed = 0;
        const cursor = collection.find({});

        try {
          let batch = [];
          for await (const doc of cursor) {
            batch.push({ collection: collectionName, document: doc });
            processed++;
            totalDocuments++;

            if (batch.length >= BATCH_SIZE) {
              fs.appendFileSync(
                backupPath,
                batch.map((d) => JSON.stringify(d)).join("\n") + "\n",
              );
              batch = [];
            }

            // Log progress every 10,000 documents
            if (processed % 10000 === 0) {
              logger.info(
                `  Progress: ${collectionName} - ${processed}/${docCount} documents processed`,
              );
            }
          }

          // Flush remaining batch
          if (batch.length > 0) {
            fs.appendFileSync(
              backupPath,
              batch.map((d) => JSON.stringify(d)).join("\n") + "\n",
            );
          }
        } finally {
          await cursor.close();
        }

        metadata.collections[collectionName] = {
          count: docCount,
          processed: processed,
        };

        logger.info(
          `✓ Completed collection: ${collectionName} (${processed} documents)`,
        );
      }

      // Write metadata separately
      fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2));
      logger.info(`MongoDB backup saved to: ${backupPath}`);
      logger.info(`Metadata saved to: ${metadataPath}`);

      return {
        success: true,
        database: dbName,
        filePath: backupPath,
        metadataPath: metadataPath,
        timestamp: dbTimestamp,
        collectionsCount: Object.keys(metadata.collections).length,
        totalDocuments: totalDocuments,
      };
    } catch (error) {
      logger.error(`MongoDB backup failed: ${error.message}`);
      return {
        success: false,
        error: error.message,
      };
    } finally {
      // Close MongoDB connection
      await client.close();
    }
  }

  /**
   * Create a backup for Neon PostgreSQL
   *
   * @async
   * @param {string} dbName - Name of the database to backup
   * @returns {Promise<object>} Backup result with status and file path
   * @throws {Error} If backup operation fails
   *
   * @example
   * const result = await backupManager.backupNeon("my-database");
   * // Returns: { success: true, filePath: "./backups/neon/...", timestamp: "..." }
   */
  async backupNeon(dbName) {
    logger.info(`Starting Neon PostgreSQL backup for database: ${dbName}`);

    const client = new pg.Client({ connectionString: this.config.neonUri });
    const backupDir = path.join(this.backupsDir, "neon");

    try {
      // Ensure backup directory exists
      if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
      }

      // Connect to database
      await client.connect();

      // Get database server timestamp (PostgreSQL) for filename
      const timeResult = await client.query("SELECT NOW() as current_time");
      const dbTime = timeResult.rows[0].current_time;
      const dbTimestamp = dbTime
        .toISOString()
        .replace(/[T:.-]/g, "")
        .slice(0, 14);
      const backupPath = path.join(backupDir, `backup_${dbTimestamp}.jsonl`);
      const metadataPath = path.join(
        backupDir,
        `backup_${dbTimestamp}_metadata.json`,
      );

      // Get list of all tables
      const tablesResult = await client.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
      );
      const tables = tablesResult.rows.map((row) => row.table_name);

      // Backup metadata
      const metadata = {
        database: dbName,
        timestamp: dbTime.toISOString(),
        backupCreatedAt: new Date().toISOString(),
        tables: {},
      };

      // Process each table with batch streaming
      const BATCH_SIZE = 1000;
      let totalRows = 0;

      for (const table of tables) {
        // Get row count first
        const countResult = await client.query(
          `SELECT COUNT(*) FROM "${table}"`,
        );
        const rowCount = parseInt(countResult.rows[0].count);

        logger.info(`Backing up table: ${table} (${rowCount} rows)`);

        // Process table in batches using OFFSET/LIMIT
        let offset = 0;
        let processed = 0;

        while (offset < rowCount) {
          const result = await client.query(
            `SELECT * FROM "${table}" LIMIT $1 OFFSET $2`,
            [BATCH_SIZE, offset],
          );

          // Write each row as JSONL with its table name
          for (const row of result.rows) {
            const backupLine = { table: table, row: row };
            fs.appendFileSync(backupPath, JSON.stringify(backupLine) + "\n");
            processed++;
            totalRows++;
          }

          // Log progress every 10,000 rows
          if (processed % 10000 === 0) {
            logger.info(
              `  Progress: ${table} - ${processed}/${rowCount} rows processed`,
            );
          }

          offset += BATCH_SIZE;
        }

        // Get actual column count
        const columnsResult = await client.query(
          `SELECT COUNT(*) as column_count FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
          [table],
        );
        const columnCount = parseInt(columnsResult.rows[0].column_count);

        metadata.tables[table] = {
          rowCount: rowCount,
          columns: columnCount,
        };

        logger.info(`✓ Completed table: ${table} (${processed} rows)`);
      }

      // Write metadata separately
      fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2));
      logger.info(`Neon backup saved to: ${backupPath}`);
      logger.info(`Metadata saved to: ${metadataPath}`);

      return {
        success: true,
        database: dbName,
        filePath: backupPath,
        metadataPath: metadataPath,
        timestamp: dbTimestamp,
        tablesCount: tables.length,
        totalRows: totalRows,
      };
    } catch (error) {
      logger.error(`Neon backup failed: ${error.message}`);
      return {
        success: false,
        error: error.message,
      };
    } finally {
      // Close database connection
      await client.end();
    }
  }

  /**
   * Create a backup for SQLite
   *
   * @async
   * @param {string} dbName - Friendly name for the backup
   * @returns {Promise<object>} Backup result with status and file path
   * @throws {Error} If backup operation fails
   *
   * @example
   * const result = await backupManager.backupSQLite("production");
   * // Returns: { success: true, filePath: "./backups/sqlite/...", timestamp: "..." }
   */
  async backupSQLite(dbName = "default") {
    logger.info(`Starting SQLite backup for: ${dbName}`);

    const backupDir = path.join(this.backupsDir, "sqlite");

    let db;
    try {
      // Ensure backup directory exists
      if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
      }

      // Open SQLite database
      db = new Database(this.config.sqlitePath);

      // Get database server timestamp (SQLite) for filename
      const timeResult = db
        .prepare("SELECT CURRENT_TIMESTAMP as current_time")
        .get();
      const dbTimestamp = timeResult.current_time
        .replace(/[T:.-\s]/g, "")
        .slice(0, 14);
      const backupPath = path.join(
        backupDir,
        `backup_${dbName}_${dbTimestamp}.jsonl`,
      );
      const metadataPath = path.join(
        backupDir,
        `backup_${dbName}_${dbTimestamp}_metadata.json`,
      );

      // Get list of all tables
      const tables = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
        )
        .all();

      // Backup metadata
      const metadata = {
        database: dbName,
        timestamp: timeResult.current_time,
        backupCreatedAt: new Date().toISOString(),
        tables: {},
      };

      // Process each table with batch streaming
      const BATCH_SIZE = 500;
      let totalRows = 0;

      tables.forEach((tableInfo) => {
        const tableName = tableInfo.name;

        // Get row count
        const countStmt = db.prepare(
          `SELECT COUNT(*) as count FROM "${tableName}"`,
        );
        const countResult = countStmt.get();
        const rowCount = countResult.count;

        logger.info(`Backing up table: ${tableName} (${rowCount} rows)`);

        // Process table in batches
        let offset = 0;
        let processed = 0;

        while (offset < rowCount) {
          const rows = db
            .prepare(`SELECT * FROM "${tableName}" LIMIT ? OFFSET ?`)
            .all(BATCH_SIZE, offset);

          // Write each row as JSONL with its table name
          rows.forEach((row) => {
            const backupLine = { table: tableName, row: row };
            fs.appendFileSync(backupPath, JSON.stringify(backupLine) + "\n");
            processed++;
            totalRows++;
          });

          // Log progress every 5,000 rows
          if (processed % 5000 === 0) {
            logger.info(
              `  Progress: ${tableName} - ${processed}/${rowCount} rows processed`,
            );
          }

          offset += BATCH_SIZE;
        }

        metadata.tables[tableName] = {
          rowCount: rowCount,
          processed: processed,
        };

        logger.info(`✓ Completed table: ${tableName} (${processed} rows)`);
      });

      // Write metadata separately
      fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2));
      logger.info(`SQLite backup saved to: ${backupPath}`);
      logger.info(`Metadata saved to: ${metadataPath}`);

      return {
        success: true,
        database: dbName,
        filePath: backupPath,
        metadataPath: metadataPath,
        timestamp: dbTimestamp,
        tablesCount: tables.length,
        totalRows: totalRows,
      };
    } catch (error) {
      logger.error(`SQLite backup failed: ${error.message}`);
      return {
        success: false,
        error: error.message,
      };
    } finally {
      if (db) db.close();
    }
  }



  /**
   * List all available backups
   *
   * @returns {object} Object containing backup files organized by database type
   *
   * @example
   * const backups = backupManager.listBackups();
   * // Returns: { mongodb: [...], neon: [...], sqlite: [...] }
   */
  listBackups() {
    const backups = {
      mongodb: [],
      neon: [],
      sqlite: [],
    };

    Object.keys(backups).forEach((dbType) => {
      const dbDir = path.join(this.backupsDir, dbType);
      if (fs.existsSync(dbDir)) {
        const files = this.getFilesRecursively(dbDir);
        backups[dbType] = files;
      }
    });

    return backups;
  }

  /**
   * Recursively get all files from a directory
   *
   * @private
   * @param {string} dir - Directory path
   * @returns {array} Array of file paths
   */
  getFilesRecursively(dir) {
    let files = [];

    const items = fs.readdirSync(dir, { withFileTypes: true });

    items.forEach((item) => {
      const fullPath = path.join(dir, item.name);
      if (item.isDirectory()) {
        files = files.concat(this.getFilesRecursively(fullPath));
      } else {
        files.push({
          name: item.name,
          path: fullPath,
          size: fs.statSync(fullPath).size,
          created: fs.statSync(fullPath).birthtime,
        });
      }
    });

    return files;
  }

  /**
   * Delete a backup file
   *
   * @param {string} backupPath - Full path to backup file
   * @returns {boolean} True if deletion successful
   */
  deleteBackup(backupPath) {
    try {
      if (fs.existsSync(backupPath)) {
        fs.unlinkSync(backupPath);
        logger.info(`Backup deleted: ${backupPath}`);
        return true;
      } else {
        logger.warn(`Backup file not found: ${backupPath}`);
        return false;
      }
    } catch (error) {
      logger.error(`Failed to delete backup: ${error.message}`);
      return false;
    }
  }

  /**
   * Get backup statistics
   *
   * @returns {object} Object containing backup count and total size
   */
  getBackupStats() {
    const backups = this.listBackups();
    let totalBackups = 0;
    let totalSize = 0;

    Object.values(backups).forEach((fileArray) => {
      fileArray.forEach((file) => {
        totalBackups++;
        totalSize += file.size;
      });
    });

    return {
      totalBackups: totalBackups,
      totalSizeBytes: totalSize,
      totalSizeMB: (totalSize / (1024 * 1024)).toFixed(2),
    };
  }
}

/**
 * Export default instance
 * Note: This should be initialized with config in your application
 */
export default BackupManager;
