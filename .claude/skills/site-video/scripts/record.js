// Records a mobile walkthrough of the site as JPEG frames + timestamps.
//
//   node record.js <out-dir>
//
// Env: BASE (default http://localhost:4000), K (time slow-down, default 6),
//      VW / VH (CSS viewport, default 390 x 720), DSF (default 3 → 1170 x 2160).
//
// How it stays smooth: inside the page, timers, performance.now, rAF and all
// CSS/Web animations run K times slower while the screencast captures every
// real frame. encode.py then plays the frames back K times faster, so there are
// far more captured frames than the 60 fps the video needs.
//
// Timing below is always in VIDEO seconds (what the viewer sees).
const { chromium } = require('playwright');
const fs = require('fs');

const K = +(process.env.K || 6);
const VW = +(process.env.VW || 390), VH = +(process.env.VH || 720), DSF = +(process.env.DSF || 3);
const BASE = process.env.BASE || 'http://localhost:4000';
const out = process.argv[2] || 'frames';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const INIT = `
(() => {
  const K = ${K};
  const rp = performance.now.bind(performance), t0 = rp();
  performance.now = () => t0 + (rp() - t0) / K;
  const rd = Date.now, d0 = rd();
  Date.now = () => d0 + (rd() - d0) / K;
  const st = setTimeout, si = setInterval;
  window.setTimeout = (f, ms, ...a) => st(f, (ms || 0) * K, ...a);
  window.setInterval = (f, ms, ...a) => si(f, (ms || 0) * K, ...a);
  const raf = requestAnimationFrame;
  window.requestAnimationFrame = cb => raf(() => cb(performance.now()));

  // Touch indicator: visible only while a finger is down (it must read as a
  // touch, not a mouse cursor).
  const add = () => {
    const c = document.createElement('div'); c.id = '__touch';
    c.style.cssText = 'position:fixed;left:0;top:0;width:40px;height:40px;margin:-20px 0 0 -20px;border-radius:50%;background:rgba(40,40,40,.22);box-shadow:0 0 0 1px rgba(0,0,0,.12);pointer-events:none;z-index:2147483647;opacity:0;transform:scale(.6);transition:opacity .12s ease, transform .12s ease;';
    document.documentElement.appendChild(c);
    const at = t => { c.style.left = t.clientX + 'px'; c.style.top = t.clientY + 'px'; };
    addEventListener('touchstart', e => { at(e.touches[0]); c.style.transition = 'opacity .1s ease, transform .1s ease'; c.style.opacity = 1; c.style.transform = 'scale(1)'; }, { capture: true, passive: true });
    addEventListener('touchmove', e => at(e.touches[0]), { capture: true, passive: true });
    const end = () => { c.style.transition = 'opacity .28s ease, transform .28s ease'; c.style.opacity = 0; c.style.transform = 'scale(1.25)'; };
    addEventListener('touchend', end, { capture: true, passive: true });
    addEventListener('touchcancel', end, { capture: true, passive: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();

  // A finger drag driven frame by frame in page time: synthetic touch events
  // (the indicator and the site's pull-to-curation gesture listen to them) plus
  // the scroll itself. CDP touch events are too slow for this: the scroll then
  // only updates ~20 times per video second.
  window.__swipe = (x, y0, y1, dur, hold) => new Promise(done => {
    const fire = (type, y) => {
      const t = new Touch({ identifier: 1, target: document.body, clientX: x, clientY: y });
      document.body.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [t], targetTouches: type === 'touchend' ? [] : [t], changedTouches: [t], bubbles: true, cancelable: true }));
    };
    const sy = scrollY, start = performance.now();
    fire('touchstart', y0);
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / dur);
      const e = t < 0.18 ? 0.5 * Math.pow(t / 0.18, 2) * 0.18 * 1.2 : 1 - Math.pow(1 - t, 2.2) * (1 - 0.108) / Math.pow(1 - 0.18, 2.2);
      const y = y0 + (y1 - y0) * Math.min(1, e);
      window.scrollTo(0, sy + (y0 - y));
      fire('touchmove', y);
      if (t < 1) requestAnimationFrame(step);
      else setTimeout(() => { fire('touchend', y1); done(); }, hold);
    };
    requestAnimationFrame(step);
  });
})();`;

