#!/usr/bin/env node
/* Check that nothing in the calculator tab scrolls the site around the guide.
   Usage: node tools/check_embed.js
   The guide is shown inside a Google Site, which can be scrolled by code in the embed but not back by the visitor.
   This puts the page in a frame inside a frame on another origin, with 200px to spare below it like the real site,
   and uses both tools step by step. The outer pages must not move. The tab menu must be in view after every step that
   opens a new view; the phone menu is pinned, so there it must always be.
   Exit code 0 = passed, 1 = problems found. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.json': 'application/json', '.png': 'image/png' };
const problems = [];
const watch = '<script>window.moved = 0; addEventListener("scroll", () => { window.moved += 1; }, true);</script>';

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  const { port } = server.address();
  const page = html => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(`<!DOCTYPE html><meta name="viewport" content="width=device-width, initial-scale=1">${watch}${html}`); };
  if (url === '/site') {
    return page(`<style>body{margin:0;height:100vh;overflow:hidden}header{height:56px}main{height:calc(100vh - 56px);overflow:hidden}div{height:calc(100vh + 144px)}iframe{width:100%;height:calc(100vh - 56px);border:0;display:block}</style>
      <header>Site</header><main><div><iframe src="http://127.0.0.1:${port}/wrapper"></iframe></div></main>`);
  }
  if (url === '/stuck') {
    return page(`<style>body{margin:0}header{position:fixed;top:0;left:0;right:0;height:56px;background:#212121;z-index:1}main{padding-top:56px}iframe{width:100%;height:calc(100vh + 136px);border:0;display:block}</style>
      <header></header><main><iframe src="http://127.0.0.1:${port}/wrapper"></iframe></main>`);
  }
  if (url === '/wrapper') {
    return page(`<style>body{margin:0;height:calc(100vh + 200px)}iframe{width:100%;height:100vh;border:0;display:block}</style><iframe src="http://localhost:${port}/?tab=resources"></iframe>`);
  }
  const file = path.join(ROOT, path.normalize(decodeURIComponent(url)).replace(/\/$/, '/index.html'));
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

async function visit(browser, name, options) {
  const context = await browser.newContext(options);
  await context.route(url => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), route => route.abort());
  const page = await context.newPage();
  page.on('pageerror', error => problems.push(`${name}: ${error.message}`));
  await page.goto(`http://localhost:${server.address().port}/site`);
  await page.waitForFunction(() => window.frames.length === 1);
  let guide;
  for (let i = 0; i < 100 && !guide; i += 1) {
    guide = page.frames().find(f => f.url().includes('tab=resources'));
    if (!guide) await page.waitForTimeout(100);
  }
  const outer = page.frames().filter(f => f !== guide);
  await guide.waitForFunction(() => document.querySelector('#calc-mode option'));

  /* Clicks from inside the page, because Playwright's own click scrolls every frame to reach its target */
  const check = async (step, menuInView) => {
    await page.waitForTimeout(120);
    for (const frame of outer) {
      if (await frame.evaluate(() => { const n = window.moved; window.moved = 0; return n; })) problems.push(`${name}, ${step}: the site around the guide scrolled`);
    }
    if (!menuInView && !options.isMobile) return;
    const menu = await guide.evaluate(() => {
      const box = [...document.querySelectorAll('.desktop-tabs, .mobile-tabs')].find(n => n.offsetHeight).getBoundingClientRect();
      return box.top >= -1 && box.bottom <= innerHeight + 1;
    });
    if (!menu) problems.push(`${name}, ${step}: the tab menu is out of view`);
  };
  const click = async (step, selector, menuInView) => {
    await guide.waitForSelector(selector, { state: 'attached' });
    await guide.evaluate(s => document.querySelector(s).click(), selector);
    await check(step, menuInView);
  };
  const down = () => guide.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

  if (await guide.evaluate(() => !!document.querySelector('.mobile-tabs').offsetHeight) !== !!options.isMobile) problems.push(`${name}: shows the wrong layout`);
  await click('close the language window', '#lang-close-btn');
  await click('open the planner', '#pl-open', true);
  await guide.waitForSelector('#planner .pl-steps');
  for (const [step, selector] of [['choose Upgrade Building', '.pl-choice.active'], ['next to step 3', '#planner .pl-foot .btn-green']]) {
    await down();
    await click(step, selector, true);
  }
  await click('back to step 2', '#planner .pl-steps [data-pl-go="1"]', true);
  await click('turn on Mercantilism', '[data-pl-bonus="merc"]');
  await click('open the pictures', '.pl-where summary');
  await click('on to step 3', '#planner .pl-steps [data-pl-go="2"]', true);
  await guide.selectOption('#pl-l-furnace', 'FC9');
  await outer[0].evaluate(() => { window.moved = 0; });
  for (const [step, selector] of [['set all levels', '#pl-match'], ['show the plan', '#planner .pl-foot .btn-green'], ['one building', '[data-pl-mode="1"]'], ['pick a building', '[data-pl-one]'],
    ['several buildings', '[data-pl-mode="2"]'], ['tap a building', '[data-pl-many]'], ['smart', '[data-pl-mode="0"]'], ['back to step 3', '#planner .pl-foot [data-pl-go="2"]'], ['step 1 from the top', '[data-pl-go="0"]'], ['back to the calculator', '#pl-back']]) {
    await down();
    await click(step, selector, /data-pl-go|btn-green|pl-back/.test(selector));
  }
  await click('open the Refined Fire Crystal calculator', '#rfc-open', true);
  const fields = [['rfc-done'], ['rfc-fc', 'rfc-have'], ['rfc-goal']];
  for (let i = 0; i < 3; i += 1) {
    for (const id of fields[i]) await guide.evaluate(([k, v]) => { const el = document.getElementById(k); el.focus({ preventScroll: true }); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, [id, id === 'rfc-goal' ? 500 : 22]);
    await check(`Refined Fire Crystals, fill in step ${i + 1}`);
    await down();
    await click(`Refined Fire Crystals, next from step ${i + 1}`, '#rfc-foot .btn-green', true);
  }
  if (await guide.$$eval('.rfc-table tbody tr', n => n.filter(x => x.offsetHeight).length) !== 6) problems.push(`${name}: the weeks do not show in step 4`);
  await down();
  await click('Refined Fire Crystals, back to step 3', '#rfc-foot [data-rfc-go="2"]', true);
  await click('Refined Fire Crystals, step 1 from the top', '#rfc-steps [data-rfc-go="0"]', true);
  await down();
  await click('Refined Fire Crystals, back to the calculator', '#rfc-back', true);
  for (const tab of ['calendar', 'chat', 'resources']) {
    await click(`${tab} tab`, `[data-tab="${tab}"]`);
    await page.waitForTimeout(700); // the page glides to the top
    await check(`${tab} tab`, true);
  }
  await context.close();
}

