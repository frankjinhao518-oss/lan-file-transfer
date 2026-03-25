#!/usr/bin/env node
'use strict';

const express  = require('express');
const chokidar = require('chokidar');
const qrcode   = require('qrcode');

const { getConfig }    = require('./lib/config');
const { getLanIp }     = require('./lib/network');
const { initDropDir }  = require('./lib/fileStore');
const { createRouter } = require('./lib/routes');

async function main() {
  // ── 1. Resolve config & prepare drop folder ──────────────────────────────
  const config = getConfig();
  await initDropDir(config.dropDir);

  // ── 2. Detect LAN IP ─────────────────────────────────────────────────────
  const ip = getLanIp();

  // ── 3. Start file watcher (chokidar is reliable on Mac + WSL) ────────────
  const watcher = chokidar.watch(config.dropDir, {
    depth:          0,         // only watch the root of dropDir
    ignoreInitial:  true,      // don't fire events for files already there
    awaitWriteFinish: {        // wait until file is fully written before firing
      stabilityThreshold: 500,
      pollInterval:       100,
    },
  });

  // ── 4. Build Express app ─────────────────────────────────────────────────
  const app = express();
  app.use(express.json());
  app.use(createRouter({ config, ip, watcher }));

  // ── 5. Start listening ───────────────────────────────────────────────────
  const server = app.listen(config.port, config.host, async () => {
    const localUrl   = `http://localhost:${config.port}`;
    const networkUrl = `http://${ip}:${config.port}`;

    // Print startup banner
    const line = '═'.repeat(42);
    console.log('\n╔' + line + '╗');
    console.log('║' + '       🚀  LanDrop is running!        '.padEnd(42) + '║');
    console.log('╠' + line + '╣');
    console.log('║' + `  Local:    ${localUrl}`.padEnd(42)   + '║');
    console.log('║' + `  Network:  ${networkUrl}`.padEnd(42) + '║');
    console.log('║' + `  Folder:   ${config.dropDir}`.padEnd(42) + '║');
    console.log('╚' + line + '╝\n');

    // Print terminal QR code
    try {
      const qr = await qrcode.toString(networkUrl, { type: 'terminal', small: true });
      console.log(qr);
      console.log('  Scan the QR code or open the Network URL on any device on this WiFi.\n');
    } catch {
      // If terminal QR fails (some environments), just skip it
    }

    // Auto-open browser
    if (config.autoOpen) {
      try {
        const { default: open } = await import('open');
        await open(localUrl);
      } catch {
        // Not critical — user can open manually
      }
    }
  });

  // ── 6. Graceful shutdown ─────────────────────────────────────────────────
  async function shutdown(signal) {
    console.log(`\n${signal} received — shutting down…`);
    await watcher.close();
    server.close(() => process.exit(0));
  }

  process.on('SIGINT',  () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
