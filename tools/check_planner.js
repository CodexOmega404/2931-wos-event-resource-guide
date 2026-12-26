#!/usr/bin/env node
/* Check the SvS Points Planner in a real browser against data/buildings.json.
   Usage: node tools/check_planner.js [number of random players, default 60]
   It replays every plan step by step: nothing may be spent twice, every requirement must be met,
   the points must add up, and the first upgrade left out must really be out of reach.
   Exit code 0 = passed, 1 = problems found. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const LANGS = ['en', 'ko', 'zh', 'ja', 'es', 'pt', 'tr', 'ar', 'id', 'de', 'fr', 'it'];
const TYPES = { '.html': 'text/html', '.json': 'application/json', '.png': 'image/png' };
const RUNS = Number(process.argv[2]) || 60;
const problems = [];
let shortages = 0;
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/buildings.json'), 'utf8')).buildings;
const events = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/events.json'), 'utf8')).events;
const worth = name => events.svsprep.scoring.find(s => s.action === name).points;
const B = Object.fromEntries(data.map(b => [b.id, b]));
const place = (id, label) => B[id].levels.findIndex(r => r[0] === label);
const RES = ['meat', 'wood', 'coal', 'iron', 'fc', 'rfc'];

const server = http.createServer((req, res) => {
  const file = path.join(ROOT, path.normalize(decodeURIComponent(req.url.split('?')[0])).replace(/\/$/, '/index.html'));
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

/* A plan's cost for one upgrade, worked out here on its own */
function cost(id, i, bonus) {
  const [, res, seconds] = B[id].levels[i];
  const out = {};
  RES.forEach((r, n) => { out[r] = n < 4 ? Math.ceil(res[n] * (1 - bonus.zinman * 0.03) - 1e-6) : res[n]; });
  const speed = Math.max(bonus.speed - (bonus.nowMerc ? 10 : 0) - [0, 5, 7, 9, 12, 15][bonus.nowPet || 0] - [0, 10, 15][bonus.nowVp || 0], bonus.zinman * 3) + (bonus.merc ? 10 : 0) + [0, 5, 7, 9, 12, 15][bonus.pet || 0] + [0, 10, 15][bonus.vp || 0];
  let minutes = seconds / 60 / (1 + speed / 100);
  if (bonus.double) minutes *= 0.8;
  out.min = Math.ceil(Math.max(0, minutes - [0, 2, 3, 4, 6, 8][bonus.agnes] * 60) - 1e-6);
  return out;
}

const met = (at, id, i) => B[id].levels[i][4].every(([need, label]) => at[need] >= place(need, label));

function replay(name, player, result, targets) {
  const left = { ...player.have };
  const at = Object.fromEntries(Object.entries(player.levels).map(([id, label]) => [id, place(id, label)]));
  let points = 0;
  result.lines.forEach(line => {
    const [id, from, to] = line.split('|');
    if (at[id] !== place(id, from)) problems.push(`${name}: ${line} does not start at the current level`);
    while (at[id] < place(id, to)) {
      const i = at[id] + 1;
      if (!met(at, id, i)) problems.push(`${name}: ${id} ${B[id].levels[i][0]} is missing a requirement`);
      const c = cost(id, i, player.bonus);
      Object.keys(c).forEach(k => { left[k] -= c[k]; });
      points += c.fc * worth('fc') + c.rfc * worth('rfc') + c.min * worth('spd_build');
      at[id] = i;
    }
  });
  Object.keys(left).forEach(k => { if (left[k] < 0) problems.push(`${name}: spends ${-left[k]} ${k} too much`); });
  points = Math.floor(points * (100 + 2 * player.bonus.valeria) / 100);
  if (points !== result.points) problems.push(`${name}: shows ${result.points} points, should be ${points}`);
  targets.filter(id => id in at && at[id] + 1 < B[id].levels.length && met(at, id, at[id] + 1)).forEach(id => {
    const c = cost(id, at[id] + 1, player.bonus);
    if (Object.keys(c).every(k => left[k] >= c[k])) problems.push(`${name}: ${id} ${B[id].levels[at[id] + 1][0]} still fits but is left out`);
  });
  /* The shortage must agree with what is left: cost of the next upgrade minus the leftovers */
  const next = result.short;
  if (next && met(at, next.id, at[next.id] + 1)) {
    const c = cost(next.id, at[next.id] + 1, player.bonus);
    [['fc', 'Fire Crystal'], ['rfc', 'Refined Fire Crystal']].forEach(([k, title]) => {
      const want = Math.max(0, c[k] - left[k]);
      const shown = Number((next.amounts[title] || '0').replace(/,/g, ''));
      if (shown !== want) problems.push(`${name}: ${next.id} is short of ${want} ${k}, the page shows ${shown}`);
      shortages += 1;
    });
  }
  return result.lines.length;
}

