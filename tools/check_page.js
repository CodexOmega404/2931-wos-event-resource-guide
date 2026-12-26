#!/usr/bin/env node
/* Open the page in a real browser and check every tab and popup.
   Usage: node tools/check_page.js [--fast | --part=1/2]
   Needs Playwright. --fast checks today only; --part=1/2 and --part=2/2 split the full check in two.
   Exit code 0 = passed, 1 = problems found. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const LANGS = ['en', 'ko', 'zh', 'ja', 'es', 'pt', 'tr', 'ar', 'id', 'de', 'fr', 'it'];
const TYPES = { '.html': 'text/html', '.json': 'application/json' };
const DAY = 86400000;
const GAME_ICONS = '\uE010\uE013\uE014\uE015\uE016\uE017\uE019'; // the game's own pictures, tested in its chat
const GAME_EMOJIS = GAME_ICONS + fs.readFileSync(path.join(__dirname, 'in_game_emojis.txt'), 'utf8').replace(/\s/g, '');
const problems = [];

const server = http.createServer((req, res) => {
  const file = path.join(ROOT, path.normalize(decodeURIComponent(req.url.split('?')[0])).replace(/\/$/, '/index.html'));
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

async function checkScenario(browser, base, { offset, zone, mode, width }) {
  const label = `+${offset}d ${zone} ${mode} ${width}px`;
  const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: zone });
  await context.route(url => !url.href.startsWith(base), route => route.abort());
  const page = await context.newPage();
  page.on('pageerror', error => problems.push(`${label}: ${error.message}`));
  await page.clock.setFixedTime(new Date(Date.now() + offset * DAY));
  await page.addInitScript(m => localStorage.setItem('wos_resource_matrix_v3', JSON.stringify({ timeMode: m })), mode);
  await page.goto(base);
  await page.waitForSelector('#matrix-tbody tr', { state: 'attached', timeout: 10000 });
  const found = await page.evaluate(([langs, gameEmojis]) => {
    const allowed = new Set(gameEmojis);
    const bad = [];
    const broken = /undefined|\[object|NaN|Invalid Date|\{[a-z]\}/;
    const look = where => {
      const hit = document.body.innerText.match(broken);
      if (hit) bad.push(`${where}: shows "${hit[0]}"`);
    };
    const native = {};
    document.getElementById('btn-lang-picker').click();
    const cards = [...document.querySelectorAll('.lang-option-card')];
    if (cards.length !== langs.length) bad.push(`${cards.length} languages offered`);
    cards.forEach((_, i) => {
      document.getElementById('btn-lang-picker').click();
      document.querySelectorAll('.lang-option-card')[i].click();
      const lang = document.documentElement.lang;
      native[lang] = true;
      const modal = document.getElementById('detail-modal');
      const openAll = (selector, where) => {
        const count = document.querySelectorAll(selector).length;
        for (let n = 0; n < count; n += 1) {
          document.querySelectorAll(selector)[n].click();
          if (modal.classList.contains('hidden')) bad.push(`${lang} ${where} ${n}: popup did not open`);
          else if (document.getElementById('modal-body').innerText.trim().length < 3) bad.push(`${lang} ${where} ${n}: empty popup`);
          look(`${lang} ${where} ${n}`);
          document.getElementById('modal-close-btn').click();
        }
        return count;
      };
      ['daily', 'resources', 'calendar', 'chat'].forEach(tab => {
        document.querySelector(`[data-tab="${tab}"]`).click();
        look(`${lang} ${tab}`);
        if (document.documentElement.scrollWidth > window.innerWidth + 1) bad.push(`${lang} ${tab}: page is wider than the screen`);
        if (tab === 'daily') {
          ['svs', 'week'].forEach(m => {
            document.querySelector(`[data-matrix-mode="${m}"]`).click();
            openAll('#matrix-tbody button', `matrix ${m}`);
          });
          openAll('#events-strip button', 'event strip');
        }
        if (tab === 'resources') {
          const select = document.getElementById('calc-mode');
          if (select.options.length && document.getElementById('rec-panel').classList.contains('hidden')) document.getElementById('rec-btn').click();
          [...select.options].map(o => o.value).forEach(value => {
            select.value = value;
            select.dispatchEvent(new Event('change'));
            look(`${lang} recommendation ${value}`);
            if (document.getElementById('rec-panel').innerText.trim().length < 30) bad.push(`${lang} recommendation ${value}: empty`);
            document.querySelectorAll('#calc-inputs input').forEach(input => { input.value = 3; input.dispatchEvent(new Event('input')); });
            look(`${lang} calculator ${value}`);
          });
          document.getElementById('rfc-open').click();
          const shown = [...document.querySelectorAll('#tab-resources > .card')].filter(c => c.offsetHeight).map(c => c.id).join();
          if (shown !== 'rfc-card') bad.push(`${lang} Refined Fire Crystals: shows ${shown}`);
          for (let n = 0; n < 4; n += 1) {
            document.querySelector(`#rfc-steps [data-rfc-go="${n}"]`).click();
            document.querySelector('.rfc-rates').open = true;
            look(`${lang} Refined Fire Crystals step ${n + 1}`);
            if (document.documentElement.scrollWidth > window.innerWidth + 1) bad.push(`${lang} Refined Fire Crystals step ${n + 1}: page is wider than the screen`);
          }
          [[0, '', ''], [26, 500, 150], [25, 1781, 102], [0, 900, 60], [100, 0, 3000]].forEach(([done, fc, goal]) => {
            Object.entries({ done, fc, goal }).forEach(([k, v]) => { document.getElementById(`rfc-${k}`).value = v; });
            document.getElementById('rfc-goal').dispatchEvent(new Event('input', { bubbles: true }));
            look(`${lang} Refined Fire Crystals ${goal}`);
            const paces = document.querySelectorAll('.rfc-table tbody tr').length; // fewer when a pace already reaches the target this week
            if (goal === 3000 ? paces !== 6 : !paces !== !goal) bad.push(`${lang} Refined Fire Crystals ${goal}: wrong number of weekly paces`);
            if (document.documentElement.scrollWidth > window.innerWidth + 1) bad.push(`${lang} Refined Fire Crystals ${goal}: page is wider than the screen`);
          });
          document.getElementById('rfc-back').click();
          if (document.getElementById('calc-card').classList.contains('hidden')) bad.push(`${lang} Refined Fire Crystals: the back button does not return`);
        }
        if (tab === 'calendar') {
          const weeks = document.querySelectorAll('#calendar-weeks button').length;
          for (let w = 0; w < weeks; w += 1) {
            document.querySelectorAll('#calendar-weeks button')[w].click();
            openAll('#calendar-tbody tr', `calendar week ${w}`);
          }
        }
        if (tab === 'chat') {
          document.querySelectorAll('.chat-pre').forEach((pre, n) => {
            const text = pre.dataset.copy; // what the Copy button puts in the clipboard
            const inbox = 'inbox' in pre.dataset; // the Alliance Inbox message: no emojis, 512 characters, 11 line breaks
            const symbols = text.match(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u2190-\u21FF\u2300-\u2BFF\uFE0F\u200D\uE000-\uF8FF\u{1F000}-\u{1FAFF}]/gu) || [];
            const refused = [...new Set(symbols.filter(c => inbox || !allowed.has(c)))];
            if (refused.length) bad.push(`${lang} chat ${n}: ${inbox ? 'emojis in the inbox message' : "not in the game's emoji set"}: ${refused.map(c => `${c} U+${c.codePointAt(0).toString(16)}`).join(', ')}`);
            if (text.length > (inbox ? 512 : 500)) bad.push(`${lang} chat ${n}: ${text.length} characters`);
            if ((text.match(/\n/g) || []).length > (inbox ? 11 : 10)) bad.push(`${lang} chat ${n}: too many line breaks`);
          });
        }
      });
    });
    langs.forEach(l => { if (!native[l]) bad.push(`language ${l} did not load`); });
    return bad;
  }, [LANGS, GAME_EMOJIS]);
  found.forEach(f => problems.push(`${label}: ${f}`));
  await context.close();
}

/* The language window opens on a first visit only, and never when the browser blocks saved data */
async function checkFirstVisit(browser, base) {
  const visit = async (label, { locale, blocked, act, lang }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 }, locale });
    await context.route(url => !url.href.startsWith(base), route => route.abort());
    if (blocked) await context.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }));
    const page = await context.newPage();
    page.on('pageerror', error => problems.push(`${label}: ${error.message}`));
    const isOpen = () => page.evaluate(() => !document.getElementById('lang-modal').classList.contains('hidden'));
    const load = () => page.goto(base).then(() => page.waitForSelector('#matrix-tbody tr', { state: 'attached', timeout: 10000 }));
    await load();
    if (await isOpen() === !!blocked) problems.push(`${label}: language window ${blocked ? 'opened' : 'did not open'} on the first visit`);
    if (act) {
      await act(page);
      if (await isOpen()) problems.push(`${label}: language window did not close`);
      await load();
      if (await isOpen()) problems.push(`${label}: language window came back`);
    }
    const shown = await page.evaluate(() => document.documentElement.lang);
    if (shown !== lang) problems.push(`${label}: page is in ${shown}, expected ${lang}`);
    await context.close();
  };
  await Promise.all([
    visit('first visit, pick', { locale: 'de-DE', act: page => page.click('.lang-option-card:has-text("한국어")', { timeout: 5000 }), lang: 'ko' }),
    visit('first visit, continue', { locale: 'ja-JP', act: page => page.click('#lang-footer-close-btn', { timeout: 5000 }), lang: 'ja' }),
    visit('first visit, saved data blocked', { locale: 'es-ES', blocked: true, lang: 'es' })
  ]);
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const all = [
    { offset: 0, zone: 'UTC', mode: 'utc', width: 390 },
    { offset: 0, zone: 'Asia/Manila', mode: 'local', width: 390 },
    { offset: 1, zone: 'America/Los_Angeles', mode: 'local', width: 1200 },
    { offset: 4, zone: 'Asia/Kolkata', mode: 'local', width: 390 },
    { offset: 9, zone: 'Asia/Manila', mode: 'utc', width: 390 },
    { offset: 12, zone: 'Asia/Manila', mode: 'local', width: 390 },
    { offset: 21, zone: 'UTC', mode: 'utc', width: 1200 },
    { offset: 45, zone: 'Asia/Manila', mode: 'local', width: 390 }
  ];
  const part = (process.argv.find(a => a.startsWith('--part=')) || '').slice(7).split('/').map(Number);
  if (part.length !== 2) part.length = 0;
  const scenarios = process.argv.includes('--fast') ? all.slice(0, 2) : all.filter((_, i) => !part.length || i % part[1] === part[0] - 1);
  for (let i = 0; i < scenarios.length; i += 2) {
    await Promise.all(scenarios.slice(i, i + 2).map(s => checkScenario(browser, base, s)));
  }
  await checkFirstVisit(browser, base);
  await browser.close();
  server.close();
  problems.slice(0, 40).forEach(p => console.log('PROBLEM:', p));
  console.log(`${scenarios.length} dates and time zones in ${LANGS.length} languages: ${problems.length} problems`);
  process.exit(problems.length ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
