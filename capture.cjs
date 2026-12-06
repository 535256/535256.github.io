const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = 'C:\\Users\\HP\\Desktop\\环峰竞技场\\shots';
const PROFILE = path.join(OUT, 'edge-cdp-profile');
const PORT = 9334;
const BASE_URL = 'file:///C:/Users/HP/Desktop/%E7%8E%AF%E5%B3%B0%E7%AB%9E%E6%8A%80%E5%9C%BA/index.html';

fs.mkdirSync(OUT, { recursive: true });
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });

const child = spawn(EDGE, [
  '--headless=new',
  '--disable-gpu',
  '--disable-extensions',
  '--no-first-run',
  '--hide-scrollbars',
  '--allow-file-access-from-files',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  'about:blank'
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.json();
}

async function waitForTarget() {
  for (let i = 0; i < 80; i++) {
    try {
      const list = await getJson(`http://127.0.0.1:${PORT}/json/list`);
      const page = list.find((t) => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) return page;
    } catch (e) { /* retry */ }
    await sleep(150);
  }
  throw new Error('CDP target not ready');
}

let ws;
let msgId = 0;
const pending = new Map();
const consoleEvents = [];
const exceptions = [];
const logEntries = [];

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

function connect(url) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(url);
    ws.addEventListener('open', () => resolve());
    ws.addEventListener('error', (e) => reject(new Error('WebSocket error')));
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
        else p.resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.consoleAPICalled') {
        const text = (msg.params.args || []).map((a) => {
          if (a.value !== undefined) return String(a.value);
          if (a.description) return a.description;
          return a.type;
        }).join(' ');
        consoleEvents.push({ type: msg.params.type, text });
      } else if (msg.method === 'Runtime.exceptionThrown') {
        exceptions.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      } else if (msg.method === 'Log.entryAdded') {
        logEntries.push({ level: msg.params.entry.level, text: msg.params.entry.text });
      }
    });
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  }
  return result.result.value;
}

async function screenshot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const file = path.join(OUT, name);
  fs.writeFileSync(file, Buffer.from(result.data, 'base64'));
  console.log(`screenshot: ${file} (${fs.statSync(file).size} bytes)`);
}

async function navigate(url, waitMs = 2400) {
  await send('Page.navigate', { url });
  await sleep(waitMs);
}

(async () => {
  const target = await waitForTarget();
  await connect(target.webSocketDebuggerUrl);
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
  });

  // 开始界面
  await navigate(BASE_URL, 2600);
  console.log('start state:', JSON.stringify(await evaluate(`(() => ({
    hasGame: !!window.__ringGame,
    state: window.__ringGame?.state,
    profile: window.__ringProfile?.(),
    startVisible: !document.getElementById('screenStart').hidden,
    canvasW: document.getElementById('gameCanvas').width,
    canvasH: document.getElementById('gameCanvas').height
  }))()`)));
  await screenshot('01-start.png');

  // 对局：匹配 + 3 秒倒计时 + 若干秒战斗
  await navigate(`${BASE_URL}?autostart&debug&map=arena`, 8200);
  console.log('game state:', JSON.stringify(await evaluate(`(() => {
    const g = window.__ringGame;
    return {
      state: g?.state,
      time: g?.time,
      hudHidden: document.getElementById('hud').hidden,
      player: g?.player ? { x: +g.player.x.toFixed(2), y: +g.player.y.toFixed(2), hp: g.player.hp, stamina: +g.player.stamina.toFixed(1), dead: g.player.dead } : null,
      enemy: g?.enemy ? { x: +g.enemy.x.toFixed(2), y: +g.enemy.y.toFixed(2), hp: g.enemy.hp, stamina: +g.enemy.stamina.toFixed(1), dead: g.enemy.dead } : null,
      monsters: g?.monsters?.map(m => ({ kind: m.kind, hp: m.hp, x: +m.x.toFixed(2), y: +m.y.toFixed(2) })),
      timerText: document.getElementById('matchTimer').textContent
    };
  })()`)));
  await screenshot('02-game.png');

  // 护盾视觉
  console.log('shield:', JSON.stringify(await evaluate(`(() => {
    const g = window.__ringGame;
    const p = g.player;
    const e = g.enemy;
    g.monsters = [];
    g.arrows = [];
    g.warnings = [];
    g.timers = { normal: 1e9, archer: 1e9, boss: 1e9 };
    p.x = -5; p.y = 0; p.hp = 180; p.stamina = 100;
    p.shieldActive = false; p.shieldUntil = 0; p.shieldReadyAt = 0;
    e.x = 5; e.y = 0; e.attackReadyAt = 1e12; e.ai.thinkAt = 1e12;
    const ok = window.__ringTest.tryActivateShield(p, g.now);
    return { ok, active: p.shieldActive, until: +(p.shieldUntil - g.now).toFixed(2) };
  })()`)));
  await sleep(400);
  await screenshot('11-shield.png');

  // 强制生成全部怪物用于视觉检查
  console.log('spawn all:', JSON.stringify(await evaluate(`(() => {
    const t = window.__ringTest;
    const g = window.__ringGame;
    g.player.x = -7; g.player.y = 0;
    g.enemy.x = 7; g.enemy.y = 0;
    t.spawnMonster('normal');
    t.spawnMonster('archer');
    t.spawnMonster('boss');
    const boss = g.monsters.find(m => m.kind === 'boss');
    if (boss) { boss.x = 0; boss.y = 0; boss.skill1ReadyAt = g.now + 100; boss.skill2ReadyAt = g.now + 100; }
    return g.monsters.map(m => m.kind);
  })()`)));
  await sleep(700);
  await screenshot('03-monsters.png');

  // 胜利结算
  console.log('win:', JSON.stringify(await evaluate(`(() => {
    const g = window.__ringGame;
    if (g.state === 'playing') window.__ringTest.endMatch('win', '击败对手 · 对手生命值归零', g.now);
    return { state: g.state, result: g.result };
  })()`)));
  await sleep(1500);
  await screenshot('04-result-win.png');
  console.log('result DOM:', JSON.stringify(await evaluate(`(() => ({
    hidden: document.getElementById('screenResult').hidden,
    title: document.getElementById('resultTitle').textContent,
    duration: document.getElementById('resultDuration').textContent,
    delta: document.getElementById('resultDelta').textContent,
    rating: document.getElementById('resultRating').textContent,
    rank: document.getElementById('resultRank').textContent,
    flow: document.getElementById('resultRatingFlow').textContent
  }))()`)));

  // 排行榜
  console.log('rank:', JSON.stringify(await evaluate(`(() => {
    window.__ringTest.openRanking();
    return { hidden: document.getElementById('screenRank').hidden };
  })()`)));
  await sleep(600);
  await screenshot('05-rank.png');
  console.log('rank rows:', JSON.stringify(await evaluate(`(() => ({
    rows: document.querySelectorAll('#rankList .rank-row').length,
    first: document.querySelector('#rankList .rank-row')?.innerText,
    self: document.querySelector('#rankList .rank-row.is-self')?.innerText,
    my: document.getElementById('myRankPanel').innerText
  }))()`)));

  console.log('console:', JSON.stringify(consoleEvents));
  console.log('exceptions:', JSON.stringify(exceptions));
  console.log('log:', JSON.stringify(logEntries.filter(e => e.level === 'error')));

  await send('Browser.close').catch(() => {});
  ws.close();
  await sleep(500);
  process.exit(0);
})().catch(async (err) => {
  console.error('TEST ERROR:', err && err.stack || err);
  try { await send('Browser.close'); } catch (e) {}
  try { child.kill(); } catch (e) {}
  process.exit(1);
});