(async () => {
  // --force-device-scale-factor makes the screencast deliver device pixels
  // (without it, frames come at CSS-pixel size).
  const browser = await chromium.launch({ args: ['--force-device-scale-factor=' + DSF] });
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true, timezoneId: 'Asia/Seoul' });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Animation.enable');
  const slow = () => cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / K }).catch(() => {});
  page.on('framenavigated', f => { if (f === page.mainFrame()) slow(); });

  const frames = []; let n = 0, recording = false;
  cdp.on('Page.screencastFrame', async f => {
    if (recording) {
      const file = `${out}/${String(n++).padStart(6, '0')}.jpg`;
      fs.writeFileSync(file, Buffer.from(f.data, 'base64'));
      frames.push([file, f.metadata.timestamp]);
    }
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });

  // ---- Helpers (video seconds) ----
  const wait = vs => page.waitForTimeout(vs * 1000 * K);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, radiusX: 8, radiusY: 8, force: 1, id: 1 })) });
  const tap = async (x, y) => { await touch('touchStart', [[x, y]]); await wait(0.09); await touch('touchEnd', []); };
  const tapEl = async sel => {
    const b = await page.locator(sel).first().boundingBox();
    if (!b) throw new Error('not visible: ' + sel);
    await tap(b.x + b.width / 2, b.y + b.height / 2);
  };
  const swipe = (y0, y1, vs, x = VW * 0.62, hold = 0.05) =>
    page.evaluate(([x, y0, y1, d, h]) => window.__swipe(x, y0, y1, d, h), [x, y0, y1, vs * 1000, hold * 1000]);
  const scrollBy = (d, vs = 0.5) => swipe(VH * 0.72, VH * 0.72 - d, vs);
  const ensureVisible = async sel => {
    for (let i = 0; i < 4; i++) {
      const b = await page.locator(sel).first().boundingBox();
      if (!b) throw new Error('hidden: ' + sel);
      if (b.y > 70 && b.y + b.height < VH - 30) return;
      await scrollBy(Math.min(420, b.y - VH * 0.5), 0.45); await wait(0.25);
    }
  };
  const introDone = () => page.waitForFunction(() => !document.documentElement.classList.contains('intro'), null, { timeout: 60000, polling: 50 });
  const toggle = s => `.sec[data-sec="${s}"] .toggle`;

  // ---- Scenario ----
  // Pacing rule: a motion the viewer sees for the FIRST time gets ~0.5–1 s of
  // rest after it settles; repeats of a motion already shown move straight on.

  // Settle once, then record a refresh so the video opens with the intro.
  await page.goto(BASE + '/'); await introDone(); await wait(0.3);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: VW * DSF, maxHeight: VH * DSF });
  recording = true;
  await wait(0.5);
  await page.reload({ waitUntil: 'commit' });
  await introDone();
  await wait(1.0);

  // About (only one section can be open: close it before opening the next).
  await tapEl(toggle('about')); await wait(2.3);
  await scrollBy(300, 0.5); await wait(0.7);
  await scrollBy(-300, 0.4); await wait(0.3);
  await tapEl(toggle('about')); await wait(1.7);
  // Events
  await ensureVisible(toggle('events'));
  await tapEl(toggle('events')); await wait(2.4);
  await scrollBy(260, 0.5); await wait(0.6);
  await ensureVisible(toggle('events'));
  await tapEl(toggle('events')); await wait(1.0);
  // Thoughts → first post (opening thoughts repeats the events motion: no rest)
  await ensureVisible(toggle('thoughts'));
  await tapEl(toggle('thoughts')); await wait(1.3);
  await ensureVisible('#thoughts-list a');
  await tapEl('#thoughts-list a');
  await page.waitForLoadState('domcontentloaded'); await wait(1.4);
  await scrollBy(480, 0.6); await wait(0.35);
  await scrollBy(480, 0.6); await wait(0.5);
  await page.goBack({ waitUntil: 'commit' }); await wait(1.0);
  if (await page.locator(toggle('thoughts') + '[aria-expanded="true"]').count()) {
    await ensureVisible(toggle('thoughts'));
    await tapEl(toggle('thoughts')); await wait(1.0);
  }
  // To the bottom, then pull past it into the curation page (Are.na feed).
  for (let i = 0; i < 4 && !(await page.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2)); i++) { await scrollBy(500, 0.45); await wait(0.15); }
  await wait(0.2);
  await swipe(VH * 0.75, VH * 0.75 - 260, 0.6, VW * 0.62, 0.12);
  await page.waitForFunction(() => document.querySelectorAll('#arena img').length > 4, null, { timeout: 20000 }).catch(() => {});
  await wait(2.3);
  await scrollBy(520, 0.55); await wait(0.6);
  await scrollBy(520, 0.55); await wait(0.6);
  // Open one image large, then close it.
  const imgs = page.locator('#arena div.blk img');
  for (let i = 0; i < await imgs.count(); i++) {
    const b = await imgs.nth(i).boundingBox();
    if (b && b.y > 80 && b.y + b.height < VH - 40) { await tap(b.x + b.width / 2, b.y + b.height / 2); await wait(1.9); await tap(VW / 2, VH / 2); await wait(1.1); break; }
  }
  await scrollBy(520, 0.55); await wait(0.9);

  // ---- Done ----
  recording = false;
  await cdp.send('Page.stopScreencast');
  const t0 = frames[0][1];
  // Timestamps converted to video time.
  fs.writeFileSync(`${out}/list.json`, JSON.stringify(frames.map(([f, t]) => [f, t0 + (t - t0) / K])));
  console.log('frames', frames.length, 'video seconds', ((frames.at(-1)[1] - t0) / K).toFixed(1));
  await browser.close();
})();
