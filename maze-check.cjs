const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = 'C:\\Users\\HP\\Desktop\\环峰竞技场\\shots';
const PROFILE = path.join(OUT, 'edge-maze-profile');
const PORT = 9336;
const BASE_URL = 'file:///C:/Users/HP/Desktop/%E7%8E%AF%E5%B3%B0%E7%AB%9E%E6%8A%80%E5%9C%BA/index.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

fs.mkdirSync(OUT, { recursive: true });
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });
const child = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--hide-scrollbars',
  '--allow-file-access-from-files', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank'
], { stdio: 'ignore' });

let ws;
let id = 0;
const pending = new Map();
const exceptions = [];
const consoleErrors = [];

async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function target() {
  for (let i = 0; i < 80; i++) {
    try {
      const list = await getJson(`http://127.0.0.1:${PORT}/json/list`);
      const p = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (p) return p;
    } catch (e) {}
    await sleep(150);
  }
  throw new Error('no target');
}
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, { resolve, reject });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
}
function connect(url) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(url);
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error('ws error')));
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
        else p.resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') exceptions.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || '').join(' '));
    });
  });
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const file = path.join(OUT, name);
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  console.log(`shot ${name} ${fs.statSync(file).size}`);
}

(async () => {
  await connect((await target()).webSocketDebuggerUrl);
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${BASE_URL}?autostart&debug&map=maze` });
  await sleep(8200);
  console.log('state:', JSON.stringify(await evaluate(`(() => {
    const g = window.__ringGame, m = g.maze;
    return {
      state: g.state, map: g.map, time: +g.time.toFixed(2),
      maze: m && { size: m.size, walls: m.walls.length, spawns: m.spawns, playerStart: m.playerStart, enemyStart: m.enemyStart },
      player: g.player && { x: +g.player.x.toFixed(2), y: +g.player.y.toFixed(2), hp: g.player.hp },
      enemy: g.enemy && { x: +g.enemy.x.toFixed(2), y: +g.enemy.y.toFixed(2), hp: g.enemy.hp, stamina: +g.enemy.stamina.toFixed(1), stun: +g.enemy.stunUntil.toFixed(2), blocking: g.enemy.blocking, ai: { ...g.enemy.ai }, path: g.enemy._mazePath },
      camera: { x: +g.view?.camX?.toFixed?.(2), y: 0 },
      hudMap: document.getElementById('matchSub').textContent,
      archerHidden: document.getElementById('archerCountWrap').style.display
    };
  })()`)));
  await shot('20-maze-fog.png');

  // 视觉检查：把玩家放到迷宫中心附近的开放格，在视野内放一只 BOSS。
  console.log('setup:', JSON.stringify(await evaluate(`(() => {
    const g = window.__ringGame, m = g.maze;
    const s = m.spawns[0];
    g.player.x = s.x; g.player.y = s.y;
    g.cameraSnap = true; g.player.stamina = 100; g.player.hp = 180;
    const b = window.__ringTest.spawnMonster('boss');
    if (b) { b.x = s.x + 3; b.y = s.y; b.skill1ReadyAt = g.now + 100; b.skill2ReadyAt = g.now + 100; }
    return { player: [s.x, s.y], boss: b && [b.x, b.y] };
  })()`)));
  await sleep(600);
  await shot('21-maze-boss.png');

  console.log('errors:', JSON.stringify({ exceptions, consoleErrors }));
  await send('Browser.close').catch(() => {});
  ws.close();
  await sleep(300);
  process.exit(0);
})().catch(async (err) => {
  console.error(err.stack || err);
  try { await send('Browser.close'); } catch (e) {}
  try { child.kill(); } catch (e) {}
  process.exit(1);
});
