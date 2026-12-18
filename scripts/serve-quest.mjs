#!/usr/bin/env node
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const CERTS_DIR = path.join(ROOT_DIR, '.certs');
const CERT_PATH = path.join(CERTS_DIR, 'quest-cert.pem');
const KEY_PATH = path.join(CERTS_DIR, 'quest-key.pem');
const META_PATH = path.join(CERTS_DIR, 'cert-meta.json');

const HTTPS_PORT = Number(process.env.QUEST_HTTPS_PORT || 8443);
const HTTP_PORT = Number(process.env.QUEST_HTTP_PORT || 8080);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav'
};

function detectLanIp() {
  const nets = os.networkInterfaces();
  // Prefer macOS Wi-Fi interface en0 first
  const preferredOrder = ['en0', 'en1', 'wlan0', 'eth0'];
  for (const name of preferredOrder) {
    const entries = nets[name];
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

function ensureBuilt() {
  const forceBuild = process.argv.includes('--build');
  const indexHtml = path.join(DIST_DIR, 'index.html');
  if (!forceBuild && fs.existsSync(indexHtml)) {
    return;
  }
  console.log('\n🔨 Building MONK PLUSH VR production bundle...');
  const res = spawnSync('npm', ['run', 'build'], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });
  if (res.status !== 0) {
    console.error('❌ Build failed! Fix build errors before launching Quest 3 server.');
    process.exit(1);
  }
}

function ensureSelfSignedCert(lanIp) {
  fs.mkdirSync(CERTS_DIR, { recursive: true });
  let needsGen = !fs.existsSync(CERT_PATH) || !fs.existsSync(KEY_PATH);

  if (!needsGen && fs.existsSync(META_PATH)) {
    try {
      const meta = JSON.parse(fs.readFileSync(META_PATH, 'utf8'));
      if (meta.lanIp !== lanIp) {
        needsGen = true;
      }
    } catch {
      needsGen = true;
    }
  }

  if (!needsGen) {
    return {
      cert: fs.readFileSync(CERT_PATH),
      key: fs.readFileSync(KEY_PATH)
    };
  }

  console.log(`🔐 Generating local HTTPS certificate for Meta Quest 3 (${lanIp})...`);
  const hostname = os.hostname();
  const san = [
    `IP:${lanIp}`,
    'IP:127.0.0.1',
    'DNS:localhost',
    'DNS:*.local',
    hostname ? `DNS:${hostname}` : null,
    hostname && !hostname.endsWith('.local') ? `DNS:${hostname}.local` : null
  ]
    .filter(Boolean)
    .join(',');

  const cnfPath = path.join(CERTS_DIR, 'openssl.cnf');
  fs.writeFileSync(
    cnfPath,
    [
      '[req]',
      'default_bits = 2048',
      'prompt = no',
      'default_md = sha256',
      'distinguished_name = dn',
      'x509_extensions = v3_ext',
      '',
      '[dn]',
      'CN = MONK PLUSH VR Local Quest Server',
      '',
      '[v3_ext]',
      'basicConstraints = CA:FALSE',
      'keyUsage = digitalSignature, keyEncipherment',
      'extendedKeyUsage = serverAuth',
      `subjectAltName = ${san}`
    ].join('\n'),
    'utf8'
  );

  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '365',
      '-keyout',
      KEY_PATH,
      '-out',
      CERT_PATH,
      '-config',
      cnfPath
    ],
    { stdio: 'pipe' }
  );

  fs.writeFileSync(
    META_PATH,
    JSON.stringify({ lanIp, generatedAt: new Date().toISOString() }, null, 2),
    'utf8'
  );

  return {
    cert: fs.readFileSync(CERT_PATH),
    key: fs.readFileSync(KEY_PATH)
  };
}

