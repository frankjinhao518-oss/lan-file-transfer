'use strict';

const path = require('path');
const os   = require('os');

/**
 * Parse CLI argv for a named flag value.
 *   --port 8080  →  '8080'
 *   --dir /tmp   →  '/tmp'
 */
function argValue(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1];
  }
  return null;
}

/**
 * Returns the resolved, frozen config object.
 * Priority for each setting: CLI flag > env var > default.
 */
function getConfig() {
  const port = parseInt(
    argValue('--port') || process.env.PORT || '3000',
    10
  );

  const rawDir =
    argValue('--dir') ||
    process.env.LANDROP_DIR ||
    path.join(os.homedir(), 'LanDrop');

  const dropDir = path.resolve(rawDir);

  const maxFileSize = parseInt(
    process.env.MAX_FILE_SIZE || String(2 * 1024 * 1024 * 1024), // 2 GB
    10
  );

  const autoOpen = !process.argv.includes('--no-open');

  return Object.freeze({ port, dropDir, host: '0.0.0.0', maxFileSize, autoOpen });
}

module.exports = { getConfig };
