const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = 'C:\\Users\\HP\\Desktop\\环峰竞技场\\shots';
const PROFILE = path.join(OUT, 'edge-maze-verify-profile');
const PORT = 9337;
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
let passed = 0;
const failed = [];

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
function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed.push(name);
    console.log(`FAIL ${name}`);
  }
  if (detail !== undefined) console.log(`     ${JSON.stringify(detail)}`);
}
async function navigate(url, wait) {
  await send('Page.navigate', { url });
  await sleep(wait);
}

(async () => {
  await connect((await target()).webSocketDebuggerUrl);
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  await navigate(`${BASE_URL}?autostart&debug&map=maze`, 8200);
  const snap = await evaluate(`(() => {
    const g = window.__ringGame, m = g.maze;
    return {
      state: g.state, map: g.map, time: +g.time.toFixed(2),
      size: m && m.size, cells: m && m.cells, walls: m && m.walls.length,
      spawns: m && m.spawns.map(s => ({ x: s.x, y: s.y, c: s.c, r: s.r })),
      playerStart: m && m.playerStart, enemyStart: m && m.enemyStart,
      player: g.player && { x: +g.player.x.toFixed(2), y: +g.player.y.toFixed(2) },
      enemy: g.enemy && { x: +g.enemy.x.toFixed(2), y: +g.enemy.y.toFixed(2), lastSeenAt: g.enemy.ai.lastSeenAt, patrolStarted: g.enemy.ai.patrolStarted },
      vision: window.__ringConfig.MAZE.visionRadius,
      archerTimerInfinite: g.timers.archer === Infinity,
      archerHidden: document.getElementById('archerCountWrap').style.display,
      hudMap: document.getElementById('matchSub').textContent,
      cam: { x: +window.__ringView.camX.toFixed(2), y: +window.__ringView.camY.toFixed(2) },
      mapLabel: window.__ringConfig.MAZE.size
    };
  })()`);

  check('迷宫地图已进入 playing，map=maze', snap.state === 'playing' && snap.map === 'maze', snap);
  check('迷宫为 120×120、20×20 格，且存在墙体', snap.size === 120 && snap.cells === 20 && snap.walls > 100, { size: snap.size, cells: snap.cells, walls: snap.walls });
  check('恰好三个迷宫刷怪点', Array.isArray(snap.spawns) && snap.spawns.length === 3, snap.spawns);
  check('双方出生点在 (1,1)/(18,18) 格中心', snap.playerStart.x === -51 && snap.playerStart.y === -51 && snap.enemyStart.x === 51 && snap.enemyStart.y === 51, { playerStart: snap.playerStart, enemyStart: snap.enemyStart });
  check('视野半径 4.5U，HUD 显示迷宫与视野', snap.vision === 4.5 && snap.hudMap.includes('迷雾迷宫') && snap.hudMap.includes('4.5U'), { vision: snap.vision, hud: snap.hudMap });
  check('弓箭手计时关闭、HUD 隐藏弓箭计数', snap.archerTimerInfinite === true && snap.archerHidden === 'none', { archerTimerInfinite: snap.archerTimerInfinite, archerHidden: snap.archerHidden });
  check('AI 初始未看见玩家，已开始巡逻并离开出生点', snap.enemy.lastSeenAt < 0 && snap.enemy.patrolStarted === true && (Math.hypot(snap.enemy.x - 51, snap.enemy.y - 51) > 2), snap.enemy);

  const monsterSpawn = await evaluate(`(() => {
    const g = window.__ringGame;
    g.monsters.length = 0;
    g.respawnQueue.length = 0;
    const archer = window.__ringTest.spawnMonster('archer');
    const normal = window.__ringTest.spawnMonster('normal');
    const boss = window.__ringTest.spawnMonster('boss');
    const near = (m) => m && g.maze.spawns.some(s => Math.hypot(s.x - m.x, s.y - m.y) < 0.01);
    return {
      archerNull: archer === null,
      normalNearSpawn: near(normal),
      bossNearSpawn: near(boss),
      normalPos: normal && [normal.x, normal.y],
      bossPos: boss && [boss.x, boss.y],
      archerCount: g.monsters.filter(m => m.kind === 'archer' && !m.dead).length
    };
  })()`);
  check('迷宫不生成弓箭手', monsterSpawn.archerNull && monsterSpawn.archerCount === 0, monsterSpawn);
  check('普通怪与 BOSS 生在三个随机刷怪点之一', monsterSpawn.normalNearSpawn && monsterSpawn.bossNearSpawn, monsterSpawn);

  const aiVision = await evaluate(`(() => {
    const g = window.__ringGame, e = g.enemy, p = g.player;
    p.x = e.x + 1.2; p.y = e.y; p.stamina = 100; p.hp = 180;
    g.cameraSnap = true;
    e.ai.lastSeenAt = -999;
    return { before: e.ai.lastSeenAt, d: Math.hypot(p.x - e.x, p.y - e.y) };
  })()`);
  await sleep(450);
  const aiSeen = await evaluate(`(() => {
    const g = window.__ringGame;
    return { lastSeenAt: g.enemy.ai.lastSeenAt, playerHP: g.player.hp };
  })()`);
  check('AI 走进 4.5U 视野后能看见玩家', aiVision.d < 4.5 && aiSeen.lastSeenAt > 0, { ...aiVision, ...aiSeen });

  const spawnTimer = await evaluate(`(() => {
    const g = window.__ringGame;
    g.monsters.length = 0;
    g.respawnQueue.length = 0;
    g.timers.normal = 10;
    g.time = 10;
    return { before: g.monsters.length };
  })()`);
  await sleep(250);
  const spawnTimerAfter = await evaluate(`(() => {
    const g = window.__ringGame;
    return {
      normal: g.monsters.filter(m => m.kind === 'normal' && !m.dead).length,
      archer: g.monsters.filter(m => m.kind === 'archer' && !m.dead).length,
      boss: g.monsters.filter(m => m.kind === 'boss' && !m.dead).length,
      time: +g.time.toFixed(2)
    };
  })()`);
  check('到达 10s 生成普通怪，且仍不生成弓箭手', spawnTimerAfter.normal >= 1 && spawnTimerAfter.archer === 0, { spawnTimer, spawnTimerAfter });

  const bossSlam = await evaluate(`(() => {
    const g = window.__ringGame, m = g.maze;
    g.monsters.length = 0;
    g.respawnQueue.length = 0;
    g.player.x = m.spawns[0].x; g.player.y = m.spawns[0].y; g.player.hp = 180; g.player.stamina = 100;
    const b = window.__ringTest.spawnMonster('boss');
    b.x = m.spawns[0].x + 3; b.y = m.spawns[0].y;
    b.skill1ReadyAt = g.now + 0.1;
    b.skill2ReadyAt = g.now + 100;
    b.attackReadyAt = g.now + 100;
    return { boss: [b.x, b.y], player: [g.player.x, g.player.y] };
  })()`);
  await sleep(800);
  const slamWarn = await evaluate(`(() => {
    const g = window.__ringGame, b = g.monsters.find(m => m.kind === 'boss' && !m.dead);
    return { airborne: !!b.airborne, warnings: g.warnings.length, landing: b.landing, hp: g.player.hp };
  })()`);
  check('迷宫 BOSS 砸地生成 3 个预警圈并升空', slamWarn.airborne === true && slamWarn.warnings === 3, { ...bossSlam, slamWarn });
  await sleep(3100);
  const slamDone = await evaluate(`(() => {
    const g = window.__ringGame, b = g.monsters.find(m => m.kind === 'boss' && !m.dead);
    return { airborne: !!b.airborne, warnings: g.warnings.length, hp: g.player.hp, landing: b.landing };
  })()`);
  check('迷宫 BOSS 砸地 3 秒后落地并清除预警', slamDone.airborne === false && slamDone.warnings === 0, slamDone);

  const boundary = await evaluate(`(() => {
    const g = window.__ringGame;
    g.player.x = 58.8; g.player.y = 0; g.player.stamina = 100;
    return { before: [g.player.x, g.player.y] };
  })()`);
  await send('Runtime.evaluate', { expression: `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }))` });
  await sleep(500);
  await send('Runtime.evaluate', { expression: `window.dispatchEvent(new KeyboardEvent('keyup', { key: 'd' }))` });
  const boundaryAfter = await evaluate(`(() => {
    const g = window.__ringGame;
    return { x: +g.player.x.toFixed(2), y: +g.player.y.toFixed(2) };
  })()`);
  check('迷宫实体被围墙限制在地图边界内', Math.abs(boundaryAfter.x) < 60 && Math.abs(boundaryAfter.y) < 60, { boundary, boundaryAfter });

  const indicator = await evaluate(`(() => {
    const g = window.__ringGame;
    const p = g.player, e = g.enemy;
    p.x = g.maze.playerStart.x; p.y = g.maze.playerStart.y;
    p.dead = false; e.dead = false;
    e.x = p.x + 20; e.y = p.y;
    const far = __ringTest.mazeEnemyIndicator();
    e.x = p.x; e.y = p.y;
    const near = __ringTest.mazeEnemyIndicator();
    return { far, near };
  })()`);
  check('迷宫迷雾外显示敌方方向箭头，进入视野后隐藏',
    !!indicator.far && indicator.far.active === true && Math.abs(indicator.far.angle) < 0.01 && indicator.near === null,
    indicator);

  await navigate(`${BASE_URL}?autostart&debug`, 7200);
  const randomMap = await evaluate(`(() => {
    const g = window.__ringGame;
    return { state: g.state, map: g.map, pendingMap: g.pendingMap };
  })()`);
  check('不带 map 参数时按闯关进度进入第 1 关竞技场', randomMap.state === 'playing' && randomMap.map === 'arena' && randomMap.pendingMap === 'arena', randomMap);

  console.log(JSON.stringify({ passed, failed, exceptions, consoleErrors }));
  await send('Browser.close').catch(() => {});
  ws.close();
  await sleep(300);
  process.exit(failed.length || exceptions.length || consoleErrors.length ? 1 : 0);
})().catch(async (err) => {
  console.error(err.stack || err);
  try { await send('Browser.close'); } catch (e) {}
  try { child.kill(); } catch (e) {}
  process.exit(1);
});