/* A possible city: every building between what the Furnace needed and what it allows */
function randomPlayer(random) {
  const pick = (a, b) => a + Math.floor(random() * (b - a + 1));
  const F = B.furnace.levels;
  const f = random() < 0.8 ? pick(20, F.length - 1) : pick(0, 20);
  const levels = { furnace: F[f][0] };
  const at = { furnace: f };
  ['embassy', ...data.map(b => b.id).filter(id => id !== 'furnace' && id !== 'embassy')].forEach(id => {
    let max = -1;
    while (max + 1 < B[id].levels.length && B[id].levels[max + 1][4].every(([n, l]) => at[n] >= place(n, l))) max += 1;
    let min = 0;
    F.slice(0, f + 1).forEach(r => r[4].forEach(([n, l]) => { if (n === id) min = Math.max(min, place(id, l)); }));
    if (max < min) return;
    at[id] = pick(Math.max(min, max - 12), max);
    levels[id] = B[id].levels[at[id]][0];
  });
  const size = 10 ** (random() * 2);
  const have = { fc: pick(0, 100 * size), rfc: pick(0, 15 * size), meat: pick(0, 1e8 * size), wood: pick(0, 1e8 * size), coal: pick(0, 2e7 * size), iron: pick(0, 5e6 * size), min: pick(0, 6000 * size) };
  const bonus = { speed: pick(0, 1) * pick(0, 15000) / 100, nowMerc: random() < 0.2, nowPet: pick(0, 1) * pick(0, 5), nowVp: pick(0, 2), merc: random() < 0.4, pet: pick(0, 5), vp: pick(0, 2), double: random() < 0.3, agnes: pick(0, 5), zinman: pick(0, 5), valeria: pick(0, 10) };
  return { levels, have, bonus };
}

async function read(page) {
  return page.evaluate(() => ({
    points: Number(document.getElementById('pl-points').dataset.points),
    lines: [...document.querySelectorAll('[data-pl-line]')].map(li => li.dataset.plLine),
    short: [...document.querySelectorAll('[data-pl-short]')].map(el => ({ id: el.dataset.plShort, amounts: Object.fromEntries([...el.querySelectorAll('[title]')].map(c => [c.title, c.innerText.trim()])) }))[0],
    text: document.getElementById('planner').innerText
  }));
}

/* Types the player into the form, as a visitor would */
async function enter(page, player) {
  await page.click('#planner .pl-steps [data-pl-go="1"]');
  await page.evaluate(({ have, bonus }) => {
    const set = (sel, value) => {
      const el = document.querySelector(sel);
      if (el.type === 'checkbox') el.checked = value; else el.value = value;
      ['input', 'change'].forEach(type => el.dispatchEvent(new Event(type, { bubbles: true })));
    };
    const general = Math.floor(have.min / 3);
    [['build', have.min - general], ['general', general]].forEach(([k, n]) => { set(`[data-pl-unit="${k}"]`, 'm'); set(`[data-pl-have="${k}"]`, n); });
    ['meat', 'wood', 'coal', 'iron'].forEach(k => { set(`[data-pl-unit="${k}"]`, 'K'); set(`[data-pl-have="${k}"]`, have[k] / 1000); });
    ['fc', 'rfc'].forEach(k => set(`[data-pl-have="${k}"]`, have[k]));
    Object.keys(bonus).forEach(k => set(`[data-pl-bonus="${k}"]`, bonus[k]));
  }, player);
  await page.click('#planner .pl-steps [data-pl-go="2"]');
  await page.evaluate(levels => {
    const set = (id, value) => {
      const el = document.querySelector(`[data-pl-level="${id}"]`);
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    document.querySelectorAll('[data-pl-level]').forEach(el => { if (el.value) set(el.dataset.plLevel, ''); });
    ['furnace', 'embassy', ...Object.keys(levels)].forEach(id => { if (levels[id]) set(id, levels[id]); });
  }, player.levels);
  const shown = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-pl-level]')].filter(el => el.value).map(el => [el.dataset.plLevel, el.value])));
  Object.keys(player.levels).forEach(id => { if (shown[id] !== player.levels[id]) problems.push(`level ${id}: chose ${player.levels[id]}, shows ${shown[id]}`); });
  await page.click('#planner .pl-steps [data-pl-go="3"]');
}

