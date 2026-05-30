# 🗄️ DB Backup CLI

> A powerful, extensible command-line utility for managing database backups, restorations, and automated scheduling.

![Node Version](https://img.shields.io/badge/node-%3E%3D18.0.0-blue.svg)
![License](https://img.shields.io/badge/license-ISC-green.svg)
![Databases](https://img.shields.io/badge/Databases-MongoDB%20%7C%20PostgreSQL%20%7C%20SQLite-ff69b4.svg)

**DB Backup CLI** is a comprehensive tool designed to simplify database disaster recovery and maintenance. Whether you are dealing with local SQLite files, a massive MongoDB Atlas cluster, or a Neon PostgreSQL instance, this tool unifies the backup, restore, and scheduling workflow into simple terminal commands.

---

## 📑 Table of Contents
- [✨ Features](#-features)
- [🚀 Installation](#-installation)
- [⚙️ Configuration](#️-configuration)
- [📖 Usage](#-usage)
  - [🔌 Testing Connections](#-testing-connections)
  - [💾 Backing up Databases](#-backing-up-databases)
  - [🔄 Restoring Databases](#-restoring-databases)
  - [⏰ Scheduling Backups](#-scheduling-backups)
- [📁 Project Structure](#-project-structure)
- [🗺️ What's Next / Roadmap](#️-whats-next--roadmap)
- [📄 License](#-license)

---

## ✨ Features

- **🌐 Multi-Database Support:** Native integrations for MongoDB (Atlas), PostgreSQL (Neon), and SQLite.
- **💾 Seamless Backup & Restore:** Export and import your data efficiently, designed to handle data consistently.
- **🩺 Connection Diagnostics:** Built-in connection testing to securely verify database connectivity before performing heavy operations.
- **📱 Telegram Notifications:** Get real-time alerts pushed directly to your phone for successful jobs or critical failures.
- **⏰ Automated Scheduling:** Built-in cron-based scheduling to configure "set it and forget it" daily or weekly backups.
- **📝 Structured Logging:** Powered by `pino` for enterprise-grade, easily readable console and file logging.

---

## 🚀 Installation

### 1. Clone the repository
```bash
git clone <your-repo-url>
cd db-backup-cli
```

### 2. Install dependencies
```bash
npm install
```

### 3. Make it globally available
Link the CLI to your global NPM environment so you can run the `db-backup` command from any directory:
```bash
npm link
```
*(You can also use `npm install -g .`)*

---

## ⚙️ Configuration

The CLI relies on environment variables for database credentials and notification settings. Create a `.env` file in the root directory where you run the tool:

```env
# -------------------------------------------------------------
# DATABASE CONNECTIONS
# -------------------------------------------------------------
ATLAS_URI="mongodb+srv://<user>:<password>@cluster.mongodb.net/test?retryWrites=true&w=majority"
NEON_URI="postgres://<user>:<password>@ep-restless-voice-1234.us-east-2.aws.neon.tech/neondb"
SQLITE_PATH="./database.sqlite"

# -------------------------------------------------------------
# TELEGRAM NOTIFICATIONS (Optional)
# -------------------------------------------------------------
TELEGRAM_BOT_TOKEN="123456789:YOUR_TELEGRAM_BOT_TOKEN"
TELEGRAM_CHAT_ID="YOUR_CHAT_ID"
```

---

## 📖 Usage

Once installed and configured, you can view the help menu at any time by running:
```bash
db-backup --help
```

### 🔌 Testing Connections
Always test your connections first to ensure the tool can reach your databases.

```bash
# Test a specific database
db-backup test mongodb
db-backup test neon
db-backup test sqlite

# Test all configured connections simultaneously
db-backup test-all
```

### 💾 Backing up Databases
Create on-demand backups. Backups are stored by default in a local `backups/` folder.

```bash
db-backup backup <database> [options]
```

**Options:**
- `--notify`: Triggers a Telegram alert when the backup succeeds or fails.
- `--name <filename>`: Override the default backup filename.

*Examples:*
```bash
db-backup backup mongodb --notify
db-backup backup neon --name production_db_snapshot
```

### 🔄 Restoring Databases
Restore your database from an existing backup file.

```bash
db-backup restore <database> <path/to/backup/file> [options]
```

**Options:**
- `--notify`: Triggers a Telegram alert when the restoration finishes.

*Example:*
```bash
db-backup restore sqlite ./backups/sqlite_backup.db --notify
```

### ⏰ Scheduling Backups
Automate your backups using standard cron expressions.

```bash
# Schedule a daily backup at 2 AM
db-backup schedule mongodb "0 2 * * *" --notify

# Schedule a weekly Sunday backup at midnight
db-backup schedule sqlite "0 0 * * 0"

# List all your active backup schedules
db-backup list-schedules

# Cancel a specific schedule
db-backup cancel-schedule <schedule-id>
```

---

## 📁 Project Structure

```text
db-backup-cli/
├── bin/
│   └── cli.js                # Entry point for the db-backup command
├── src/
│   ├── config/
│   │   └── env.js            # Environment variable parsing and validation
│   ├── core/
│   │   ├── backupManager.js  # Logic for executing and streaming backups
│   │   ├── restoreManager.js # Logic for parsing and restoring from backups
│   │   └── scheduler.js      # (WIP) Logic for cron jobs and automation
│   ├── data/
│   │   └── database.sqlite   # Local test database
│   ├── drivers/
│   │   ├── mongo.js          # MongoDB Atlas connection & tests
│   │   ├── pgsql.js          # Neon PostgreSQL connection & tests
│   │   └── sqllite.js        # SQLite connection & tests
│   └── utils/
│       ├── logger.js         # Pino logger configuration
│       └── notifier.js       # Telegram API integration
├── backups/                  # Default destination for generated backup files
├── test.js                   # Primary testing script
└── .env                      # Configuration file (ignored by Git)
```

---

## 🗺️ What's Next / Roadmap

The core backup and restore capabilities for all databases are fully functional. The immediate next steps for the project are focused on the **Automation & Scheduling** engine:

1. **Implement `scheduler.js`:** Write the core cron-job runner using `node-cron` to execute automated backups in the background.
2. **Wire Up Schedule Commands:** Connect the currently placeholder commands (`db-backup schedule`, `list-schedules`, `cancel-schedule`) in `bin/cli.js` to the newly written `scheduler.js` logic.
3. **Persist Schedules:** Implement local storage (using SQLite) to ensure backup schedules persist and automatically restart if the Node process restarts.
4. **Comprehensive Unit Tests:** Expand `test.js` to cover full end-to-end integration tests mimicking real-world database failures.
5. **Cloud Storage Integration (Future):** Add support to stream backup files directly to AWS S3, Google Cloud Storage, or similar providers instead of just local `/backups/`.

---

## 📄 License
This project is licensed under the **ISC License**.
