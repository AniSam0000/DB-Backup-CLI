// src/drivers/atlas.js
import { MongoClient } from "mongodb";
import logger from "../utils/logger.js";

export async function testAtlasConnection(uri) {
  const client = new MongoClient(uri);
  try {
    await client.connect();
    await client.db("admin").command({ ping: 1 });
    logger.info("MongoDB Atlas connection successful!");
    return true;
  } catch (err) {
    logger.error(`MongoDB Atlas connection failed: ${err.message}`);
    return false;
  } finally {
    await client.close();
  }
}
