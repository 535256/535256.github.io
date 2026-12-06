const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = 'C:\\Users\\HP\\Desktop\\环峰竞技场\\shots';
const PROFILE = path.join(OUT, 'edge-ai-profile');
const PORT = 9337;
const BASE_URL = 'file:///C:/Users/HP/Desktop/%E7%8E%AF%E5%B3%B0%E7%AB%9E%E6%8A%80%E5%9C%BA/index.html?autostart&debug&map=arena';

fs.mkdirSync(OUT, { recursive: true });
if (fs.existsSync(PROFILE)) fs.rmSync(PROFILE, { recursive: true, force: true });

const child = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run',
  '--hide-scrollbars', '--allow-file-access-from-files', '--window-size=1440,900',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank'
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const exceptions = [];
const consoleErrors = [];

async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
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
    ws.addEventListener('error', () => reject(new Error('WebSocket error')));
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
        else p.resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        exceptions.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exception');
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        consoleErrors.push((msg.params.args || []).map((a) => a.value ?? a.description ?? a.type).join(' '));
      }
    });
  });
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true, userGesture: true
  });
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  }
  return r.result?.value;
}

function resetExpr({ ex, ey, px, py, ehp = 180, php = 180, ehcd = 0 }) {
  const healCdExpr = ehcd ? `__ringTest.now() + ${ehcd}` : '0';
  return `(() => {
    const g = window.__ringGame;
    const p = g.player, e = g.enemy;
    g.state = 'playing'; g.countdown = 0;
    g.monsters = []; g.arrows = []; g.warnings = []; g.effects = []; g.respawnQueue = [];
    g.timers = { normal: Infinity, archer: Infinity, boss: Infinity };
    p.x = ${px}; p.y = ${py}; p.hp = ${php}; p.dead = false;
    e.x = ${ex}; e.y = ${ey}; e.hp = ${ehp}; e.dead = false;
    p.stunUntil = 0; p.attackAnimUntil = 0; p.attackChain = 0; p.comboLockUntil = 0;
    p.attackReadyAt = 0; p.invulnUntil = 0;
    p.healActive = false; p.healCdUntil = 0; p.shieldActive = false; p.shieldUntil = 0; p.shieldReadyAt = 0;
    p.stamina = 100;
    e.stunUntil = 0; e.attackAnimUntil = 0; e.attackChain = 0; e.comboLockUntil = 0;
    e.attackReadyAt = 0; e.invulnUntil = 0;
    e.healActive = false; e.healCdUntil = ${healCdExpr}; e.shieldActive = false; e.shieldUntil = 0; e.shieldReadyAt = 0;
    e.stamina = 100; e.facing = Math.atan2(p.y - e.y, p.x - e.x);
    e.ai = {
      thinkAt: 0, moveX: 0, moveY: 0, run: false, strafeDir: 1, nextStrafeFlip: 0,
      dashCdUntil: 0, lastHealTry: 0, lastSeenX: 0, lastSeenY: 0, lastSeenAt: -999,
      patrolX: 0, patrolY: 0, patrolAt: 0, patrolStarted: false,
      navX: e.x, navY: e.y, navKey: '', navAt: 0, navPath: [],
      style: 'press', nextStyleAt: 0, preferredRange: 2.0,
      feintBack: false, feintFlipAt: 0, nextDashIn: 0, nextDashOut: 0
    };
    g.cameraSnap = true;
    return { php: p.hp, ehp: e.hp, px: p.x, ex: e.x };
  })()`;
}

async function screenshot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
}

async function snap() {
  return evaluate(`(() => {
    const g = window.__ringGame, p = g.player, e = g.enemy;
    return {
      d: Math.hypot(p.x - e.x, p.y - e.y),
      px: p.x, py: p.y, ex: e.x, ey: e.y,
      php: p.hp, ehp: e.hp,
      heal: !!e.healActive, shield: !!e.shieldActive,
      shieldReady: e.shieldReadyAt,
      playerShield: !!p.shieldActive,
      playerAttackUntil: p.attackAnimUntil,
      playerChain: p.attackChain,
      playerStun: p.stunUntil,
      nowValue: window.__ringTest.now(),
      monsterMode: e.ai && e.ai.monsterMode,
      tacticalMode: e.ai && e.ai.mode,
      style: e.ai && e.ai.style,
      tactic: e.ai && e.ai.tactic,
      comboLimit: e.ai && e.ai.comboLimit,
      nextStyleAt: e.ai && e.ai.nextStyleAt,
      preferredRange: e.ai && e.ai.preferredRange,
      state: g.state, now: window.__ringTest.now()
    };
  })()`);
}

