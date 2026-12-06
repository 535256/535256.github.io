const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = 'C:\\Users\\HP\\Desktop\\环峰竞技场\\shots';
const PROFILE = path.join(OUT, 'edge-stage3-profile');
const PORT = 9337;
const BASE_URL = 'file:///C:/Users/HP/Desktop/%E7%8E%AF%E5%B3%B0%E7%AB%9E%E6%8A%80%E5%9C%BA/index.html';

fs.mkdirSync(OUT, { recursive: true });
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });

const child = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run',
  '--hide-scrollbars', '--allow-file-access-from-files',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank'
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
let msgId = 0;
const pending = new Map();
const consoleEvents = [];
const exceptions = [];

async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function waitTarget() {
  for (let i = 0; i < 80; i++) {
    try {
      const list = await getJson(`http://127.0.0.1:${PORT}/json/list`);
      const p = list.find((t) => t.type === 'page');
      if (p) return p;
    } catch (e) {}
    await sleep(150);
  }
  throw new Error('CDP target not ready');
}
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
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error('ws error')));
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        if (m.error) p.reject(new Error(JSON.stringify(m.error)));
        else p.resolve(m.result);
      } else if (m.method === 'Runtime.consoleAPICalled') {
        consoleEvents.push((m.params.args || []).map((a) => a.value ?? a.description ?? a.type).join(' '));
      } else if (m.method === 'Runtime.exceptionThrown') {
        exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      }
    });
  });
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const f = path.join(OUT, name);
  fs.writeFileSync(f, Buffer.from(r.data, 'base64'));
  console.log(`SHOT ${name} (${fs.statSync(f).size})`);
}

