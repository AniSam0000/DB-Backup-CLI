#!/usr/bin/env node

/**
 * CLI Entry Point for Database Backup Tool
 *
 * This is the main command-line interface for the db-backup-cli tool.
 * It provides commands to:
 * - Test database connections
 * - Create backups manually
 * - Schedule automated backups
 * - Manage backup configurations
 *
 * Usage: db-backup [command] [options]
 */

import { Command } from "commander";
import logger from "../src/utils/logger.js";
import { config } from "../src/config/env.js";

// Import database connection test functions from drivers
import { testAtlasConnection } from "../src/drivers/mongo.js";
import { testNeonConnection } from "../src/drivers/pgsql.js";
import { testSqliteConnection } from "../src/drivers/sqllite.js";

// Import backup, restore, and scheduling utilities
import { sendTelegramNotification } from "../src/utils/notifier.js";
import { BackupManager } from "../src/core/backupManager.js";
import { RestoreManager } from "../src/core/restoreManager.js";

/**
 * Initialize the CLI program
 * Defines program metadata and global options
 */
const program = new Command();

program
  .name("db-backup")
  .description(
    "A comprehensive database backup utility supporting MongoDB, PostgreSQL, and SQLite",
  )
  .version("1.0.0")
  .option("-v, --verbose", "Enable verbose logging output");

/**
 * TEST CONNECTION COMMAND
 *
 * Tests the connection to specified database
 * Usage: db-backup test [database-type]
 *
 * Supported databases:
 * - mongodb: Test MongoDB Atlas connection
 * - neon: Test Neon PostgreSQL connection
 * - sqlite: Test SQLite connection
 */
program
  .command("test <database>")
  .description("Test connection to a specific database")
  .action(async (database) => {
    logger.info(`Testing connection to ${database}...`);

    try {
      // Test MongoDB Atlas connection
      if (database.toLowerCase() === "mongodb") {
        if (!config.atlasUri) {
          logger.error(
            "MongoDB Atlas URI not configured in environment variables",
          );
          process.exit(1);
        }
        const isConnected = await testAtlasConnection(config.atlasUri);
        if (isConnected) {
          logger.info("✓ MongoDB Atlas connection test passed!");
          process.exit(0);
        } else {
          logger.error("✗ MongoDB Atlas connection test failed!");
          process.exit(1);
        }
      }

      // Test Neon PostgreSQL connection
      else if (database.toLowerCase() === "neon") {
        if (!config.neonUri) {
          logger.error(
            "Neon PostgreSQL URI not configured in environment variables",
          );
          process.exit(1);
        }
        const isConnected = await testNeonConnection(config.neonUri);
        if (isConnected) {
          logger.info("✓ Neon PostgreSQL connection test passed!");
          process.exit(0);
        } else {
          logger.error("✗ Neon PostgreSQL connection test failed!");
          process.exit(1);
        }
      }

      // Test SQLite connection
      else if (database.toLowerCase() === "sqlite") {
        if (!config.sqlitePath) {
          logger.error("SQLite path not configured in environment variables");
          process.exit(1);
        }
        const isConnected = testSqliteConnection(config.sqlitePath);
        if (isConnected) {
          logger.info("✓ SQLite connection test passed!");
          process.exit(0);
        } else {
          logger.error("✗ SQLite connection test failed!");
          process.exit(1);
        }
      }

      // Invalid database type
      else {
        logger.error(
          `Unknown database type: ${database}\nSupported: mongodb, neon, sqlite`,
        );
        process.exit(1);
      }
    } catch (error) {
      logger.error(`Connection test error: ${error.message}`);
      process.exit(1);
    }
  });

/**
 * TEST ALL CONNECTIONS COMMAND
 *
 * Tests connections to all configured databases at once
 * Usage: db-backup test-all
 *
 * Returns summary of all connection statuses
 */
program
  .command("test-all")
  .description("Test connections to all configured databases")
  .action(async () => {
    logger.info("Testing connections to all configured databases...\n");

    const results = {
      mongodb: null,
      neon: null,
      sqlite: null,
    };

    // Test MongoDB Atlas
    if (config.atlasUri) {
      try {
        results.mongodb = await testAtlasConnection(config.atlasUri);
      } catch (error) {
        logger.error(`MongoDB Atlas test error: ${error.message}`);
        results.mongodb = false;
      }
    } else {
      logger.warn("MongoDB Atlas URI not configured");
    }

    // Test Neon PostgreSQL
    if (config.neonUri) {
      try {
        results.neon = await testNeonConnection(config.neonUri);
      } catch (error) {
        logger.error(`Neon PostgreSQL test error: ${error.message}`);
        results.neon = false;
      }
    } else {
      logger.warn("Neon PostgreSQL URI not configured");
    }

    // Test SQLite
    if (config.sqlitePath) {
      try {
        results.sqlite = testSqliteConnection(config.sqlitePath);
      } catch (error) {
        logger.error(`SQLite test error: ${error.message}`);
        results.sqlite = false;
      }
    } else {
      logger.warn("SQLite path not configured");
    }

    // Print summary
    logger.info("\n=== Connection Test Summary ===");
    logger.info(
      `MongoDB Atlas: ${results.mongodb === true ? "✓ PASSED" : "✗ FAILED"}`,
    );
    logger.info(
      `Neon PostgreSQL: ${results.neon === true ? "✓ PASSED" : "✗ FAILED"}`,
    );
    logger.info(`SQLite: ${results.sqlite === true ? "✓ PASSED" : "✗ FAILED"}`);

    const allPassed = Object.values(results).every((result) => result === true);
    process.exit(allPassed ? 0 : 1);
  });

