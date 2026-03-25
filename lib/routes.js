'use strict';

const path      = require('path');
const express   = require('express');
const multer    = require('multer');
const qrcode    = require('qrcode');
const fileStore = require('./fileStore');

/**
 * Build and return an Express Router with all LanDrop routes.
 *
 * @param {object} opts
 * @param {object} opts.config   - From getConfig()
 * @param {string} opts.ip       - LAN IP string
 * @param {object} opts.watcher  - chokidar FSWatcher for the drop folder
 */
function createRouter({ config, ip, watcher }) {
  const router = express.Router();

  // ── Multer (file upload) ──────────────────────────────────────────────────
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, config.dropDir),
    filename:    (_req, file, cb) =>
      cb(null, fileStore.sanitizeFilename(file.originalname, config.dropDir)),
  });

  const upload = multer({
    storage,
    limits: { fileSize: config.maxFileSize, files: 20 },
  });

  // ── SSE subscribers list ──────────────────────────────────────────────────
  const sseClients = new Set();

  function broadcastFilelist() {
    for (const res of sseClients) {
      res.write('event: filelist\ndata: {}\n\n');
    }
  }

  // Watch drop folder and notify all connected browsers
  watcher.on('add',    broadcastFilelist);
  watcher.on('unlink', broadcastFilelist);

  // ── Routes ────────────────────────────────────────────────────────────────

  /** Serve the single-page frontend */
  router.get('/', (_req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
  });

  /** File list + server info (IP, QR) */
  router.get('/api/files', async (_req, res) => {
    try {
      const files      = await fileStore.listFiles(config.dropDir);
      const networkUrl = `http://${ip}:${config.port}`;
      const qrDataUrl  = await qrcode.toDataURL(networkUrl, { width: 220 });

      res.json({
        files,
        serverInfo: { ip, port: config.port, networkUrl, qrDataUrl },
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /** Download a single file */
  router.get('/api/files/:filename', async (req, res) => {
    const filePath = await fileStore.getFilePath(
      config.dropDir,
      req.params.filename
    );
    if (!filePath) return res.status(404).json({ error: 'File not found' });
    res.download(filePath, path.basename(filePath));
  });

  /** Delete a file */
  router.delete('/api/files/:filename', async (req, res) => {
    const filePath = await fileStore.getFilePath(
      config.dropDir,
      req.params.filename
    );
    if (!filePath) return res.status(404).json({ error: 'File not found' });
    try {
      await require('fs').promises.unlink(filePath);
      res.sendStatus(204);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  /** Upload one or more files */
  router.post('/upload', (req, res) => {
    upload.array('files', 20)(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        const msg =
          err.code === 'LIMIT_FILE_SIZE'
            ? `File too large (max ${fileStore.formatBytes(config.maxFileSize)})`
            : err.message;
        return res.status(400).json({ error: msg });
      }
      if (err) return res.status(500).json({ error: err.message });

      const uploaded = (req.files || []).map((f) => ({
        name: f.filename,
        size: f.size,
      }));
      res.json({ uploaded });
    });
  });

  /** Server-Sent Events — pushed whenever the file list changes */
  router.get('/events', (req, res) => {
    res.setHeader('Content-Type',  'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection',    'keep-alive');
    res.flushHeaders();

    // Keep the connection alive with a heartbeat every 20 s
    const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 20_000);

    sseClients.add(res);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  return router;
}

module.exports = { createRouter };