function check(name, ok, detail) {
  results.push({ check: name, ok: !!ok, detail });
}

(async () => {
  try {
    const page = await waitForTarget();
    await connect(page.webSocketDebuggerUrl);
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
    });
    await send('Page.navigate', { url: BASE_URL });

    let ready = false;
    for (let i = 0; i < 100; i++) {
      await sleep(150);
      const s = await evaluate(`window.__ringGame ? window.__ringGame.state : 'none'`);
      if (s === 'playing') { ready = true; break; }
    }
    if (!ready) throw new Error('game did not reach playing');

    // 1. 初始 AI：没有战术模式状态
    await evaluate(resetExpr({ ex: 10, ey: 0, px: 2, py: 0 }));
    const initial = await snap();
    check('AI 已退回无战术模式的初始状态', initial.tacticalMode === undefined, initial);

    // 2. 敌退我进：玩家后撤，AI 主动追近
    const chaseStart = await snap();
    for (let i = 0; i < 12; i++) {
      await sleep(100);
      await evaluate(`(() => { const p = __ringGame.player; p.x = ${2 - 0.4 * (i + 1)}; })()`);
    }
    const chaseEnd = await snap();
    check('敌退我进：玩家后撤，AI 主动追近', chaseEnd.d < chaseStart.d - 1.2, {
      from: chaseStart.d.toFixed(2), to: chaseEnd.d.toFixed(2)
    });
    await screenshot('30-ai-chase.png');

    // 3. 玩家逼近到攻击范围，AI 迎战并造成伤害
    await evaluate(resetExpr({ ex: 0, ey: 0, px: 5, py: 0 }));
    for (let i = 0; i < 10; i++) {
      await sleep(100);
      await evaluate(`(() => { const p = __ringGame.player; p.x = ${5 - 0.2 * (i + 1)}; })()`);
    }
    await sleep(700);
    const approach = await snap();
    check('玩家逼近时 AI 迎战并造成伤害', approach.d < 3.0 && approach.php < 180, {
      d: approach.d.toFixed(2), playerHp: approach.php
    });
    check('AI 正使用 press/orbit/feint 动态攻击风格', ['press', 'orbit', 'feint'].includes(approach.style)
      && approach.nextStyleAt > 0 && approach.preferredRange > 1, {
      style: approach.style, preferredRange: approach.preferredRange
    });
    await screenshot('31-ai-approach.png');

    // 3b. 局势判断：敌方残血时切换到 finish，使用压迫式连击
    await evaluate(resetExpr({ ex: 0, ey: 0, px: 2.5, py: 0, ehp: 180, php: 45 }));
    await sleep(450);
    const finishRead = await snap();
    check('敌方残血时 AI 切换到 finish 并主动连击', (finishRead.tactic === 'finish'
      || finishRead.tactic === 'punish')
      && finishRead.style === 'press' && finishRead.php < 45, {
      tactic: finishRead.tactic, style: finishRead.style, playerHp: finishRead.php
    });

    // 3c. 玩家挥砍时：有盾则举盾反击，不盲目逃跑
    await evaluate(resetExpr({ ex: 0, ey: 0, px: 2.0, py: 0, ehp: 180, php: 180 }));
    await evaluate(`(() => {
      const g = window.__ringGame, p = g.player, e = g.enemy;
      const now = window.__ringTest.now();
      p.attackAnimUntil = now + 0.35; p.attackChain = 1; p.chainExpireAt = now + 0.35;
      p.facing = Math.atan2(e.y - p.y, e.x - p.x);
      e.shieldReadyAt = 0; e.shieldActive = false; e.shieldUntil = 0;
    })()`);
    await sleep(180);
    const counterRead = await snap();
    check('玩家挥砍时 AI 会举盾/反击', (counterRead.shield || counterRead.tactic === 'counter')
      && counterRead.ehp === 180, {
      shield: counterRead.shield, tactic: counterRead.tactic, ehp: counterRead.ehp,
      playerAttackUntil: counterRead.playerAttackUntil, now: counterRead.nowValue,
      playerChain: counterRead.playerChain, shieldReady: counterRead.shieldReady
    });

    // 3d. BOSS 砸地预警：没有护盾时优先离开预警圈
    await evaluate(resetExpr({ ex: 0, ey: 0, px: 6, py: 0, ehp: 180, php: 180 }));
    const warnStart = await evaluate(`(() => {
      const g = window.__ringGame, e = g.enemy;
      const now = window.__ringTest.now();
      g.warnings.push({ x: e.x, y: e.y, r: 4, end: now + 0.65, type: 'test-slam' });
      e.shieldReadyAt = now + 10; e.stamina = 100;
      return { x: e.x, y: e.y };
    })()`);
    await sleep(520);
    const warnEnd = await evaluate(`(() => {
      const e = window.__ringGame.enemy;
      return { moved: Math.hypot(e.x - ${warnStart.x}, e.y - ${warnStart.y}), shield: e.shieldActive };
    })()`);
    check('BOSS 砸地预警时 AI 主动脱离', warnEnd.moved > 0.8 || warnEnd.shield, warnEnd);

    // 3e. 玩家有盾时：AI 进入 bait，不把连击浪费在盾上
    await evaluate(resetExpr({ ex: 0, ey: 0, px: 2.5, py: 0, ehp: 180, php: 180 }));
    await evaluate(`(() => {
      const g = window.__ringGame, p = g.player;
      p.shieldActive = true; p.shieldUntil = window.__ringTest.now() + 4;
    })()`);
    await sleep(220);
    const baitRead = await snap();
    check('玩家有盾时 AI 切换 bait 试探', baitRead.tactic === 'bait' && baitRead.style === 'feint', {
      tactic: baitRead.tactic, style: baitRead.style,
      playerShield: baitRead.playerShield
    });

    // 4. 低血量且回血冷却中：AI 按初始逻辑逃跑
    await evaluate(resetExpr({ ex: 10, ey: 0, px: -2, py: 0, ehp: 50, ehcd: 10 }));
    const lowStart = await snap();
    await sleep(1200);
    const lowEnd = await snap();
    check('低血量且回血冷却中：AI 按初始逻辑逃跑', lowEnd.d > lowStart.d + 1.0, {
      from: lowStart.d.toFixed(2), to: lowEnd.d.toFixed(2), ehp: lowEnd.ehp
    });
    await screenshot('32-ai-lowhp.png');

    // 5. 怪物躲闪：普通怪贴脸起手时，AI 应主动脱离攻击范围
    await evaluate(resetExpr({ ex: 0, ey: 0, px: 5, py: 0 }));
    const dodgeStart = await evaluate(`(() => {
      const g = window.__ringGame, e = g.enemy;
      const m = window.__ringTest.spawnMonster('normal');
      const now = window.__ringTest.now();
      m.x = e.x + 1.5; m.y = e.y; m.facing = Math.PI;
      m.action = 'windup'; m.windupStart = now; m.actionEnd = now + 1.4;
      m.target = e; m.invulnUntil = 0; m.attackReadyAt = now + 1.5;
      return { x: e.x, y: e.y, d: Math.hypot(e.x - m.x, e.y - m.y) };
    })()`);
    await sleep(850);
    const dodgeEnd = await evaluate(`(() => {
      const g = window.__ringGame, e = g.enemy, m = g.monsters[0];
      return {
        moved: Math.hypot(e.x - ${dodgeStart.x}, e.y - ${dodgeStart.y}),
        d: m ? Math.hypot(e.x - m.x, e.y - m.y) : 99,
        hp: e.hp, action: m && m.action
      };
    })()`);
    check('AI 会主动躲避近身怪物的攻击', dodgeEnd.d > 1.8
      && (dodgeEnd.moved > 0.15 || dodgeEnd.d > 2.2), {
      moved: dodgeEnd.moved.toFixed(2), d: dodgeEnd.d.toFixed(2), hp: dodgeEnd.hp, action: dodgeEnd.action
    });
    await screenshot('33-ai-monster-dodge.png');

    // 5b. 三只怪物围攻时，AI 不硬清，优先快速拉开。
    await evaluate(resetExpr({ ex: 0, ey: 0, px: 20, py: 0 }));
    const evadeStart = await evaluate(`(() => {
      const g = window.__ringGame, e = g.enemy, now = window.__ringTest.now();
      const list = [window.__ringTest.spawnMonster('normal'), window.__ringTest.spawnMonster('normal'), window.__ringTest.spawnMonster('normal')];
      const points = [[1.5, 0], [-1.2, 1.1], [-0.8, -1.3]];
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        m.x = e.x + points[i][0]; m.y = e.y + points[i][1];
        m.action = 'idle'; m.attackReadyAt = now + 10; m.target = e; m.invulnUntil = 0;
      }
      return { x: e.x, y: e.y, count: g.monsters.length };
    })()`);
    await sleep(900);
    const evadeEnd = await evaluate(`(() => {
      const g = window.__ringGame, e = g.enemy;
      const nearest = Math.min(...g.monsters.map((m) => Math.hypot(e.x - m.x, e.y - m.y)));
      return {
        moved: Math.hypot(e.x - ${evadeStart.x}, e.y - ${evadeStart.y}),
        nearest, mode: e.ai && e.ai.monsterMode, hp: Math.round(e.hp)
      };
    })()`);
    check('三只怪物围攻时 AI 优先快速拉开', evadeEnd.mode === 'evade'
      && evadeEnd.moved > 0.8 && evadeEnd.hp === 180, {
      count: evadeStart.count, moved: evadeEnd.moved.toFixed(2),
      nearest: evadeEnd.nearest.toFixed(2), mode: evadeEnd.mode, hp: evadeEnd.hp
    });
    await screenshot('35-ai-monster-evade.png');

    // 6. 玩家远离、怪物不多时，AI 主动拉扯并清怪。
    await evaluate(resetExpr({ ex: 0, ey: 0, px: 20, py: 0 }));
    const clearStart = await evaluate(`(() => {
      const g = window.__ringGame, e = g.enemy;
      const now = window.__ringTest.now();
      const a = window.__ringTest.spawnMonster('normal');
      const b = window.__ringTest.spawnMonster('normal');
      a.x = e.x + 1.6; a.y = e.y; b.x = e.x + 2.8; b.y = e.y + 0.4;
      for (const m of [a, b]) {
        m.action = 'idle'; m.attackReadyAt = now + 10; m.target = e; m.invulnUntil = 0;
      }
      return { count: g.monsters.length };
    })()`);
    await sleep(1700);
    const clearEnd = await evaluate(`(() => {
      const g = window.__ringGame, e = g.enemy;
      return {
        count: g.monsters.length,
        dead: g.monsters.filter((m) => m.dead).length,
        hp: g.monsters.filter((m) => !m.dead).map((m) => Math.round(m.hp)),
        aiHp: Math.round(e.hp),
        mode: e.ai && e.ai.monsterMode
      };
    })()`);
    check('玩家远离时 AI 主动拉扯清掉附近怪物', clearEnd.dead >= 1
      && (clearEnd.mode === 'clear' || clearEnd.mode === 'none'), {
      startCount: clearStart.count, ...clearEnd
    });
    await screenshot('34-ai-clear-monsters.png');

    // 7. 最终目标：敌方残血时，AI 放弃清怪，转为击杀。
    await evaluate(resetExpr({ ex: 0, ey: 0, px: 20, py: 0, php: 40 }));
    const killPriority = await evaluate(`(() => {
      const g = window.__ringGame, e = g.enemy, now = window.__ringTest.now();
      const a = window.__ringTest.spawnMonster('normal');
      const b = window.__ringTest.spawnMonster('normal');
      a.x = e.x + 1.6; a.y = e.y; b.x = e.x + 2.8; b.y = e.y + 0.4;
      for (const m of [a, b]) {
        m.action = 'idle'; m.attackReadyAt = now + 10; m.target = e; m.invulnUntil = 0;
      }
      return { playerHp: g.player.hp };
    })()`);
    await sleep(260);
    const killPriorityEnd = await evaluate(`(() => {
      const g = window.__ringGame, e = g.enemy;
      return {
        tactic: e.ai && e.ai.tactic,
        mode: e.ai && e.ai.monsterMode,
        objective: e.ai && e.ai.objective,
        playerHp: g.player.hp
      };
    })()`);
    check('敌方残血时 AI 放弃清怪，转为击杀目标', ['finish', 'punish'].includes(killPriorityEnd.tactic)
      && killPriorityEnd.mode === 'none', { ...killPriority, ...killPriorityEnd });
    await screenshot('36-ai-kill-priority.png');

    check('无运行时异常', exceptions.length === 0, exceptions);
    check('无 console error', consoleErrors.length === 0, consoleErrors);

    const failed = results.filter((r) => r.check && !r.ok);
    console.log(JSON.stringify({ checks: results.filter((r) => r.check), failed, exceptions, consoleErrors }, null, 2));
    await send('Browser.close');
    child.kill();
    process.exit(failed.length ? 1 : 0);
  } catch (err) {
    console.error('ERROR', err && err.stack || err);
    try { await send('Browser.close'); } catch (e) { /* ignore */ }
    child.kill();
    process.exit(1);
  }
})();