/* A phone can leave the site scrolled down, with the guide's top behind the site's fixed bar. The guide must then start
   below the bar, keep the reader's place, and go back to normal when the site does. */
async function checkStuckSite(browser) {
  const name = 'phone, site stuck scrolled down';
  const context = await browser.newContext({ viewport: { width: 390, height: 700 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await context.route(url => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), route => route.abort());
  const page = await context.newPage();
  page.on('pageerror', error => problems.push(`${name}: ${error.message}`));
  await page.goto(`http://localhost:${server.address().port}/stuck`);
  let guide;
  for (let i = 0; i < 100 && !guide; i += 1) {
    guide = page.frames().find(f => f.url().includes('tab=resources'));
    if (!guide) await page.waitForTimeout(100);
  }
  await guide.waitForFunction(() => document.querySelector('#calc-mode option'));
  const top = async selector => {
    const [site, inside] = [await page.evaluate(() => window.scrollY), await guide.evaluate(s => document.querySelector(s).getBoundingClientRect().top, selector)];
    return Math.round(56 - site + inside);
  };
  const move = async y => { await page.evaluate(n => window.scrollTo(0, n), y); await page.waitForTimeout(700); };
  const same = async (step, selector, wanted) => {
    const got = await top(selector);
    if (Math.abs(got - wanted) > 2) problems.push(`${name}, ${step}: ${selector} is at ${got}px on the screen instead of ${wanted}px`);
  };

  await page.waitForTimeout(700);
  const title = await top('h1');
  const windowTop = await top('#lang-modal .modal-card');
  await move(192);
  if (await page.evaluate(() => window.scrollY) !== 192) problems.push(`${name}: the test page did not scroll`);
  await same('first view', 'h1', title);
  if (await top('#lang-modal .modal-card') < Math.min(56, windowTop)) problems.push(`${name}: the language window is behind the bar`);
  await guide.evaluate(() => document.querySelector('#lang-close-btn').click());
  await guide.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(300);
  await same('scrolled down', '.mobile-tabs', 56);
  await move(0);
  await guide.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await same('site back at its top', 'h1', title);
  await context.close();
}

async function main() {
  await new Promise(done => server.listen(0, done));
  const browser = await chromium.launch();
  await Promise.all([
    visit(browser, 'computer', { viewport: { width: 1867, height: 956 } }),
    visit(browser, 'small computer', { viewport: { width: 1280, height: 640 } }),
    visit(browser, 'phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
    checkStuckSite(browser)
  ]);
  await browser.close();
  server.close();
  problems.forEach(p => console.log('PROBLEM:', p));
  console.log(`both tools in an embed at 3 screen sizes, and a site stuck scrolled down: ${problems.length} problems`);
  process.exit(problems.length ? 1 : 0);
}

main().catch(error => { console.error(error); process.exit(1); });
