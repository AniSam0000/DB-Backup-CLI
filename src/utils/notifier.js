// src/utils/notifier.js
import axios from "axios";
import { config } from "../config/env.js";
import logger from "./logger.js";

/**
 * Escape special characters for Telegram HTML mode
 * @param {string} text - Text to escape
 * @returns {string} Escaped text
 */
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Send a Telegram notification message
 * @async
 * @param {string} message - Message to send
 * @returns {Promise<void>}
 */
export async function sendTelegramNotification(message) {
  const { botToken, chatId } = config.telegram;
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;

  try {
    // Escape HTML entities to prevent Telegram API errors
    const escapedMessage = escapeHtml(message);

    await axios.post(url, {
      chat_id: chatId,
      text: escapedMessage,
      parse_mode: "HTML",
    });
    logger.info("Telegram notification sent!");
  } catch (error) {
    logger.error(`Telegram notification failed: ${error.message}`);
  }
}
