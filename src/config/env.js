// src/config/env.js
import dotenv from "dotenv";
import path from "path";

// Load variables from the .env file
dotenv.config();

export const config = {
  // Databases
  neonUri: process.env.PG_DATABASE_URL,
  atlasUri: process.env.MONGODB_URI,
  sqlitePath: process.env.SQLITE_DB_PATH,

  // Telegram
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN,
    chatId: process.env.TELEGRAM_CHAT_ID,
  },

  // Storage
  backupsDir: path.resolve("./backups"),
};