/**
 * BACKUP COMMAND
 *
 * Execute immediate backup for specified database
 * Usage: db-backup backup <database>
 *
 * Options:
 * - --notify: Send Telegram notification after backup
 * - --name: Custom name for the backup (default: database name)
 *
 * Supported databases: mongodb, neon, sqlite
 */
program
  .command("backup <database>")
  .description("Execute immediate backup for a specific database")
  .option("--notify", "Send Telegram notification after backup")
  .option("--name <name>", "Custom backup name")
  .action(async (database, options) => {
    logger.info(`Starting backup for ${database}...`);

    try {
      // Initialize BackupManager with config
      const backupManager = new BackupManager(config);
      let result;
      const backupName = options.name || database;

      // Execute backup based on database type
      if (database.toLowerCase() === "mongodb") {
        result = await backupManager.backupMongoDB(backupName);
      } else if (database.toLowerCase() === "neon") {
        result = await backupManager.backupNeon(backupName);
      } else if (database.toLowerCase() === "sqlite") {
        result = await backupManager.backupSQLite(backupName);
      } else {
        logger.error(`Unknown database type: ${database}`);
        process.exit(1);
      }

      // Check backup result
      if (!result.success) {
        logger.error(`Backup failed: ${result.error}`);

        if (options.notify) {
          const errorMessage = `<b>✗ Backup Failed</b>\n<b>Database:</b> ${database}\n<b>Error:</b> <code>${result.error}</code>`;
          await sendTelegramNotification(errorMessage);
        }
        process.exit(1);
      }

      // Log success
      logger.info(`✓ Backup completed for ${database}!`);
      logger.info(`File: ${result.filePath}`);
      logger.info(`Timestamp: ${result.timestamp}`);

      // Send notification if requested (HTML format-friendly)
      if (options.notify) {
        const message = `<b>✓ Backup Completed</b>\n<b>Database:</b> ${database}\n<b>File:</b> <code>${result.filePath}</code>\n<b>Time:</b> ${result.timestamp}`;
        await sendTelegramNotification(message);
      }

      process.exit(0);
    } catch (error) {
      logger.error(`Backup failed: ${error.message}`);

      if (options.notify) {
        const errorMessage = `<b>✗ Backup Failed</b>\n<b>Database:</b> ${database}\n<b>Error:</b> <code>${error.message}</code>`;
        await sendTelegramNotification(errorMessage);
      }

      process.exit(1);
    }
  });

/**
 * RESTORE COMMAND
 *
 * Execute immediate restore for specified database
 * Usage: db-backup restore <database> <file>
 *
 * Options:
 * - --notify: Send Telegram notification after restore
 *
 * Supported databases: mongodb, neon, sqlite
 */
program
  .command("restore <database> <file>")
  .description("Restore a specific database from a backup file")
  .option("--notify", "Send Telegram notification after restore")
  .action(async (database, file, options) => {
    logger.info(`Starting restore for ${database} from file: ${file}...`);

    try {
      // Initialize RestoreManager with config
      const restoreManager = new RestoreManager(config);
      let result;

      // Execute restore based on database type
      if (database.toLowerCase() === "mongodb") {
        result = await restoreManager.restoreMongoDB(file);
      } else if (database.toLowerCase() === "neon") {
        result = await restoreManager.restoreNeon(file);
      } else if (database.toLowerCase() === "sqlite") {
        result = await restoreManager.restoreSQLite(file);
      } else {
        logger.error(`Unknown database type: ${database}`);
        process.exit(1);
      }

      // Check restore result
      if (!result.success) {
        logger.error(`Restore failed: ${result.error}`);

        if (options.notify) {
          const errorMessage = `<b>✗ Restore Failed</b>\n<b>Database:</b> ${database}\n<b>Error:</b> <code>${result.error}</code>`;
          await sendTelegramNotification(errorMessage);
        }
        process.exit(1);
      }

      // Log success
      logger.info(`✓ Restore completed for ${database}!`);
      logger.info(`Total records restored: ${result.totalRestored}`);

      // Send notification if requested
      if (options.notify) {
        const message = `<b>✓ Restore Completed</b>\n<b>Database:</b> ${database}\n<b>File:</b> <code>${file}</code>\n<b>Records Restored:</b> ${result.totalRestored}`;
        await sendTelegramNotification(message);
      }

      process.exit(0);
    } catch (error) {
      logger.error(`Restore failed: ${error.message}`);

      if (options.notify) {
        const errorMessage = `<b>✗ Restore Failed</b>\n<b>Database:</b> ${database}\n<b>Error:</b> <code>${error.message}</code>`;
        await sendTelegramNotification(errorMessage);
      }

      process.exit(1);
    }
  });

