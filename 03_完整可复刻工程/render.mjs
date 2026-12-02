import puppeteer from 'puppeteer-core';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';

const ROOT = process.env.ROOT || process.cwd();
const PAGE = process.env.PAGE || 'film.html';
const [, , startS, endS, outDir, stepS] = process.argv;
const start = +startS, end = +endS, step = +(stepS || 1);
fs.mkdirSync(outDir, { recursive: true });

let needCount = 0;
for (let f = start; f < end; f += step) {
  const fn = `${outDir}/f${String(f).padStart(5, '0')}.jpg`;
  if (process.env.FORCE || !fs.existsSync(fn) || fs.statSync(fn).size <= 10000) {
    needCount++;
  }
}
if (needCount === 0) {
  console.log(`[SKIP] Range ${start}..${end} in ${path.basename(outDir)} already complete.`);
  process.exit(0);
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

const srv = http.createServer((req, res) => {
  const cleanUrl = decodeURIComponent(req.url.split('?')[0]);
  const f = path.join(ROOT, cleanUrl === '/' ? PAGE : cleanUrl);
  fs.readFile(f, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(f).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  });
});

await new Promise(r => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const home = os.homedir();
  const candidates = [
    path.join(home, '.agent-browser/browsers/chrome-153.0.8010.36/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ];
  const hit = candidates.find(p => fs.existsSync(p));
  if (hit) return hit;
  for (const cmd of ['google-chrome', 'chromium', 'chromium-browser']) {
    try {
      const p = execSync(`which ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      if (p) return p;
    } catch {}
  }
  throw new Error('Cannot find Chrome/Chromium. Set CHROME_PATH=/path/to/chrome');
}

const execPath = findChrome();
const useSwift = process.env.SWIFTSHADER === '1' || process.platform === 'linux';
const glArgs = useSwift
  ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  : ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'];

const browser = await puppeteer.launch({
  executablePath: execPath,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--mute-audio',
    '--window-size=1920,1080',
    ...glArgs
  ]
});

const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
page.on('pageerror', e => console.error('PAGE_ERR:', e.message));
page.on('console', m => {
  if (m.type() === 'error') console.error('CONSOLE_ERR:', m.text());
});

await page.goto(`http://127.0.0.1:${port}/${PAGE}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction('window.READY === true', { timeout: 120000 });
await page.evaluate(() => document.fonts.ready);

const cdp = await page.createCDPSession();
const t0 = Date.now();
let done = 0;

for (let f = start; f < end; f += step) {
  const fn = `${outDir}/f${String(f).padStart(5, '0')}.jpg`;
  if (!process.env.FORCE && fs.existsSync(fn) && fs.statSync(fn).size > 10000) continue;

  const ok = await page.evaluate(t => window.renderFrame(t), f / 30.0);
  if (ok === false) continue;

  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'jpeg',
    quality: 94,
    optimizeForSpeed: true
  });
  const tmp = `${fn}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, Buffer.from(data, 'base64'));
  fs.renameSync(tmp, fn);
  done++;
  if (done % 60 === 0 || f === end - 1) {
    const elapsed = (Date.now() - t0) / 1000;
    const fps = (done / Math.max(0.1, elapsed)).toFixed(1);
    console.log(`[${path.basename(outDir)}] f=${f}/${end} (${done} rendered @ ${fps} fps)`);
  }
}

try { await Promise.race([browser.close(), new Promise(r => setTimeout(r, 800))]); } catch {}
try { browser.process()?.kill('SIGKILL'); } catch {}
try { srv.close(); } catch {}
process.exit(0);
