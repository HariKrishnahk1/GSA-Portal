#!/usr/bin/env node
/**
 * Generate a secure password hash for ADMIN_PASSWORD_HASH.
 * Usage:
 *   node scripts/hash-password.mjs "0221"
 */
import crypto from "node:crypto";

const password = process.argv[2];
if (!password) {
  console.error('Usage: node scripts/hash-password.mjs "<password>"');
  process.exit(1);
}

const salt = crypto.randomBytes(16).toString("hex");
const derived = crypto.scryptSync(password, salt, 64).toString("hex");
const hash = `scrypt:${salt}:${derived}`;

console.log("Generated ADMIN_PASSWORD_HASH:");
console.log(hash);
