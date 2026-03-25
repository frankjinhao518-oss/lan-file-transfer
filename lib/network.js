'use strict';

const os   = require('os');
const fs   = require('fs');

/**
 * Detect whether we're running inside WSL (any version).
 */
function isWsl() {
  try {
    const version = fs.readFileSync('/proc/version', 'utf8');
    return /microsoft/i.test(version);
  } catch {
    return false;
  }
}

/**
 * In WSL2, the guest VM IP (172.x.x.x) is behind NAT and unreachable from
 * other LAN devices. The Windows host IP is listed as the DNS nameserver in
 * /etc/resolv.conf — we use that as the "reachable" address, but we also
 * need to warn the user that port-forwarding is required.
 */
function getWslHostIp() {
  try {
    const resolv = fs.readFileSync('/etc/resolv.conf', 'utf8');
    const match  = resolv.match(/^nameserver\s+([\d.]+)/m);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/**
 * Preferred interface names, in priority order.
 * We try these first before falling back to "any non-loopback IPv4".
 */
const PREFERRED = [
  'en0',       // macOS Wi-Fi
  'en1',       // macOS Ethernet / second adapter
  'eth0',      // Linux Ethernet
  'wlan0',     // Linux Wi-Fi
  'Wi-Fi',     // Windows
  'Ethernet',  // Windows
];

/**
 * Scan os.networkInterfaces() and return the best LAN IPv4 address.
 * Returns null if nothing suitable is found.
 */
function scanInterfaces() {
  const ifaces = os.networkInterfaces();

  // First pass: preferred interface names
  for (const name of PREFERRED) {
    const addrs = ifaces[name];
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) return addr.address;
    }
  }

  // Second pass: any non-loopback IPv4 (catches enp3s0, wlp2s0, etc.)
  for (const addrs of Object.values(ifaces)) {
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) return addr.address;
    }
  }

  return null;
}

/**
 * Returns the best IP address to advertise to other LAN devices.
 *
 * Edge cases handled:
 *  - WSL2: the VM IP is NAT'd; we return the Windows host IP and warn the user.
 *  - No suitable interface: fallback to 127.0.0.1 with a warning.
 */
function getLanIp() {
  if (isWsl()) {
    const vmIp   = scanInterfaces(); // usually 172.x.x.x in WSL2
    const hostIp = getWslHostIp();

    if (hostIp && vmIp && vmIp.startsWith('172.')) {
      // WSL2 NAT situation
      console.warn(
        '\n⚠️  WSL2 detected — your VM address (' + vmIp + ') is behind NAT.\n' +
        '   Other LAN devices cannot reach it directly.\n' +
        '   The Windows host IP (' + hostIp + ') is shown below,\n' +
        '   but you must set up port forwarding for it to work:\n\n' +
        '   netsh interface portproxy add v4tov4 ' +
        'listenaddress=0.0.0.0 listenport=3000 ' +
        'connectaddress=' + vmIp + ' connectport=3000\n\n' +
        '   Alternatively, run LanDrop on the Windows side for full LAN access.\n'
      );
      return hostIp;
    }

    // WSL1 or WSL2 with a proper bridge — vmIp should be reachable
    if (vmIp) return vmIp;
  }

  const ip = scanInterfaces();
  if (ip) return ip;

  console.warn('\n⚠️  Could not detect LAN IP — falling back to 127.0.0.1.\n' +
    '   Other devices on your network will NOT be able to connect.\n');
  return '127.0.0.1';
}

module.exports = { getLanIp };
