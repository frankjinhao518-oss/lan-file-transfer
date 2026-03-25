'use strict';

const fs   = require('fs');
const path = require('path');

/** Human-readable file size string */
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return (bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1) + ' ' + units[i];
}

/**
 * Create the drop folder if it doesn't exist yet.
 */
async function initDropDir(dropDir) {
  await fs.promises.mkdir(dropDir, { recursive: true });
  console.log('📁 Drop folder: ' + dropDir);
}

/**
 * List all files (not directories) in dropDir, sorted newest-first.
 * Returns an array of FileInfo objects.
 */
async function listFiles(dropDir) {
  let entries;
  try {
    entries = await fs.promises.readdir(dropDir);
  } catch {
    return [];
  }

  const infos = [];
  for (const name of entries) {
    if (name.startsWith('.')) continue; // skip hidden files
    const full = path.join(dropDir, name);
    try {
      const stat = await fs.promises.stat(full);
      if (!stat.isFile()) continue;
      infos.push({
        name,
        size:      stat.size,
        sizeHuman: formatBytes(stat.size),
        mtimeMs:   stat.mtimeMs,
        url:       '/api/files/' + encodeURIComponent(name),
      });
    } catch {
      // file disappeared between readdir and stat — skip
    }
  }

  infos.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return infos;
}

/**
 * Sanitize an uploaded filename:
 *  - Strip directory components (path traversal)
 *  - Replace unsafe characters with underscores
 *  - Enforce max length
 *  - Deduplicate if a file with that name already exists
 */
function sanitizeFilename(original, dropDir) {
  // Strip directory parts
  let name = path.basename(original);

  // Replace characters that aren't alphanumeric, dot, dash, or underscore
  name = name.replace(/[^a-zA-Z0-9.\-_() ]/g, '_');

  // Enforce max filename length (keep extension)
  if (name.length > 200) {
    const ext  = path.extname(name);
    const base = path.basename(name, ext).slice(0, 200 - ext.length);
    name = base + ext;
  }

  // Fallback for empty names
  if (!name || name === '.') name = 'upload_' + Date.now();

  if (!dropDir) return name;

  // Deduplicate: if file.txt exists → file_1.txt → file_2.txt …
  let candidate = name;
  let counter   = 1;
  while (fs.existsSync(path.join(dropDir, candidate))) {
    const ext  = path.extname(name);
    const base = path.basename(name, ext);
    candidate  = base + '_' + counter + ext;
    counter++;
  }
  return candidate;
}

/**
 * Resolve and validate a requested filename against dropDir.
 * Returns the absolute path if the file exists inside dropDir, otherwise null.
 * Guards against path-traversal attacks.
 */
async function getFilePath(dropDir, filename) {
  // Sanitize first (strips any traversal attempt in the filename itself)
  const safe = path.basename(filename);
  const full  = path.join(dropDir, safe);

  // Verify the resolved path is still inside dropDir
  try {
    const real    = await fs.promises.realpath(full);
    const realDir = await fs.promises.realpath(dropDir);
    if (!real.startsWith(realDir + path.sep) && real !== realDir) return null;
    return real;
  } catch {
    return null; // file doesn't exist
  }
}

module.exports = { initDropDir, listFiles, sanitizeFilename, getFilePath, formatBytes };