async function main() {
  await new Promise(done => server.listen(0, done));
  const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route(url => !url.href.startsWith(base), route => route.abort());
  const page = await context.newPage();
  page.on('pageerror', error => problems.push(error.message));
  await page.goto(`${base}?tab=resources`);
  await page.waitForFunction(() => document.querySelector('#calc-mode option'));
  await page.evaluate(() => { if (!document.getElementById('lang-modal').classList.contains('hidden')) document.getElementById('lang-close-btn').click(); });
  await page.click('#pl-open');
  await page.waitForSelector('#planner .pl-steps');

  /* The alliance's own example: Furnace FC 9 to FC 10 with exactly what the game asks */
  const exact = { levels: { furnace: 'FC9', embassy: 'FC9', 'marksman-camp': 'FC9' }, bonus: { speed: 0, merc: false, pet: 0, vp: 0, double: false, agnes: 0, zinman: 0, valeria: 0 },
    have: { min: 144000, meat: 8e8, wood: 8e8, coal: 165e6, iron: 42e6, fc: 1575, rfc: 420 } };
  await enter(page, exact);
  let r = await read(page);
  if (r.lines.join() !== 'furnace|FC9|FC10' || r.points !== 20070000) problems.push(`FC 9 to FC 10: got ${r.lines.join()} and ${r.points} points`);
  await enter(page, { ...exact, have: { ...exact.have, rfc: 419 } });
  r = await read(page);
  if (r.lines[0] !== 'furnace|FC9|FC9-4') problems.push(`one Refined Fire Crystal short: got ${r.lines.join()}`);
  if (!/\b1\b/.test(r.text.split('You are short of:')[1] || '')) problems.push('one Refined Fire Crystal short: the shortage is not shown');

  /* The ways players write numbers, in a language with decimal points and one with decimal commas */
  const typed = async (lang, fc, meat) => {
    await page.evaluate(n => { document.getElementById('btn-lang-picker').click(); [...document.querySelectorAll('.lang-option-card')].find(c => c.querySelector('.lang-sub').textContent === n).click(); }, lang);
    await enter(page, exact);
    await page.click('#planner .pl-steps [data-pl-go="1"]');
    await page.fill('#pl-fc', fc);
    await page.selectOption('[data-pl-unit="meat"]', 'M');
    await page.fill('#pl-meat', meat);
    await page.click('#planner .pl-steps [data-pl-go="3"]');
    const { lines, points } = await read(page);
    if (lines.join() !== 'furnace|FC9|FC10' || points !== 20070000) problems.push(`${lang} "${fc}" and "${meat}": got ${lines.join()} and ${points} points`);
  };
  for (const [fc, meat] of [['1,575', '800'], ['1575', '0.8B'], ['1 575', '800m'], ['1.575', '800.0']]) await typed('English', fc, meat);
  for (const [fc, meat] of [['1.575', '800,0'], ['1575', '0,8B'], ['1.575', '1.800']]) await typed('German', fc, meat);
  await page.evaluate(() => { document.getElementById('btn-lang-picker').click(); [...document.querySelectorAll('.lang-option-card')].find(c => c.querySelector('.lang-sub').textContent === 'English').click(); });

  /* 1.11B typed over an M is 1,110,000,000, the same as 1,110,000 K, and leaves 310M after FC 10 */
  const meatLeft = async (n, unit) => {
    await page.click('.pl-steps [data-pl-go="1"]');
    await page.selectOption('[data-pl-unit="meat"]', unit);
    await page.fill('#pl-meat', n);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('wos_svs_planner_v1')));
    await page.click('.pl-steps [data-pl-go="3"]');
    return `${saved.have.meat}${saved.unit.meat} ${await page.$eval('.pl-table tbody tr:nth-child(5)', row => row.innerText)}`;
  };
  const typedB = (await meatLeft('1.11B', 'M')).replace('1.11B', '');
  const inFull = (await meatLeft('1110000', 'K')).replace('1110000K', '');
  if (typedB !== inFull || !typedB.includes('310M')) problems.push(`1.11B and 1,110,000K differ: ${typedB} and ${inFull}`);

  /* With no speedups left to finish it, the next upgrade can still be started for its crystals */
  await enter(page, { ...exact, have: { ...exact.have, min: 100 } });
  r = await read(page);
  const extra = (350 * 2000 + 70 * 30000 + 100 * 30).toLocaleString('en-US');
  if (r.points !== 0 || !r.text.includes(extra)) problems.push(`starting an upgrade: expected 0 points and ${extra} extra`);

  /* All seven bonuses at once, worked out by hand: 100 days / (1 + (95.80 + 10 + 15 + 15)%) x 0.8, minus 8 hours for each of the 5 builds */
  const all = { speed: 95.8, merc: true, pet: 5, vp: 2, double: true, agnes: 5, zinman: 5, valeria: 10 };
  await enter(page, { ...exact, bonus: all });
  r = await read(page);
  const perBuild = Math.ceil(28800 / 2.358 * 0.8 - 480);
  const points = Math.floor((1575 * 2000 + 420 * 30000 + 5 * perBuild * 30) * 1.2);
  if (r.points !== points) problems.push(`all bonuses: ${r.points} points, should be ${points}`);
  /* The alliance's own two readings: 95.80% with nothing running, 105.80% while Vice President. Same plan. */
  const own = { ...all, vp: 1, zinman: 0 };
  await enter(page, { ...exact, bonus: { ...own, nowMerc: false, nowPet: 0, nowVp: 0 } });
  const off = await read(page);
  await enter(page, { ...exact, bonus: { ...own, speed: 105.8, nowMerc: false, nowPet: 0, nowVp: 1 } });
  const on = await read(page);
  if (!off.points || JSON.stringify(off) !== JSON.stringify(on)) problems.push(`95.80% and 105.80% as Vice President give different plans: ${off.points} and ${on.points}`);
  await page.click('#planner .pl-steps [data-pl-go="1"]');
  const sum = () => page.$eval('#pl-sum', el => el.innerText.trim());
  if ((await sum()).replace(/\s+/g, ' ') !== 'Your permanent bonus: 105.8% − 10% Vice President = 95.8%') problems.push(`the permanent bonus reads: ${await sum()}`);
  await page.fill('#pl-speed', '5');
  if (!(await sum()).startsWith('This number is lower')) problems.push(`a number below the running buffs gives no warning: ${await sum()}`);
  await enter(page, { ...exact, bonus: { ...all, nowMerc: false, nowPet: 0, nowVp: 0 } });
  await page.click('#planner .pl-steps [data-pl-go="1"]');
  const effect = () => page.$eval('#pl-effect', el => el.innerText);
  let shows = await effect();
  for (const want of ['+135.8%', '−20%', '−8h', '−15%', '+20%', '3d 1h 26m']) if (!shows.includes(want)) problems.push(`all bonuses: the summary lacks ${want}: ${shows}`);
  await page.uncheck('[data-pl-bonus="merc"]');
  shows = await effect();
  if (!shows.includes('+125.8%')) problems.push(`Mercantilism off: the summary did not follow: ${shows}`);
  /* Zinman's own speed is in the number from the game, so it counts only when that is missing */
  await page.fill('#pl-speed', '');
  shows = await effect();
  if (!shows.includes('+45%')) problems.push(`no number from the game: Zinman should count, got ${shows}`);
  /* Entries saved before Mercantilism, Builder's Aide and Vice President had their own menus */
  await page.evaluate(() => localStorage.setItem('wos_svs_planner_v1', JSON.stringify({ have: { meat: '1.11B', wood: '930.49', fc: '1781' }, unit: { build: 'd', general: 'h', meat: 'M', wood: 'M', coal: 'M', iron: 'M' }, bonus: { speed: '40', double: true, agnes: 5, zinman: 5, valeria: 10 }, levels: { furnace: 'FC9' } })));
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#calc-mode option'));
  await page.click('#pl-open');
  await page.waitForSelector('#planner .pl-steps');
  await page.click('#planner .pl-steps [data-pl-go="1"]');
  const kept = await page.evaluate(() => ['#pl-meat', '[data-pl-unit="meat"]', '#pl-wood', '#pl-fc', '[data-pl-unit="general"]', '#pl-speed', '#pl-b-nowVp', '#pl-b-nowPet', '#pl-b-pet', '#pl-b-vp', '#pl-b-agnes', '#pl-b-zinman', '#pl-b-valeria'].map(s => document.querySelector(s).value).join(' ')
    + [...document.querySelectorAll('#planner [type=checkbox]')].map(c => ` ${c.dataset.plBonus}:${c.checked}`).join(''));
  if (kept !== '1.11 B 930.49 1781 h 40 0 0 0 0 5 5 10 nowMerc:false merc:false double:true') problems.push(`saved entries: ${kept}`);
  await page.click('#planner .pl-steps [data-pl-go="0"]');
  await page.click('#planner .pl-choice.active');
  if (!await page.isVisible('#pl-meat')) problems.push('Upgrade Building does not lead to What you have');

  let seed = 2931;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  let steps = 0;
  for (let n = 0; n < RUNS; n += 1) {
    const player = randomPlayer(random);
    await enter(page, player);
    for (const mode of [0, 1, 2]) {
      await page.click(`[data-pl-mode="${mode}"]`);
      if (!await page.$('#pl-points')) continue;
      const targets = mode === 0 ? Object.keys(player.levels)
        : await page.$$eval(mode === 1 ? '[data-pl-one].active' : '[data-pl-many].active', list => list.map(b => b.dataset.plOne || b.dataset.plMany));
      steps += replay(`player ${n + 1} mode ${mode} ${JSON.stringify(player)}`, player, await read(page), targets);
    }
  }

  /* Wording and layout in every language, on a phone and a small phone */
  await enter(page, exact);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const lang of LANGS) {
      await page.evaluate(n => {
        document.getElementById('btn-lang-picker').click();
        [...document.querySelectorAll('.lang-option-card')].find(c => c.querySelector('.lang-sub').textContent === n).click();
      }, { en: 'English', ko: 'Korean', zh: 'Chinese', ja: 'Japanese', es: 'Spanish', pt: 'Portuguese', tr: 'Turkish', ar: 'Arabic', id: 'Indonesian', de: 'German', fr: 'French', it: 'Italian' }[lang]);
      /* The game's Backpack summary shows 1.11B, 930.49M and so on: typed with the menu, or with the letter */
      for (const letters of [false, true]) {
        await page.click('.pl-steps [data-pl-go="1"]');
        for (const [k, n, unit] of [['meat', '1.11', 'B'], ['wood', '930.49', 'M'], ['coal', '203.81', 'M'], ['iron', '71480', 'K']]) {
          await page.selectOption(`[data-pl-unit="${k}"]`, letters ? 'K' : unit);
          await page.fill(`#pl-${k}`, '');
          await page.locator(`#pl-${k}`).pressSequentially(letters ? n + (k === 'meat' ? unit : unit.toLowerCase()) : n);
          const shown = await page.inputValue(`#pl-${k}`) + await page.inputValue(`[data-pl-unit="${k}"]`);
          if (shown !== n + unit) problems.push(`${lang}: typed ${n}${unit}, the box and menu show ${shown}`);
        }
        await page.click('.pl-steps [data-pl-go="3"]');
        await page.click('[data-pl-mode="0"]');
        const left = await page.$$eval('.pl-table tbody tr', rows => rows.slice(4).map(r => r.lastElementChild.innerText.replace(/[,٫]/, '.')).join(' '));
        if (left !== '310M 130M 38.8M 29.4M') problems.push(`${lang}, numbers as the game shows them${letters ? ' with letters' : ''}: ${left} left`);
      }
      for (const view of ['0', '1', '2', '3', 'm1', 'm2', 'm0']) {
        await page.click(view[0] === 'm' ? `[data-pl-mode="${view[1]}"]` : `.pl-steps [data-pl-go="${view}"]`);
        if (view === '1') await page.click('.pl-where summary');
        const bad = await page.evaluate(() => {
          const box = document.getElementById('planner');
          const hit = box.innerText.match(/undefined|\[object|NaN|Infinity|\{[a-z]\}/);
          const wide = [...box.querySelectorAll('*')].find(el => el.getBoundingClientRect().right > innerWidth + 1 || el.getBoundingClientRect().left < -1);
          return [document.documentElement.lang, hit && `shows "${hit[0]}"`, wide && `${wide.className || wide.tagName} leaves the screen`].filter(Boolean);
        });
        if (bad[0] !== lang || bad.length > 1) problems.push(`${lang} ${width}px view ${view}: ${bad.join(', ')}`);
      }
    }
  }
  await browser.close();
  server.close();
  [...new Set(problems)].slice(0, 25).forEach(p => console.log('PROBLEM:', p));
  console.log(`${RUNS} random players, ${steps} plan lines replayed, ${shortages} shortages, ${LANGS.length} languages: ${problems.length} problems`);
  process.exit(problems.length ? 1 : 0);
}

main().catch(error => { console.error(error); process.exit(1); });
