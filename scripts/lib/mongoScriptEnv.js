/**
 * Shared MongoDB script bootstrapper for DRY-RUN / migration utilities.
 * Configures public DNS resolvers for Atlas SRV lookups on Windows/ISP networks
 * and resolves MONGODB_URI / TEST_MONGODB_URI from env or apps/backend/.env.
 */

const fs = require("fs");
const path = require("path");
const dns = require("dns");

try {
  dns.setServers(["8.8.8.8", "1.1.1.1"]);
} catch {}

function getMongoose() {
  try {
    return require(path.resolve(__dirname, "../../apps/backend/node_modules/mongoose"));
  } catch {
    return require("mongoose");
  }
}

function loadMongoUri() {
  if (process.env.TEST_MONGODB_URI) return process.env.TEST_MONGODB_URI;
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI;
  const envPath = path.resolve(__dirname, "../../apps/backend/.env");
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, "utf8");
    const line = content
      .split(/\r?\n/)
      .find((l) => /^\s*MONGODB_URI\s*=/.test(l));
    if (line) {
      return line.split("=").slice(1).join("=").trim().replace(/^["']|["']$/g, "");
    }
  }
  return "";
}

module.exports = { getMongoose, loadMongoUri };