// --- Pure JS Minimal QR Code Generator (Version 3-L, 29x29, up to 53 bytes) ---
function generateAsciiQR(text) {
  try {
    const dataBytes = Buffer.from(text, 'utf8');
    // Version 3-L: 29x29, 55 data codewords, 15 EC codewords (total 70)
    if (dataBytes.length > 52) return null;

    const SIZE = 29;
    const DATA_CW = 55;
    const EC_CW = 15;

    // 1. Build bit stream: Byte mode (0100), 8-bit length, payload, terminator, pad bytes
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(dataBytes.length, 8);
    for (const b of dataBytes) pushBits(b, 8);
    pushBits(0, Math.min(4, DATA_CW * 8 - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      codewords.push(v);
    }
    const padCycle = [0xec, 0x11];
    let padIdx = 0;
    while (codewords.length < DATA_CW) {
      codewords.push(padCycle[padIdx++ % 2]);
    }

    // 2. Reed-Solomon EC over GF(256), poly 0x11d
    const gfExp = new Uint8Array(512);
    const gfLog = new Uint8Array(256);
    let x = 1;
    for (let i = 0; i < 255; i++) {
      gfExp[i] = x;
      gfLog[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) gfExp[i] = gfExp[i - 255];
    const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : gfExp[gfLog[a] + gfLog[b]]);

    let gen = [1];
    for (let i = 0; i < EC_CW; i++) {
      const next = new Array(gen.length + 1).fill(0);
      for (let j = 0; j < gen.length; j++) {
        next[j] ^= gen[j];
        next[j + 1] ^= gfMul(gen[j], gfExp[i]);
      }
      gen = next;
    }

    const ec = new Array(EC_CW).fill(0);
    for (const b of codewords) {
      const factor = b ^ ec.shift();
      ec.push(0);
      for (let i = 0; i < EC_CW; i++) {
        ec[i] ^= gfMul(gen[i + 1], factor);
      }
    }

    const allCW = [...codewords, ...ec];
    const allBits = [];
    for (const cw of allCW) {
      for (let i = 7; i >= 0; i--) allBits.push((cw >> i) & 1);
    }
    // 7 remainder bits for version 3
    for (let i = 0; i < 7; i++) allBits.push(0);

    // 3. Matrix layout
    const mat = Array.from({ length: SIZE }, () => new Int8Array(SIZE).fill(-1));
    const isFunc = Array.from({ length: SIZE }, () => new Uint8Array(SIZE));

    const setMod = (r, c, val, func = true) => {
      if (r < 0 || c < 0 || r >= SIZE || c >= SIZE) return;
      mat[r][c] = val ? 1 : 0;
      if (func) isFunc[r][c] = 1;
    };

    const drawFinder = (tr, tc) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = tr + dr;
          const c = tc + dc;
          if (r < 0 || c < 0 || r >= SIZE || c >= SIZE) continue;
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setMod(r, c, inOuter && (onBorder || inCenter), true);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, SIZE - 7);
    drawFinder(SIZE - 7, 0);

    // Alignment pattern at (22, 22) for Version 3
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        setMod(22 + dr, 22 + dc, dark, true);
      }
    }

    // Timing patterns
    for (let i = 8; i < SIZE - 8; i++) {
      setMod(6, i, i % 2 === 0, true);
      setMod(i, 6, i % 2 === 0, true);
    }

    // Dark module & reserve format areas
    setMod(SIZE - 8, 8, 1, true);
    for (let i = 0; i < 9; i++) {
      if (!isFunc[8][i]) setMod(8, i, 0, true);
      if (!isFunc[i][8]) setMod(i, 8, 0, true);
    }
    for (let i = 0; i < 8; i++) {
      setMod(8, SIZE - 1 - i, 0, true);
      setMod(SIZE - 1 - i, 8, 0, true);
    }

    // Place data bits with mask 0 ((r + c) % 2 === 0)
    let bitIdx = 0;
    let upward = true;
    for (let right = SIZE - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let i = 0; i < SIZE; i++) {
        const r = upward ? SIZE - 1 - i : i;
        for (let colOff = 0; colOff < 2; colOff++) {
          const c = right - colOff;
          if (!isFunc[r][c]) {
            const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
            const masked = (r + c) % 2 === 0 ? bit ^ 1 : bit;
            mat[r][c] = masked;
          }
        }
      }
      upward = !upward;
    }

    // Format info for EC Level L (01) + Mask 0 (000) -> 0b111011111000100 (0x77c4)
    const fmt = 0x77c4;
    const fmtBits = [];
    for (let i = 14; i >= 0; i--) fmtBits.push((fmt >> i) & 1);
    const coords1 = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
    ];
    const coords2 = [
      [SIZE - 1, 8], [SIZE - 2, 8], [SIZE - 3, 8], [SIZE - 4, 8],
      [SIZE - 5, 8], [SIZE - 6, 8], [SIZE - 7, 8],
      [8, SIZE - 8], [8, SIZE - 7], [8, SIZE - 6], [8, SIZE - 5],
      [8, SIZE - 4], [8, SIZE - 3], [8, SIZE - 2], [8, SIZE - 1]
    ];
    for (let i = 0; i < 15; i++) {
      mat[coords1[i][0]][coords1[i][1]] = fmtBits[i];
      mat[coords2[i][0]][coords2[i][1]] = fmtBits[i];
    }

    // Render compactly with Unicode half-blocks (2 rows per line, 2-module quiet zone)
    const pad = 2;
    const total = SIZE + pad * 2;
    const get = (r, c) => {
      const rr = r - pad;
      const cc = c - pad;
      if (rr < 0 || cc < 0 || rr >= SIZE || cc >= SIZE) return 0;
      return mat[rr][cc] === 1 ? 1 : 0;
    };

    const lines = [];
    for (let r = 0; r < total; r += 2) {
      let line = '    ';
      for (let c = 0; c < total; c++) {
        const top = get(r, c);
        const bot = r + 1 < total ? get(r + 1, c) : 0;
        if (top && bot) line += '█';
        else if (top && !bot) line += '▀';
        else if (!top && bot) line += '▄';
        else line += ' ';
      }
      lines.push(line);
    }
    return lines.join('\n');
  } catch {
    return null;
  }
}

