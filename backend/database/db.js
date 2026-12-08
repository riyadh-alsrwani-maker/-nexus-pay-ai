"use strict";

const Database = require("better-sqlite3");
const fs = require("fs");
const path = require("path");

// Database paths
const databasePath = path.join(__dirname, "nexus.db");
const schemaPath = path.join(__dirname, "schema.sql");

// Verify schema file
if (!fs.existsSync(schemaPath)) {
    throw new Error("NEXUS DATABASE schema.sql was not found");
}

// Open database
const db = new Database(databasePath);

// Configure database security and performance
db.pragma("foreign_keys = ON");
db.pragma("journal_mode = WAL");
db.pragma("busy_timeout = 5000");

// Initialize database schema
try {
    const schema = fs.readFileSync(schemaPath, "utf8");

    db.exec(schema);

    console.log("NEXUS DATABASE initialized successfully");

} catch (error) {
    db.close();

    console.error("Database initialization failed:", error.message);

    throw error;
}

// Export database connection
module.exports = db;