(async () => {
  const target = await waitTarget();
  await connect(target.webSocketDebuggerUrl);
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${BASE_URL}?autostart&debug&map=arena` });
  await sleep(2600);

  const stage = await evaluate(`(() => {
    const t = window.__ringTest;
    t.setStage(3);
    t.goHome();
    return { profile: window.__ringProfile() };
  })()`);
  console.log('stage3 setup:', JSON.stringify(stage));
  await sleep(500);
  await shot('39-stage3-start.png');
  await evaluate(`window.__ringTest.startMatchmaking()`);
  await sleep(5200);

  const state = await evaluate(`(() => {
    const g = window.__ringGame;
    return {
      state: g.state, stage: g.stage, map: g.map, time: +g.time.toFixed(2),
      player: g.player && { x: +g.player.x.toFixed(2), y: +g.player.y.toFixed(2), hp: g.player.hp },
      enemy: g.enemy && { x: +g.enemy.x.toFixed(2), y: +g.enemy.y.toFixed(2), hp: g.enemy.hp },
      orbs: g.orbs.map(o => ({ side: o.isPlayer ? 'p' : 'e', x: +o.x.toFixed(2), y: +o.y.toFixed(2), hp: o.hp, mode: o.mode })),
      orbShots: g.orbShots.length,
      hud: {
        playerOrb: document.getElementById('playerOrbStrip').hidden,
        enemyOrb: document.getElementById('enemyOrbStrip').hidden,
        laserChip: document.getElementById('laserChip').hidden,
        laser: document.getElementById('playerLaserState').textContent
      }
    };
  })()`);
  console.log('stage3 state:', JSON.stringify(state));
  if (!state.orbs || state.orbs.length !== 2 || state.orbs.some(o => o.mode !== 2)) {
    throw new Error('第三关双方小球未初始化为模式 2');
  }
  await shot('40-stage3.png');

  const laser = await evaluate(`(() => {
    const g = window.__ringGame;
    const p = g.player;
    const e = g.enemy;
    g.monsters = []; g.arrows = []; g.warnings = [];
    g.timers = { normal: 1e9, archer: 1e9, boss: 1e9 };
    p.x = -4.0; p.y = 0; p.facing = 0; p.hp = 180;
    e.x = -0.5; e.y = 0; e.hp = 180; e.shieldActive = false;
    if (e.ai) e.ai.thinkAt = 1e12;
    e.attackReadyAt = 1e12;
    p.laserCharges = 3; p.laserCharge = 0; p.laserBeamUntil = 0;
    const before = e.hp;
    const ok = window.__ringTest.tryFireLaser(p, g.now);
    return { ok, before, charges: p.laserCharges, beam: p.laserBeamUntil > g.now };
  })()`);
  console.log('laser fire:', JSON.stringify(laser));
  await sleep(180);
  console.log('laser after:', JSON.stringify(await evaluate(`(() => {
    const g = window.__ringGame;
    return { playerHp: g.player.hp, enemyHp: g.enemy.hp, enemyShield: g.enemy.shieldActive, charges: g.player.laserCharges };
  })()`)));
  await shot('41-stage3-laser.png');

  const aiLaser = await evaluate(`(() => {
    const g = window.__ringGame, p = g.player, e = g.enemy;
    g.orbShots = [];
    p.x = 0; p.y = 0; p.hp = 180; p.shieldActive = false; p.laserBeamUntil = 0;
    e.x = 0; e.y = 2; e.hp = 120; e.laserCharges = 1; e.laserCharge = 0;
    e.laserBeamUntil = 0; e.stunUntil = 0; e.ai.thinkAt = 0;
    return { before: p.hp, enemyCharges: e.laserCharges };
  })()`);
  await sleep(240);
  const aiLaserAfter = await evaluate(`(() => ({ playerHp: __ringGame.player.hp, enemyCharges: __ringGame.enemy.laserCharges }))()`);
  console.log('ai laser:', JSON.stringify({ aiLaser, aiLaserAfter }));

  const mode = await evaluate(`(() => {
    const t = window.__ringTest;
    const p = window.__ringGame.player;
    const before = p.orb && p.orb.mode;
    t.toggleOrbMode();
    const after = p.orb && p.orb.mode;
    t.addLaserCharge(p, 100);
    return { before, after, charges: p.laserCharges, charge: p.laserCharge };
  })()`);
  console.log('mode/charge:', JSON.stringify(mode));

  const keys = await evaluate(`(() => {
    const g = window.__ringGame, p = g.player;
    p.orb.mode = 1;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'q', bubbles: true }));
    const qMode = p.orb.mode;
    p.laserCharges = 1; p.laserBeamUntil = 0;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e', bubbles: true }));
    return { qMode, charges: p.laserCharges, beam: p.laserBeamUntil > g.now };
  })()`);
  console.log('keys Q/E:', JSON.stringify(keys));

  const broken = await evaluate(`(() => {
    const g = __ringGame, p = g.player, e = g.enemy;
    p.orb.hp = 1; p.orb.dead = false;
    window.__ringTest.applyDamage(p.orb, 60, e, { sourcePos: { x: e.x, y: e.y } }, g.now);
    return { dead: p.orb.dead, reviveIn: +(p.orb.reviveAt - g.now).toFixed(2), mode: p.orb.mode };
  })()`);
  await sleep(180);
  const brokenHud = await evaluate(`document.getElementById('playerOrbHpText').textContent`);
  await shot('43-orb-revive.png');
  await evaluate(`(() => { __ringGame.player.orb.reviveAt = __ringGame.now + 0.25; })()`);
  await sleep(650);
  const revived = await evaluate(`(() => {
    const p = __ringGame.player;
    return { dead: p.orb.dead, hp: p.orb.hp, mode: p.orb.mode };
  })()`);
  await shot('44-orb-revived.png');
  if (!broken.dead || broken.reviveIn < 14.8 || !/复活/.test(brokenHud) || revived.dead || revived.hp !== 50 || revived.mode !== 2) {
    throw new Error('小球 15 秒复活或复活模式校验失败');
  }
  console.log('revive:', JSON.stringify({ broken, brokenHud, revived }));

  console.log('console:', JSON.stringify(consoleEvents));
  console.log('exceptions:', JSON.stringify(exceptions));
  await send('Browser.close').catch(() => {});
  ws.close();
  await sleep(400);
  process.exit(exceptions.length || consoleEvents.some(t => /error/i.test(t)) ? 1 : 0);
})().catch(async (err) => {
  console.error('TEST ERROR:', err.stack || err);
  try { await send('Browser.close'); } catch (e) {}
  try { child.kill(); } catch (e) {}
  process.exit(1);
});
