// Render one procedural 3D scene (scenes.js) to a silent mp4.
// Usage: node render3d.js <scene> <seconds> <out.mp4> [seed] [WxH]
// Every frame is a pure function of time, so renders are repeatable.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const fs = require('fs');

// ES modules do not load from file://, so serve this folder on a local port
function serve() {
  const types = { '.html': 'text/html', '.js': 'text/javascript' };
  const srv = http.createServer((req, res) => {
    const f = path.join(__dirname, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(__dirname) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}

(async () => {
  const [scene, secs, out, seed = '1', size = '720x1280'] = process.argv.slice(2);
  const [W, H] = size.split('x').map(Number);
  const FPS = 30, n = Math.round(parseFloat(secs) * FPS);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', e => { console.error('page error:', e.message); process.exit(1); });
  page.on('console', m => { if (m.type() === 'error') console.error('console:', m.text()); });
  const srv = await serve();
  const url = `http://127.0.0.1:${srv.address().port}/stage.html` + `?scene=${scene}&seed=${seed}&dur=${secs}`;
  await page.goto(url);
  await page.waitForFunction('window.ready === true', null, { timeout: 60000 });
  if (process.env.STILLS) {  // preview: write jpgs at the given times instead of a video
    for (const t of process.env.STILLS.split(',').map(Number)) {
      const b64 = await page.evaluate(t => window.frame(t), t);
      fs.writeFileSync(out.replace(/\.mp4$/, '') + `-${t}.jpg`, Buffer.from(b64, 'base64'));
    }
    await browser.close(); srv.close(); return;
  }
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-vf', 'scale=1080:1920:flags=lanczos', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', out],
    { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const b64 = await page.evaluate(t => window.frame(t), i / FPS);
    if (!ff.stdin.write(Buffer.from(b64, 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
    if (i % 60 === 0) process.stderr.write(`${scene} ${i}/${n} ${((Date.now() - t0) / 1000).toFixed(0)}s\n`);
  }
  ff.stdin.end();
  await new Promise(r => ff.on('close', r));
  await browser.close();
  srv.close();
  console.log('scene', scene, n, 'frames', ((Date.now() - t0) / 1000).toFixed(0), 's');
})();