function serveDistFile(req, res) {
  const urlObj = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
  let relPath = decodeURIComponent(urlObj.pathname);
  if (relPath === '/' || relPath === '') relPath = '/index.html';

  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath);

  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
      'Permissions-Policy': 'xr-spatial-tracking=(self)'
    });
    res.end(data);
  });
}

function createHttpHelperHtml(httpsUrl) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>MONK PLUSH VR — Switch to HTTPS for Meta Quest 3</title>
  <style>
    body {
      margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
      background: radial-gradient(circle at top, #1e3a8a, #0f172a);
      color: #fff; font-family: system-ui, -apple-system, sans-serif; padding: 20px; text-align: center;
    }
    .card {
      max-width: 560px; background: rgba(15,23,42,0.92); border: 4px solid #ffca28;
      border-radius: 24px; padding: 32px 28px; box-shadow: 0 20px 50px rgba(0,0,0,0.5);
    }
    h1 { margin: 0 0 10px; font-size: 2.1rem; color: #ffeb3b; }
    p { color: #cbd5e1; line-height: 1.5; font-size: 1.05rem; }
    a.btn {
      display: inline-block; margin: 18px 0; padding: 18px 34px; border-radius: 18px;
      background: linear-gradient(180deg, #00e676, #00c853); color: #0f172a;
      font-size: 1.3rem; font-weight: 900; text-decoration: none;
      box-shadow: 0 6px 0 #007a33;
    }
    .tip {
      margin-top: 14px; font-size: 0.9rem; color: #94a3b8;
      background: rgba(30,41,59,0.8); padding: 12px 16px; border-radius: 14px;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>🐵 MONK PLUSH VR</h1>
    <p>Meta Quest 3 WebXR requires a secure <b>HTTPS</b> connection!</p>
    <a class="btn" href="${httpsUrl}">🥽 LAUNCH VR (HTTPS)</a>
    <div class="tip">
      <b>First time on Quest 3?</b><br/>
      When Quest Browser says <i>"Your connection is not private"</i>, tap <b>Advanced → Proceed to ${new URL(httpsUrl).hostname}</b> (it's just your own Mac on home Wi-Fi!).
    </div>
  </div>
</body>
</html>`;
}

// --- Main Startup ---
function listenWithFallback(server, startPort, maxOffset, host = '0.0.0.0') {
  return new Promise((resolve, reject) => {
    let port = startPort;
    const tryListen = () => {
      const onError = (err) => {
        server.off('listening', onListening);
        if (err && err.code === 'EADDRINUSE' && port < startPort + maxOffset) {
          port += 1;
          tryListen();
        } else {
          reject(err);
        }
      };
      const onListening = () => {
        server.off('error', onError);
        // Keep a safe error listener after binding
        server.on('error', (err) => {
          console.error(`⚠️ Server error on port ${port}:`, err.message);
        });
        resolve(port);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    };
    tryListen();
  });
}

async function main() {
  ensureBuilt();
  const lanIp = detectLanIp();
  const creds = ensureSelfSignedCert(lanIp);

  const httpsServer = https.createServer(creds, serveDistFile);
  let actualHttpsPort;
  try {
    actualHttpsPort = await listenWithFallback(httpsServer, HTTPS_PORT, 20, '0.0.0.0');
  } catch (err) {
    console.error('❌ Could not bind HTTPS server port:', err.message);
    process.exit(1);
  }

  const questHttpsUrl = `https://${lanIp}:${actualHttpsPort}`;

  const httpServer = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(createHttpHelperHtml(questHttpsUrl));
  });

  let actualHttpPort = null;
  try {
    actualHttpPort = await listenWithFallback(httpServer, HTTP_PORT, 20, '0.0.0.0');
  } catch (err) {
    console.warn(`⚠️ Optional HTTP redirect helper skipped (${err.message}). HTTPS Quest server is still running!`);
  }

  const questHttpUrl = actualHttpPort ? `http://${lanIp}:${actualHttpPort}` : '(disabled - ports busy)';

  let shuttingDown = false;
  function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\n👋 Stopping MONK PLUSH VR Quest 3 server...');
    try { httpsServer.close(); } catch { /* noop */ }
    if (actualHttpPort) {
      try { httpServer.close(); } catch { /* noop */ }
    }
    process.exit(0);
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  const qr = generateAsciiQR(questHttpsUrl);
  const desktopPreviewUrl = `https://localhost:${actualHttpsPort}`;

  console.log('');
  console.log('╔══════════════════════════════════════════════════════════════╗');
  console.log('║        🐵 MONK PLUSH VR — META QUEST 3 LAUNCH SERVER        ║');
  console.log('║           "No Legs. All Arms. Total Mayhem."                ║');
  console.log('╠══════════════════════════════════════════════════════════════╣');
  console.log(`║  🥽 QUEST 3 VR URL (HTTPS):  ${questHttpsUrl.padEnd(30)} ║`);
  console.log(`║  🔁 EASY HTTP HELPER:        ${questHttpUrl.padEnd(30)} ║`);
  console.log(`║  💻 DESKTOP PREVIEW:         ${desktopPreviewUrl.padEnd(30)} ║`);
  console.log('╠══════════════════════════════════════════════════════════════╣');
  console.log('║  3-STEP QUEST 3 LAUNCH:                                      ║');
  console.log('║   1. Put on Meta Quest 3 (same Wi-Fi as this Mac)            ║');
  console.log('║   2. Open Meta Quest Browser & type the HTTPS URL above      ║');
  console.log('║      (First time: tap Advanced -> Proceed to local Mac)      ║');
  console.log('║   3. Tap the big green "ENTER VR (META QUEST 3)" button!     ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');
  if (qr) {
    console.log('\n  Scan QR to copy/open Quest 3 HTTPS URL:\n');
    console.log(qr);
  }
  console.log('\n  Press Ctrl+C to stop the server.\n');

  if (process.argv.includes('--open') && process.platform === 'darwin') {
    setTimeout(() => {
      try {
        const child = spawn('open', [desktopPreviewUrl], { stdio: 'ignore', detached: true });
        child.unref();
      } catch {
        // ignore
      }
    }, 600);
  }
}

main();