/**
 * SCHEDULE COMMAND (PLACEHOLDER)
 *
 * Configure automated backup schedule
 * Usage: db-backup schedule <database> <cron-expression>
 *
 * Examples:
 * - db-backup schedule mongodb "0 2 * * *"    (Every day at 2 AM)
 * - db-backup schedule neon "0 *'/'6 * * *"     (Every 6 hours with slash)
 * - db-backup schedule sqlite "0 0 * * 0"     (Every Sunday at midnight)
 *
 * Note: Implement scheduling logic in scheduler.js
 */
program
  .command("schedule <database> <cron>")
  .description("Schedule automated backups using cron expression")
  .option("--notify", "Send Telegram notification on each scheduled backup")
  .action(async (database, cron, options) => {
    logger.info(`Scheduling backup for ${database} with cron: ${cron}`);

    try {
      // TODO: Implement actual scheduling logic
      // This should call appropriate functions from scheduler.js
      logger.info(
        `Schedule created for ${database} with cron expression: ${cron}`,
      );

      if (options.notify) {
        logger.info("Telegram notifications enabled for this schedule");
      }

      process.exit(0);
    } catch (error) {
      logger.error(`Scheduling failed: ${error.message}`);
      process.exit(1);
    }
  });

/**
 * LIST SCHEDULES COMMAND (PLACEHOLDER)
 *
 * Display all active backup schedules
 * Usage: db-backup list-schedules
 */
program
  .command("list-schedules")
  .description("List all active backup schedules")
  .action(async () => {
    logger.info("Active backup schedules:");

    try {
      // TODO: Implement schedule listing logic
      logger.info("No schedules found (implement scheduler.js)");
      process.exit(0);
    } catch (error) {
      logger.error(`Failed to list schedules: ${error.message}`);
      process.exit(1);
    }
  });

/**
 * CANCEL SCHEDULE COMMAND (PLACEHOLDER)
 *
 * Remove a scheduled backup
 * Usage: db-backup cancel-schedule <schedule-id>
 */
program
  .command("cancel-schedule <id>")
  .description("Cancel a scheduled backup")
  .action(async (id) => {
    logger.info(`Cancelling schedule with ID: ${id}`);

    try {
      // TODO: Implement schedule cancellation logic
      logger.info(`Schedule ${id} would be cancelled here`);
      process.exit(0);
    } catch (error) {
      logger.error(`Failed to cancel schedule: ${error.message}`);
      process.exit(1);
    }
  });

/**
 * HELP COMMAND
 *
 * Display help information
 * Usage: db-backup --help
 */
program.on("--help", () => {
  logger.info("\nExamples:");
  logger.info(
    "  db-backup test mongodb                    Test MongoDB connection",
  );
  logger.info(
    "  db-backup test-all                        Test all database connections",
  );
  logger.info(
    "  db-backup backup mongodb --notify         Backup MongoDB with notification",
  );
  logger.info(
    "  db-backup restore mongodb path/to/file    Restore MongoDB from backup file",
  );
  logger.info(
    "  db-backup schedule neon '0 2 * * *'       Schedule daily backup at 2 AM",
  );
  logger.info(
    "  db-backup list-schedules                  Show all active schedules",
  );
  logger.info(
    "  db-backup cancel-schedule <id>            Cancel a scheduled backup",
  );
});

/**
 * ERROR HANDLING
 *
 * Catch and log any unhandled errors
 */
process.on("unhandledRejection", (reason, promise) => {
  logger.error(`Unhandled Rejection at: ${promise}, reason: ${reason}`);
  process.exit(1);
});

process.on("uncaughtException", (error) => {
  logger.error(`Uncaught Exception: ${error.message}`);
  process.exit(1);
});

/**
 * PARSE AND EXECUTE
 *
 * Parse command-line arguments and execute the appropriate command
 */
program.parse(process.argv);

/**
 * SHOW HELP IF NO COMMAND PROVIDED
 *
 * If no command is provided, display help information
 */
if (!process.argv.slice(2).length) {
  program.outputHelp();
  process.exit(0);
}
