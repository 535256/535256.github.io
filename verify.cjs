const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = 'C:\\Users\\HP\\Desktop\\环峰竞技场\\shots';
const PROFILE = path.join(OUT, 'edge-verify-profile');
const PORT = 9335;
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
const exceptions = [];
const consoleErrors = [];
const logErrors = [];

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
        exceptions.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        consoleErrors.push((msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        logErrors.push(msg.params.entry.text);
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
  console.log(`screenshot: ${file}`);
}

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}: ${JSON.stringify(detail)}`);
}

async function waitForState(state, timeoutMs = 12000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const s = await evaluate(`window.__ringGame?.state`);
    if (s === state) return true;
    await sleep(120);
  }
  return false;
}

async function setMouse(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
}

async function key(type, code, keyValue, vk) {
  await send('Input.dispatchKeyEvent', {
    type,
    code,
    key: keyValue,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk
  });
}

async function mouse(type, x, y, button, buttons) {
  await send('Input.dispatchMouseEvent', {
    type,
    x, y, button, buttons,
    clickCount: 1
  });
}

const RESET_FN = `
window.__resetFight = function () {
  const g = window.__ringGame;
  const p = g.player;
  const e = g.enemy;
  g.monsters = [];
  g.arrows = [];
  g.warnings = [];
  g.effects = [];
  g.floaters = [];
  g.respawnQueue = [];
  g.timers = { normal: 1e9, archer: 1e9, boss: 1e9 };
  g.time = Math.max(g.time, 12);
  p.x = -12; p.y = 0; p.facing = 0; p.hp = 180; p.dead = false;
  p.stamina = 100; p.stunUntil = 0; p.invulnUntil = 0;
  p.shieldActive = false; p.shieldUntil = 0; p.shieldReadyAt = 0;
  p.attackChain = 0; p.chainExpireAt = 0; p.comboLockUntil = 0;
  p.attackReadyAt = 0; p.attackAnimUntil = 0;
  p.healActive = false; p.healCdUntil = 0; p.healEnd = 0;
  e.x = 12; e.y = 0; e.facing = Math.PI; e.hp = 180; e.dead = false;
  e.stamina = 100; e.stunUntil = 0; e.invulnUntil = 0;
  e.shieldActive = false; e.shieldUntil = 0; e.shieldReadyAt = 0;
  e.attackChain = 0; e.chainExpireAt = 0; e.comboLockUntil = 0;
  e.attackReadyAt = 1e9; e.attackAnimUntil = 0;
  e.healActive = false; e.healCdUntil = 0;
  if (e.ai) {
    e.ai.thinkAt = 1e12; e.ai.moveX = 0; e.ai.moveY = 0; e.ai.run = false;
    e.ai.dashCdUntil = 1e12; e.ai.strafeDir = 1;
    e.ai.nextStrafeFlip = 1e12;
  }
};
`;

(async () => {
  const target = await waitForTarget();
  await connect(target.webSocketDebuggerUrl);
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
  });

  await send('Page.navigate', { url: `${BASE_URL}?autostart&debug&map=arena` });
  const playing = await waitForState('playing', 12000);
  check('匹配 + 倒计时后进入对局', playing, await evaluate(`(() => {
    const g = window.__ringGame;
    return { state: g.state, time: g.time, countdownHidden: document.getElementById('countdownLayer').hidden };
  })()`));

  await setMouse(1200, 450);
  await sleep(150);
  await evaluate(RESET_FN);
  check('自定义准星在游戏中显示', await evaluate(`(() => {
    const c = document.getElementById('cursorAim');
    return { hidden: c.hidden, left: c.style.left, top: c.style.top };
  })()`).then(r => !r.hidden && r.left === '1200px'));

  // 输入：W 移动
  await evaluate(`(() => { window.__resetFight(); const p = __ringGame.player; p.x = -12; p.y = 0; })()`);
  await key('keyDown', 'KeyW', 'w', 87);
  await sleep(480);
  await key('keyUp', 'KeyW', 'w', 87);
  const move = await evaluate(`(() => ({ y: +__ringGame.player.y.toFixed(2), stamina: +__ringGame.player.stamina.toFixed(1) }))()`);
  check('W 向上移动约 5U/s', move.y < -1.5 && move.y > -3.2, move);

  // 输入：Shift + W 奔跑 8U/s 并消耗体力
  await evaluate(`(() => { window.__resetFight(); const p = __ringGame.player; p.x = -12; p.y = 0; p.stamina = 100; })()`);
  await key('keyDown', 'ShiftLeft', 'Shift', 16);
  await key('keyDown', 'KeyW', 'w', 87);
  await sleep(480);
  await key('keyUp', 'KeyW', 'w', 87);
  await key('keyUp', 'ShiftLeft', 'Shift', 16);
  const runMove = await evaluate(`(() => ({ y: +__ringGame.player.y.toFixed(2), stamina: +__ringGame.player.stamina.toFixed(1) }))()`);
  check('Shift 奔跑速度约 8U/s 并消耗体力', runMove.y < -3.0 && runMove.stamina < 98, runMove);

  // 输入：空格瞬移
  await evaluate(`(() => { window.__resetFight(); const p = __ringGame.player; p.x = -12; p.facing = 0; })()`);
  await setMouse(1200, 450);
  await sleep(80);
  await key('keyDown', 'Space', ' ', 32);
  await sleep(120);
  await key('keyUp', 'Space', ' ', 32);
  const dashInput = await evaluate(`(() => ({
    x: +__ringGame.player.x.toFixed(2),
    stamina: +__ringGame.player.stamina.toFixed(1),
    invuln: __ringGame.player.invulnUntil > __ringGame.now
  }))()`);
  check('空格瞬移 6U、消耗 25 体力、短暂无敌', dashInput.x > -7 && dashInput.x < -5 && dashInput.stamina < 80 && dashInput.invuln, dashInput);

  // 输入：右键点击生成护盾
  await evaluate(`(() => {
    window.__resetFight();
    const p = __ringGame.player;
    p.x = -12; p.stamina = 64; p.facing = 0;
  })()`);
  await setMouse(1200, 450);
  await sleep(80);
  await mouse('mousePressed', 1200, 450, 'right', 2);
  await mouse('mouseReleased', 1200, 450, 'right', 0);
  await sleep(150);
  const shieldOn = await evaluate(`(() => {
    const g = __ringGame;
    const p = g.player;
    return {
      active: p.shieldActive,
      left: +(p.shieldUntil - g.now).toFixed(2),
      stamina: +p.stamina.toFixed(1),
      hud: document.getElementById('shieldState').textContent
    };
  })()`);
  check('右键生成 3 秒护盾且不消耗体力', shieldOn.active && shieldOn.left > 2.6 && shieldOn.left <= 3.01 && shieldOn.stamina >= 64, shieldOn);

  // 已有一层时再次点击不叠加、不刷新
  const shieldUntilBefore = await evaluate(`__ringGame.player.shieldUntil`);
  await mouse('mousePressed', 1200, 450, 'right', 2);
  await mouse('mouseReleased', 1200, 450, 'right', 0);
  await sleep(150);
  const shieldStack = await evaluate(`(() => {
    const p = __ringGame.player;
    return { active: p.shieldActive, until: p.shieldUntil };
  })()`);
  check('护盾不可叠加，再次点击不会刷新持续时间', shieldStack.active && Math.abs(shieldStack.until - shieldUntilBefore) < 0.02, shieldStack);

  // 3 秒未受伤自动消失，随后 2.5 秒冷却
  await sleep(3100);
  const shieldExpired = await evaluate(`(() => {
    const g = __ringGame;
    const p = g.player;
    return {
      active: p.shieldActive,
      readyIn: +(p.shieldReadyAt - g.now).toFixed(2)
    };
  })()`);
  check('护盾 3 秒未受伤自动消失，并进入 2.5 秒冷却', !shieldExpired.active && shieldExpired.readyIn > 1.4 && shieldExpired.readyIn <= 2.5, shieldExpired);

  await mouse('mousePressed', 1200, 450, 'right', 2);
  await mouse('mouseReleased', 1200, 450, 'right', 0);
  await sleep(120);
  const shieldCd = await evaluate(`(() => {
    const g = __ringGame;
    const p = g.player;
    return { active: p.shieldActive, readyIn: +(p.shieldReadyAt - g.now).toFixed(2) };
  })()`);
  check('2.5 秒冷却期间无法再次生成护盾', !shieldCd.active && shieldCd.readyIn > 1.7, shieldCd);

  await sleep(2450);
  await mouse('mousePressed', 1200, 450, 'right', 2);
  await mouse('mouseReleased', 1200, 450, 'right', 0);
  await sleep(120);
  const shieldReady = await evaluate(`(() => {
    const g = __ringGame;
    const p = g.player;
    return { active: p.shieldActive, left: +(p.shieldUntil - g.now).toFixed(2) };
  })()`);
  check('冷却结束后可再次生成护盾', shieldReady.active && shieldReady.left > 2.7, shieldReady);

  // 任意方向的一次攻击被护盾完全抵挡
  const shieldAbsorb = await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; const p = g.player; const e = g.enemy;
    p.x = -12; p.y = 0; p.facing = 0; p.hp = 180;
    p.shieldActive = true; p.shieldUntil = g.now + 3; p.shieldReadyAt = 0;
    e.x = -10; e.y = 0;
    const r = window.__ringTest.applyDamage(p, 12, e, { stun: 0.5, sourcePos: { x: e.x, y: e.y } }, g.now);
    const after = {
      r, hp: p.hp,
      stunLeft: +(p.stunUntil - g.now).toFixed(2),
      active: p.shieldActive,
      readyIn: +(p.shieldReadyAt - g.now).toFixed(2)
    };
    const again = window.__ringTest.applyDamage(p, 12, e, { stun: 0.5, sourcePos: { x: e.x, y: e.y } }, g.now);
    return { after, again, hp2: p.hp, stun2: +(p.stunUntil - g.now).toFixed(2) };
  })()`);
  check('护盾抵挡任意方向的一次攻击：不掉血、不僵直并立即进入冷却', shieldAbsorb.after.r === 'shielded' && shieldAbsorb.after.hp === 180 && shieldAbsorb.after.stunLeft <= 0 && !shieldAbsorb.after.active && shieldAbsorb.after.readyIn > 2.3, shieldAbsorb);
  check('护盾消耗后下一次攻击正常命中', shieldAbsorb.again === 'hit' && shieldAbsorb.hp2 === 168 && shieldAbsorb.stun2 > 0.3, shieldAbsorb);

  // BOSS 范围技能也能被护盾完整抵挡
  const shieldBoss = await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; const p = g.player; const e = g.enemy;
    p.x = -12; p.y = 0; p.hp = 180;
    p.shieldActive = true; p.shieldUntil = g.now + 3; p.shieldReadyAt = 0;
    e.x = -10; e.y = 0;
    const r = window.__ringTest.applyDamage(p, 30, e, { stun: 0.8, blockable: false, sourcePos: { x: e.x, y: e.y } }, g.now);
    return { r, hp: p.hp, active: p.shieldActive, stunLeft: +(p.stunUntil - g.now).toFixed(2) };
  })()`);
  check('护盾可抵挡 BOSS 范围技能，不扣血不僵直', shieldBoss.r === 'shielded' && shieldBoss.hp === 180 && !shieldBoss.active && shieldBoss.stunLeft <= 0, shieldBoss);

  // 僵直中不能生成护盾；AI 也能生成并抵挡
  const shieldStateTest = await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; const p = g.player; const e = g.enemy;
    p.shieldActive = false; p.shieldReadyAt = 0; p.stunUntil = g.now + 0.4;
    const playerOk = window.__ringTest.tryActivateShield(p, g.now);
    p.stunUntil = 0;
    e.stunUntil = 0; e.shieldActive = false; e.shieldReadyAt = 0;
    const aiOk = window.__ringTest.tryActivateShield(e, g.now, { silent: true });
    const r = window.__ringTest.applyDamage(e, 12, p, { stun: 0.5 }, g.now);
    return {
      playerOk, playerActive: p.shieldActive,
      aiOk, aiActive: e.shieldActive, r, aiHp: e.hp,
      aiStun: +(e.stunUntil - g.now).toFixed(2)
    };
  })()`);
  check('僵直中无法生成护盾；AI 也能生成护盾抵挡攻击', !shieldStateTest.playerOk && !shieldStateTest.playerActive && shieldStateTest.aiOk && !shieldStateTest.aiActive && shieldStateTest.r === 'shielded' && shieldStateTest.aiHp === 180 && shieldStateTest.aiStun <= 0, shieldStateTest);

  // 输入：左键命中
  await evaluate(`(() => { window.__resetFight(); const p = __ringGame.player; const e = __ringGame.enemy; p.x = -12; p.facing = 0; e.x = -10; e.hp = 180; })()`);
  await setMouse(1200, 450);
  await sleep(120);
  await mouse('mousePressed', 1200, 450, 'left', 1);
  await sleep(140);
  await mouse('mouseReleased', 1200, 450, 'left', 0);
  const clickHit = await evaluate(`(() => ({ hp: __ringGame.enemy.hp, chain: __ringGame.player.attackChain, stunLeft: +(__ringGame.enemy.stunUntil - __ringGame.now).toFixed(2) }))()`);
  check('左键挥砍命中 12 伤害并造成 0.5s 僵直', clickHit.hp === 168 && clickHit.chain === 1 && clickHit.stunLeft > 0.2, clickHit);

  // 快速单击也不能丢输入
  await evaluate(`(() => { window.__resetFight(); const p = __ringGame.player; const e = __ringGame.enemy; p.x = -12; p.facing = 0; e.x = -10; e.hp = 180; })()`);
  await setMouse(1200, 450);
  await sleep(80);
  await mouse('mousePressed', 1200, 450, 'left', 1);
  await mouse('mouseReleased', 1200, 450, 'left', 0);
  await sleep(140);
  const quickClick = await evaluate(`(() => ({ hp: __ringGame.enemy.hp, chain: __ringGame.player.attackChain }))()`);
  check('同一帧内完成的快速单击仍能触发攻击', quickClick.hp === 168, quickClick);

  // 攻击连段：三刀、第三刀 360°、完成后的 1 秒冷却
  await evaluate(`(() => { window.__resetFight(); const p = __ringGame.player; const e = __ringGame.enemy; p.x = -12; p.facing = 0; e.x = -10; e.hp = 180; e.attackReadyAt = 1e12; })()`);
  const first = await evaluate(`(() => { const g = __ringGame; g.player.facing = 0; return window.__ringTest.tryStartAttack(g.player, g.now); })()`);
  await sleep(320);
  const second = await evaluate(`(() => { const g = __ringGame; g.player.facing = 0; return window.__ringTest.tryStartAttack(g.player, g.now); })()`);
  await sleep(320);
  const third = await evaluate(`(() => { const g = __ringGame; g.player.facing = 0; return window.__ringTest.tryStartAttack(g.player, g.now); })()`);
  await sleep(40);
  const combo = await evaluate(`(() => {
    const g = __ringGame; const p = g.player;
    return {
      hp: g.enemy.hp,
      comboLock: +(p.comboLockUntil - g.now).toFixed(2),
      chain: p.attackChain,
      canAttackNow: window.__ringTest.tryStartAttack(p, g.now)
    };
  })()`);
  check('WASD 外三连击：3 刀均 12 伤害', first && second && third && combo.hp === 144, { first, second, third, hp: combo.hp });
  check('三连击结束立即进入 1 秒强制冷却', combo.canAttackNow === false && combo.comboLock > 0.7, combo);
  await sleep(1050);
  const afterLock = await evaluate(`(() => { const g = __ringGame; g.player.facing = 0; return window.__ringTest.tryStartAttack(g.player, g.now); })()`);
  check('1 秒冷却后可再次攻击', afterLock, afterLock);

  // 攻击扇形：背后不中；第三段 360° 命中
  await evaluate(`(() => { window.__resetFight(); const p = __ringGame.player; const e = __ringGame.enemy; p.x = -12; p.facing = 0; e.x = -14.2; e.hp = 180; e.attackReadyAt = 1e12; })()`);
  await evaluate(`(() => { const g = __ringGame; g.player.facing = 0; window.__ringTest.tryStartAttack(g.player, g.now); })()`);
  await sleep(320);
  await evaluate(`(() => { const g = __ringGame; g.player.facing = 0; window.__ringTest.tryStartAttack(g.player, g.now); })()`);
  await sleep(320);
  await evaluate(`(() => { const g = __ringGame; g.player.facing = 0; window.__ringTest.tryStartAttack(g.player, g.now); })()`);
  await sleep(40);
  const arc = await evaluate(`(() => ({ hp: __ringGame.enemy.hp }))()`);
  check('前两刀不命中背后目标，第三刀 360° 命中', arc.hp === 168, arc);

  // 范围 2.6U 不命中
  await evaluate(`(() => { window.__resetFight(); const p = __ringGame.player; const e = __ringGame.enemy; p.x = -12; p.facing = 0; e.x = -9.4; e.hp = 180; e.attackReadyAt = 1e12; })()`);
  await evaluate(`(() => { const g = __ringGame; g.player.facing = 0; window.__ringTest.tryStartAttack(g.player, g.now); })()`);
  await sleep(40);
  const range = await evaluate(`(() => ({ hp: __ringGame.enemy.hp }))()`);
  check('攻击半径 2.5U：2.6U 目标不受伤', range.hp === 180, range);

  // 瞬移无敌与僵直限制
  const dash = await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; const p = g.player; p.x = -12; p.stamina = 100; p.facing = 0;
    const started = window.__ringTest.performDash(p, 1, 0, g.now);
    const x = p.x; const stamina = p.stamina;
    const r = window.__ringTest.applyDamage(p, 12, null, { blockable: false }, g.now);
    p.stunUntil = g.now + 1;
    const blockedByStun = window.__ringTest.performDash(p, 0, 1, g.now);
    p.stunUntil = 0; p.stamina = 10;
    const blockedByStamina = window.__ringTest.performDash(p, 0, 1, g.now);
    return { started, x: +x.toFixed(2), stamina: +stamina.toFixed(1), r, hp: p.hp, blockedByStun, blockedByStamina };
  })()`);
  check('瞬移消耗 25 体力、位移 6U、期间无敌', dash.started && dash.x > -7 && dash.stamina < 80 && dash.r === 'immune' && dash.hp === 180, dash);
  check('僵直或体力不足时无法瞬移', dash.blockedByStun === false && dash.blockedByStamina === false, dash);

  // 回血总恢复 25、持续 5 秒、结束后 20 秒冷却
  await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; const p = g.player;
    p.x = -20; p.y = 0; p.hp = 100; p.healActive = false; p.healCdUntil = 0;
    g.enemy.x = 25; g.enemy.y = 0; g.enemy.attackReadyAt = 1e12;
    return window.__ringTest.tryHeal(p, g.now);
  })()`);
  await sleep(5250);
  const heal = await evaluate(`(() => {
    const g = __ringGame; const p = g.player;
    return {
      hp: +p.hp.toFixed(1),
      active: p.healActive,
      cdLeft: +(p.healCdUntil - g.now).toFixed(1),
      dead: p.dead
    };
  })()`);
  check('回血 5 秒共恢复 25 点，结束后进入 20 秒冷却', heal.hp >= 124 && heal.hp <= 126 && !heal.active && heal.cdLeft > 18, heal);

  const healInterrupt = await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; const p = g.player; const e = g.enemy;
    p.x = -12; p.y = 0; p.hp = 100; p.healActive = false; p.healCdUntil = 0;
    e.x = -10; e.y = 0;
    window.__ringTest.tryHeal(p, g.now);
    const active = p.healActive;
    window.__ringTest.applyDamage(p, 12, e, { stun: 0.5, blockable: true, sourcePos: { x: e.x, y: e.y } }, g.now);
    return { active, hp: p.hp, stillActive: p.healActive, cdLeft: +(p.healCdUntil - g.now).toFixed(1) };
  })()`);
  check('受到伤害立即打断回血并进入完整 20 秒冷却', healInterrupt.active && !healInterrupt.stillActive && healInterrupt.hp === 88 && healInterrupt.cdLeft > 19, healInterrupt);

  // 回血期间可正常攻击、奔跑，不被打断
  await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; const p = g.player;
    p.x = -20; p.y = 0; p.hp = 100; p.healActive = false; p.healCdUntil = 0;
    g.enemy.x = 22; g.enemy.y = 0; g.enemy.attackReadyAt = 1e12;
    window.__ringTest.tryHeal(p, g.now);
    window.__ringTest.tryStartAttack(p, g.now);
  })()`);
  await key('keyDown', 'ShiftLeft', 'Shift', 16);
  await key('keyDown', 'KeyW', 'w', 87);
  await sleep(280);
  await key('keyUp', 'KeyW', 'w', 87);
  await key('keyUp', 'ShiftLeft', 'Shift', 16);
  const healMoveAttack = await evaluate(`(() => {
    const p = __ringGame.player;
    return { active: p.healActive, hp: +p.hp.toFixed(1), stamina: +p.stamina.toFixed(1) };
  })()`);
  check('回血期间攻击与奔跑不会打断回血', healMoveAttack.active && healMoveAttack.hp > 100 && healMoveAttack.stamina < 100, healMoveAttack);

  // 怪物上限与刷新无敌
  const caps = await evaluate(`(() => {
    window.__resetFight();
    const t = window.__ringTest; const g = __ringGame;
    for (let i = 0; i < 10; i++) t.spawnMonster('normal', g.now);
    const normal = g.monsters.filter(m => m.kind === 'normal').length;
    for (let i = 0; i < 5; i++) t.spawnMonster('archer', g.now);
    const archer = g.monsters.filter(m => m.kind === 'archer').length;
    for (let i = 0; i < 4; i++) t.spawnMonster('boss', g.now);
    const boss = g.monsters.filter(m => m.kind === 'boss').length;
    const m = g.monsters.find(x => x.kind === 'normal');
    const r = window.__ringTest.applyDamage(m, 12, null, { blockable: false }, g.now);
    return { normal, archer, boss, spawnHit: r, spawnHp: m.hp };
  })()`);
  check('怪物同时存在上限：普通 8 / 弓箭 3 / BOSS 2', caps.normal === 8 && caps.archer === 3 && caps.boss === 2, caps);
  check('刷新 0.5 秒无敌帧', caps.spawnHit === 'immune' && caps.spawnHp === 30, caps);

  // 普通怪追击最近玩家
  await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; g.player.x = -15; g.player.y = 0; g.enemy.x = 15; g.enemy.y = 0;
    g.monsters = [];
    window.__ringTest.spawnMonster('normal', g.now);
    const m = g.monsters[0]; m.x = 0; m.y = 0;
  })()`);
  await sleep(1000);
  const normalChase = await evaluate(`(() => {
    const g = __ringGame; const m = g.monsters.find(x => x.kind === 'normal');
    return m ? { x: +m.x.toFixed(2), y: +m.y.toFixed(2), hp: m.hp } : null;
  })()`);
  check('近战普通怪主动靠近最近玩家（向 -x 移动）', normalChase && normalChase.x < -1.0, normalChase);

  // 普通怪 1.5U 攻击范围 + 0.1s 判定窗口 + 1.5s 攻击周期
  const normalRangeFar = await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; g.monsters = []; g.arrows = [];
    const p = g.player; p.x = 1.7; p.y = 0; p.hp = 180; p.invulnUntil = 0; p.shieldActive = false; p.shieldReadyAt = 0;
    g.enemy.x = 20; g.enemy.y = 0;
    const m = window.__ringTest.spawnMonster('normal', g.now);
    m.x = 0; m.y = 0; m.invulnUntil = 0; m.attackReadyAt = 1e9;
    m.action = 'windup'; m.windupStart = g.now - 0.4; m.actionEnd = g.now - 0.01; m.target = p;
    return { dist: +Math.hypot(m.x - p.x, m.y - p.y).toFixed(2) };
  })()`);
  await sleep(260);
  const normalFar = await evaluate(`(() => ({ hp: __ringGame.player.hp, action: __ringGame.monsters[0]?.action }))()`);
  check('普通怪攻击范围严格 1.5U：1.7U 不受伤', normalRangeFar.dist === 1.7 && normalFar.hp === 180, { normalRangeFar, normalFar });

  const normalNearStart = await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; g.monsters = []; g.arrows = [];
    const p = g.player; p.x = 1.2; p.y = 0; p.hp = 180; p.invulnUntil = 0; p.shieldActive = false; p.shieldReadyAt = 0;
    g.enemy.x = 20; g.enemy.y = 0;
    const m = window.__ringTest.spawnMonster('normal', g.now);
    m.x = 0; m.y = 0; m.invulnUntil = 0; m.attackReadyAt = g.now;
    return { hp: p.hp };
  })()`);
  await sleep(430);
  const normalNear = await evaluate(`(() => {
    const g = __ringGame; const m = g.monsters.find(x => x.kind === 'normal');
    return {
      hp: g.player.hp,
      cycle: m ? +(m.attackReadyAt - m.windupStart).toFixed(2) : null,
      action: m?.action
    };
  })()`);
  check('普通怪 1.2U 进入 0.3s 前摇 + 0.1s 判定并造成 8 伤害', normalNear.hp === 172, normalNear);
  check('普通怪攻击周期为 1.5s', normalNear.cycle === 1.5, normalNear);

  // 弓箭怪远离最近玩家并向双方各射一箭
  await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; g.player.x = -10; g.player.y = 0; g.enemy.x = 10; g.enemy.y = 0;
    g.monsters = []; g.arrows = [];
    window.__ringTest.spawnMonster('archer', g.now);
    const m = g.monsters[0]; m.x = 0; m.y = 0;
  })()`);
  await sleep(1700);
  const archer = await evaluate(`(() => {
    const g = __ringGame; const m = g.monsters.find(x => x.kind === 'archer');
    if (!m) return { x: null, y: null, moved: null, minDist: null, arrows: g.arrows.length, playerHp: g.player.hp, enemyHp: g.enemy.hp };
    return {
      x: +m.x.toFixed(2), y: +m.y.toFixed(2),
      moved: +Math.hypot(m.x, m.y).toFixed(2),
      minDist: +Math.min(Math.hypot(m.x - g.player.x, m.y - g.player.y), Math.hypot(m.x - g.enemy.x, m.y - g.enemy.y)).toFixed(2),
      arrows: g.arrows.length, playerHp: g.player.hp, enemyHp: g.enemy.hp
    };
  })()`);
  check('弓箭精英怪主动远离最近玩家', archer.moved > 1.0 && archer.minDist > 10.05, archer);
  check('弓箭精英怪每轮向双方各射一箭', archer.arrows >= 2, archer);

  // 普通怪死亡后补刷
  const respawn = await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame;
    g.monsters = []; g.respawnQueue = [];
    window.__ringTest.spawnMonster('normal', g.now);
    const m = g.monsters[0];
    m.invulnUntil = 0;
    window.__ringTest.applyDamage(m, 30, null, { blockable: false }, g.now);
    return { dead: m.dead, queue: g.respawnQueue.length };
  })()`);
  await sleep(600);
  const respawnAfter = await evaluate(`(() => ({ count: __ringGame.monsters.filter(m => m.kind === 'normal' && !m.dead).length, queue: __ringGame.respawnQueue.length }))()`);
  check('普通怪死亡后 1 只补刷 1 只', respawn.dead && respawn.queue === 1 && respawnAfter.count === 1, { respawn, respawnAfter });

  // BOSS 跳跃砸地预警
  await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame;
    g.player.x = -15; g.player.y = 0; g.enemy.x = 15; g.enemy.y = 0;
    g.monsters = []; g.warnings = [];
    window.__ringTest.spawnMonster('boss', g.now);
    const b = g.monsters[0]; b.x = 0; b.y = 0;
    b.skill1ReadyAt = g.now + 0.05; b.skill2ReadyAt = g.now + 100; b.attackReadyAt = 1e12;
  })()`);
  await sleep(450);
  const slamWarn = await evaluate(`(() => {
    const g = __ringGame; const b = g.monsters.find(x => x.kind === 'boss');
    return { airborne: b.airborne, warnings: g.warnings.length, landing: b.landing };
  })()`);
  if (slamWarn.landing) {
    await evaluate(`(() => {
      const g = __ringGame; const b = g.monsters.find(x => x.kind === 'boss');
      g.player.x = b.landing.x; g.player.y = b.landing.y;
      g.player.hp = 180; g.player.invulnUntil = 0; g.player.dead = false;
    })()`);
  }
  await screenshot('06-boss-slam.png');
  await sleep(2700);
  const slamLand = await evaluate(`(() => {
    const g = __ringGame; const p = g.player; const b = g.monsters.find(x => x.kind === 'boss');
    return {
      hp: +p.hp.toFixed(1),
      stun: +(p.stunUntil - g.now).toFixed(2),
      airborne: b ? b.airborne : null,
      warnings: g.warnings.length
    };
  })()`);
  check('BOSS 跳跃砸地：3 个半径 4U 预警圈，3 秒后落地 30 伤害 + 0.8s 僵直', slamWarn.airborne && slamWarn.warnings === 3 && slamLand.hp === 150 && slamLand.stun > 0.2 && !slamLand.airborne, { slamWarn, slamLand });

  // BOSS 旋转攻击
  await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame;
    g.player.x = -1.2; g.player.y = 0; g.player.hp = 180; g.player.invulnUntil = 0;
    g.enemy.x = 20; g.enemy.y = 0;
    g.monsters = []; g.warnings = [];
    window.__ringTest.spawnMonster('boss', g.now);
    const b = g.monsters[0]; b.x = 0; b.y = 0;
    b.skill1ReadyAt = g.now + 100; b.skill2ReadyAt = g.now + 0.05; b.attackReadyAt = 1e12;
  })()`);
  await sleep(3300);
  const spin = await evaluate(`(() => {
    const g = __ringGame; const p = g.player; const b = g.monsters.find(x => x.kind === 'boss');
    return { hp: +p.hp.toFixed(1), stun: +(p.stunUntil - g.now).toFixed(2), action: b ? b.action : null };
  })()`);
  check('BOSS 旋转攻击：3 秒 6 次 ×10 伤害，结束回归普通状态', spin.hp === 120 && spin.action === 'idle', spin);

  // BOSS 普攻严格 2U 范围 + 2.0s 周期
  const bossRangeFar = await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; g.monsters = []; g.arrows = [];
    const p = g.player; p.x = 2.1; p.y = 0; p.hp = 180; p.invulnUntil = 0; p.shieldActive = false; p.shieldReadyAt = 0;
    g.enemy.x = 20; g.enemy.y = 0;
    const b = window.__ringTest.spawnMonster('boss', g.now);
    b.x = 0; b.y = 0; b.invulnUntil = 0; b.skill1ReadyAt = 1e12; b.skill2ReadyAt = 1e12; b.attackReadyAt = 1e12;
    b.action = 'windup'; b.windupStart = g.now - 0.6; b.actionEnd = g.now - 0.01; b.target = p;
    return { dist: +Math.hypot(b.x - p.x, b.y - p.y).toFixed(2) };
  })()`);
  await sleep(180);
  const bossFar = await evaluate(`(() => ({ hp: __ringGame.player.hp, action: __ringGame.monsters[0]?.action }))()`);
  check('BOSS 普攻范围严格 2U：2.1U 不受伤', bossRangeFar.dist === 2.1 && bossFar.hp === 180, { bossRangeFar, bossFar });

  await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame; g.monsters = []; g.arrows = [];
    const p = g.player; p.x = 1.5; p.y = 0; p.hp = 180; p.invulnUntil = 0; p.shieldActive = false; p.shieldReadyAt = 0;
    g.enemy.x = 20; g.enemy.y = 0;
    const b = window.__ringTest.spawnMonster('boss', g.now);
    b.x = 0; b.y = 0; b.invulnUntil = 0; b.skill1ReadyAt = 1e12; b.skill2ReadyAt = 1e12; b.attackReadyAt = g.now;
  })()`);
  await sleep(680);
  const bossNear = await evaluate(`(() => {
    const g = __ringGame; const b = g.monsters.find(x => x.kind === 'boss');
    return {
      hp: g.player.hp,
      cycle: b ? +(b.attackReadyAt - b.windupStart).toFixed(2) : null,
      action: b?.action
    };
  })()`);
  check('BOSS 普攻 1.5U 内造成 20 伤害，攻击周期 2.0s', bossNear.hp === 160 && bossNear.cycle === 2, bossNear);

  // 超时判定
  const timeoutHp = await evaluate(`(() => {
    window.__resetFight();
    const g = __ringGame;
    g.player.hp = 90; g.enemy.hp = 60; g.player.rating = 50; g.enemy.rating = 50;
    window.__ringTest.endByTimeout(g.now);
    return { outcome: g.result && g.result.outcome, reason: g.result && g.result.reason, delta: g.result && g.result.delta };
  })()`);
  check('超时：生命值百分比高者获胜并正常获得胜场积分', timeoutHp.outcome === 'win' && timeoutHp.delta === 9 && timeoutHp.reason.includes('生命值百分比'), timeoutHp);

  const timeoutRating = await evaluate(`(() => {
    const g = __ringGame; g.state = 'playing';
    g.player.hp = 90; g.enemy.hp = 90; g.player.rating = 60; g.enemy.rating = 50;
    window.__ringTest.endByTimeout(g.now);
    return { outcome: g.result && g.result.outcome, reason: g.result && g.result.reason, delta: g.result && g.result.delta };
  })()`);
  check('超时：血量相同比较积分，积分高者获胜并正常获得胜场积分', timeoutRating.outcome === 'win' && timeoutRating.delta === 9 && timeoutRating.reason.includes('积分'), timeoutRating);

  const timeoutDraw = await evaluate(`(() => {
    const g = __ringGame; g.state = 'playing';
    g.player.hp = 90; g.enemy.hp = 90; g.player.rating = 50; g.enemy.rating = 50;
    window.__ringTest.endByTimeout(g.now);
    return { outcome: g.result && g.result.outcome, reason: g.result && g.result.reason, delta: g.result && g.result.delta };
  })()`);
  check('超时：血量与积分均相同判平局且不加不减', timeoutDraw.outcome === 'draw' && timeoutDraw.delta === 0 && timeoutDraw.reason.includes('均相同'), timeoutDraw);

  // 240 秒自动强制结算
  await evaluate(`(() => {
    const g = __ringGame;
    g.state = 'playing'; g.result = null; g.resultDelay = 0;
    g.monsters = []; g.arrows = []; g.timers = { normal: 1e9, archer: 1e9, boss: 1e9 };
    g.player.hp = 180; g.enemy.hp = 90;
    g.time = 239.9;
  })()`);
  await sleep(500);
  const timedOut = await evaluate(`(() => {
    const g = __ringGame;
    return { state: g.state, time: g.time, outcome: g.result && g.result.outcome, duration: g.result && g.result.duration };
  })()`);
  check('对局 240 秒到达后立即强制结算', timedOut.time === 240 && timedOut.outcome === 'win' && timedOut.duration === 240, timedOut);

  // 双方同时死亡判平局
  const simultaneous = await evaluate(`(() => {
    const g = __ringGame; const t = window.__ringTest;
    t.setRating(50);
    g.state = 'playing'; g.result = null;
    g.player.dead = true; g.enemy.dead = true;
    g.player.hp = 0; g.enemy.hp = 0;
    t.checkMatchEnd(g.now);
    return { outcome: g.result && g.result.outcome, reason: g.result && g.result.reason, delta: g.result && g.result.delta };
  })()`);
  check('双方同时阵亡判平局，双方均不加不减', simultaneous.outcome === 'draw' && simultaneous.delta === 0 && simultaneous.reason.includes('同时'), simultaneous);

  // 积分与段位边界
  const ratingRows = [];
  for (const [start, outcome, expected] of [[99, 'win', 108], [100, 'win', 107], [199, 'win', 206], [200, 'win', 205], [10, 'lose', 7], [0, 'lose', 0], [50, 'draw', 50]]) {
    const row = await evaluate(`(() => {
      const g = __ringGame; const t = window.__ringTest;
      t.setRating(${start});
      g.state = 'playing';
      t.endMatch('${outcome}', '测试结算', g.now);
      return { start: ${start}, after: window.__ringProfile().rating, delta: g.result.delta, tier: g.result.tierAfter.name };
    })()`);
    ratingRows.push(row);
    check(`积分结算：${start} 分 ${outcome === 'win' ? '胜利' : outcome === 'lose' ? '失败' : '平局'} → ${expected} 分`, row.after === expected, row);
  }

  // 结算界面：胜利 / 失败 / 平局
  await evaluate(`(() => {
    const g = __ringGame; const t = window.__ringTest;
    t.setRating(0);
    g.state = 'playing'; g.time = 47.35; g.player.hp = 180; g.enemy.hp = 0;
    t.endMatch('win', '击败对手 · 对手生命值归零', g.now);
  })()`);
  await sleep(1200);
  const winDom = await evaluate(`(() => ({
    hidden: document.getElementById('screenResult').hidden,
    title: document.getElementById('resultTitle').textContent,
    duration: document.getElementById('resultDuration').textContent,
    delta: document.getElementById('resultDelta').textContent,
    rating: document.getElementById('resultRating').textContent,
    rank: document.getElementById('resultRank').textContent,
    again: document.getElementById('btnAgain').textContent,
    home: document.getElementById('btnHome').textContent,
    kicker: document.getElementById('resultKicker').textContent,
    stage: window.__ringProfile().stage
  }))()`);
  await screenshot('10-result-win.png');
  check('第 1 关击杀 AI 后展示结算并解锁第 2 关', !winDom.hidden && winDom.title === '胜利' && winDom.delta === '+9' && winDom.again.includes('进入第 2 关') && winDom.kicker.includes('第 2 关解锁') && winDom.stage === 2, winDom);

  await evaluate(`(() => {
    const g = __ringGame; const t = window.__ringTest;
    t.setRating(150);
    g.state = 'playing'; g.time = 83.2; g.player.hp = 180; g.enemy.hp = 180;
    t.endMatch('lose', '生命值归零 · 对手获胜', g.now);
  })()`);
  await sleep(1200);
  const loseDom = await evaluate(`(() => ({
    hidden: document.getElementById('screenResult').hidden,
    title: document.getElementById('resultTitle').textContent,
    duration: document.getElementById('resultDuration').textContent,
    delta: document.getElementById('resultDelta').textContent,
    rating: document.getElementById('resultRating').textContent,
    rank: document.getElementById('resultRank').textContent,
    again: document.getElementById('btnAgain').textContent,
    home: document.getElementById('btnHome').textContent
  }))()`);
  await screenshot('07-result-lose.png');
  check('失败界面展示时长、积分变化、重新挑战、返回开始页面', !loseDom.hidden && loseDom.title === '失败' && loseDom.delta === '-3' && loseDom.again.includes('重新挑战第 1 关') && loseDom.home.includes('返回开始页面'), loseDom);

  await evaluate(`(() => {
    const g = __ringGame; const t = window.__ringTest;
    t.setRating(150);
    g.state = 'playing'; g.time = 156.7; g.player.hp = 90; g.enemy.hp = 90;
    t.endMatch('draw', '双方同时阵亡 · 平局', g.now);
  })()`);
  await sleep(1200);
  const drawDom = await evaluate(`(() => ({
    hidden: document.getElementById('screenResult').hidden,
    title: document.getElementById('resultTitle').textContent,
    delta: document.getElementById('resultDelta').textContent,
    again: document.getElementById('btnAgain').textContent,
    home: document.getElementById('btnHome').textContent
  }))()`);
  await screenshot('08-result-draw.png');
  check('平局界面展示，积分不增不减', !drawDom.hidden && drawDom.title === '平局' && drawDom.delta === '0', drawDom);

  // 闯关规则：超时胜利但未击杀 AI 不解锁；第 2 关击杀 AI 后完成
  await evaluate(`(() => {
    const g = __ringGame; const t = window.__ringTest;
    t.setStage(1);
    g.state = 'playing'; g.time = 240; g.player.dead = false; g.enemy.dead = false;
    g.player.hp = 100; g.enemy.hp = 50;
    t.endByTimeout(g.now);
  })()`);
  await sleep(1200);
  const timeoutWin = await evaluate(`(() => ({
    hidden: document.getElementById('screenResult').hidden,
    again: document.getElementById('btnAgain').textContent,
    reason: document.getElementById('resultReason').textContent,
    stage: window.__ringProfile().stage,
    advanced: __ringGame.result.advanced
  }))()`);
  check('超时胜利但未击杀 AI 不解锁下一关', !timeoutWin.hidden && timeoutWin.advanced === false && timeoutWin.stage === 1 && timeoutWin.again.includes('重新挑战第 1 关') && timeoutWin.reason.includes('未击杀 AI'), timeoutWin);

  await evaluate(`(() => {
    const g = __ringGame; const t = window.__ringTest;
    t.setStage(2);
    g.state = 'playing'; g.time = 101; g.player.hp = 180; g.enemy.hp = 0;
    t.endMatch('win', '击败对手 · 对手生命值归零', g.now);
  })()`);
  await sleep(1200);
  const stage2Clear = await evaluate(`(() => ({
    hidden: document.getElementById('screenResult').hidden,
    again: document.getElementById('btnAgain').textContent,
    kicker: document.getElementById('resultKicker').textContent,
    cleared: window.__ringProfile().cleared,
    stage: window.__ringProfile().stage
  }))()`);
  check('第 2 关击杀 AI 后解锁第 3 关', !stage2Clear.hidden && stage2Clear.cleared === false && stage2Clear.stage === 3 && stage2Clear.again.includes('进入第 3 关') && stage2Clear.kicker.includes('第 3 关解锁'), stage2Clear);

  await evaluate(`document.getElementById('btnAgain').click()`);
  await sleep(250);
  const stageThreeEntry = await evaluate(`(() => ({
    state: __ringGame.state,
    pendingMap: __ringGame.pendingMap,
    pendingStage: __ringGame.pendingStage,
    stage: window.__ringProfile().stage
  }))()`);
  check('第 3 关入口使用竞技场地图并保留关卡进度', stageThreeEntry.state === 'matching' && stageThreeEntry.pendingMap === 'arena' && stageThreeEntry.pendingStage === 3 && stageThreeEntry.stage === 3, stageThreeEntry);

  await evaluate(`(() => {
    const g = __ringGame; const t = window.__ringTest;
    t.setStage(3);
    g.state = 'playing'; g.time = 88; g.player.hp = 180; g.enemy.hp = 0;
    t.endMatch('win', '击败对手 · 对手生命值归零', g.now);
  })()`);
  await sleep(1200);
  const stage3Clear = await evaluate(`(() => ({
    hidden: document.getElementById('screenResult').hidden,
    again: document.getElementById('btnAgain').textContent,
    kicker: document.getElementById('resultKicker').textContent,
    cleared: window.__ringProfile().cleared,
    stage: window.__ringProfile().stage
  }))()`);
  check('第 3 关击杀 AI 后完成闯关，主按钮重新开始', !stage3Clear.hidden && stage3Clear.cleared === true && stage3Clear.stage === 3 && stage3Clear.again.includes('重新开始闯关') && stage3Clear.kicker.includes('闯关完成'), stage3Clear);
  await screenshot('42-stage3-clear.png');

  // 第三关：小球充能、模式 2 伤害/削充能、激光 60 伤害
  await evaluate(`(() => {
    const t = window.__ringTest;
    t.goHome(); t.setStage(3); t.startMatchmaking();
  })()`);
  await sleep(5000);
  const stage3Fight = await evaluate(`(() => {
    const g = __ringGame, p = g.player, e = g.enemy;
    g.monsters = []; g.arrows = []; g.warnings = [];
    g.orbShots = [];
    g.timers = { normal: 1e9, archer: 1e9, boss: 1e9 };
    p.x = 0; p.y = 0; p.hp = 180; p.healReadyAt = 0; p.healEnd = 0;
    e.x = 18; e.y = 0; e.hp = 180; e.laserCharge = 50; e.shieldActive = false;
    e.ai.thinkAt = 1e12; e.attackReadyAt = 1e12;
    const initialMode = p.orb.mode;
    p.orb.x = 0; p.orb.y = 1.6; p.orb.mode = 1; p.orb.attackReadyAt = 0;
    p.laserCharge = 0;
    return { state: g.state, stage: g.stage, orbHp: p.orb.hp, initialMode };
  })()`);
  await sleep(1200);
  const orbSelf = await evaluate(`(() => {
    const g = __ringGame, p = g.player;
    const charge = p.laserCharge;
    p.orb.mode = 2; p.orb.attackReadyAt = 0;
    const e = g.enemy; e.hp = 180; e.laserCharge = 50;
    e.x = 2.2; e.y = 0;
    return { charge, mode: p.orb.mode };
  })()`);
  await sleep(1200);
  const orbEnemy = await evaluate(`(() => {
    const g = __ringGame, p = g.player, e = g.enemy;
    g.orbShots = [];
    p.orb.attackReadyAt = 0; p.orb.mode = 2;
    p.x = 0; p.y = 0; p.facing = 0;
    e.x = 2.2; e.y = 0; e.hp = 180; e.shieldActive = false; e.laserCharge = 50;
    e.orb.attackReadyAt = 1e12;
    return { beforeHp: e.hp, beforeCharge: e.laserCharge, orbHp: p.orb.hp };
  })()`);
  await sleep(1200);
  const orbEnemyAfter = await evaluate(`(() => {
    const g = __ringGame, p = g.player, e = g.enemy;
    const out = { enemyHp: e.hp, enemyCharge: e.laserCharge };
    g.orbShots = [];
    p.orb.attackReadyAt = 1e12;
    p.x = 0; p.y = 0; p.facing = 0;
    e.x = 2.2; e.y = 0; e.hp = 180; e.shieldActive = false;
    p.laserCharges = 1; p.laserCharge = 0;
    out.fire = window.__ringTest.tryFireLaser(p, g.now);
    out.charges = p.laserCharges;
    return out;
  })()`);
  await sleep(150);
  const laserHit = await evaluate(`(() => {
    const g = __ringGame, p = g.player, e = g.enemy;
    const before = p.orb.hp;
    p.orb.hp = 30; p.hp = 100; p.healReadyAt = 0; p.healEnd = 0;
    window.__ringTest.tryHeal(p, g.now);
    return { enemyHp: e.hp, beforeOrbHp: before };
  })()`);
  await sleep(1100);
  const orbHeal = await evaluate(`(() => ({ orbHp: __ringGame.player.orb.hp }))()`);

  const orbBroken = await evaluate(`(() => {
    const g = __ringGame, p = g.player, e = g.enemy;
    p.orb.hp = 1; p.orb.dead = false;
    __ringTest.applyDamage(p.orb, 60, e, { sourcePos: { x: e.x, y: e.y } }, g.now);
    return {
      dead: p.orb.dead,
      hp: p.orb.hp,
      mode: p.orb.mode,
      reviveIn: +(p.orb.reviveAt - g.now).toFixed(2),
      stillOwned: p.orb === g.orbs.find(o => o.isPlayer)
    };
  })()`);
  await sleep(160);
  const orbBrokenHud = await evaluate(`document.getElementById('playerOrbHpText').textContent`);
  await evaluate(`(() => { __ringGame.player.orb.reviveAt = __ringGame.now + 0.35; })()`);
  await sleep(750);
  const orbRevived = await evaluate(`(() => {
    const p = __ringGame.player;
    return { dead: p.orb.dead, hp: p.orb.hp, mode: p.orb.mode, owned: p.orb === __ringGame.orbs.find(o => o.isPlayer) };
  })()`);
  check('第三关双方生成 50 血小球且初始为模式 2，模式 1 命中为自身充能 20%', stage3Fight.state === 'playing' && stage3Fight.stage === 3 && stage3Fight.orbHp === 50 && stage3Fight.initialMode === 2 && orbSelf.charge >= 20, { stage3Fight, orbSelf });
  check('小球被击碎后显示 15 秒复活倒计时，并在角色身边以模式 2 复活', orbBroken.dead === true && orbBroken.reviveIn >= 14.8 && orbBroken.stillOwned === true && /复活/.test(orbBrokenHud) && orbRevived.dead === false && orbRevived.hp === 50 && orbRevived.mode === 2 && orbRevived.owned === true, { orbBroken, orbBrokenHud, orbRevived });
  check('模式 2 命中敌方造成伤害并削减充能', orbEnemyAfter.enemyHp < orbEnemy.beforeHp && orbEnemyAfter.enemyCharge < orbEnemy.beforeCharge, { orbEnemy, orbEnemyAfter });
  check('激光消耗 1 次充能并造成 60 伤害，回血时小球每秒回 5 血', orbEnemyAfter.fire === true && laserHit.enemyHp === 120 && orbEnemyAfter.charges === 0 && orbHeal.orbHp >= 35, { laserHit, orbHeal, orbEnemyAfter });

  await evaluate(`(() => {
    const g = __ringGame; const t = window.__ringTest;
    t.setStage(1);
    g.state = 'playing'; g.player.hp = 180; g.enemy.hp = 0;
    t.endMatch('win', '击败对手 · 对手生命值归零', g.now);
  })()`);
  await sleep(1200);
  await evaluate(`history.replaceState(null, '', location.pathname)`);
  await evaluate(`document.getElementById('btnAgain').click()`);
  await sleep(250);
  const stageTwoEntry = await evaluate(`(() => ({
    state: __ringGame.state,
    pendingMap: __ringGame.pendingMap,
    pendingStage: __ringGame.pendingStage,
    stage: window.__ringProfile().stage
  }))()`);
  check('第 2 关入口使用迷宫地图并保留关卡进度', stageTwoEntry.state === 'matching' && stageTwoEntry.pendingMap === 'maze' && stageTwoEntry.pendingStage === 2 && stageTwoEntry.stage === 2, stageTwoEntry);
  await evaluate(`window.__ringTest.goHome()`);
  await sleep(150);
  await evaluate(`(() => {
    const t = window.__ringTest;
    t.setStage(1);
    t.startMatchmaking();
  })()`);
  await sleep(1900);
  await evaluate(`(() => {
    const g = __ringGame; const t = window.__ringTest;
    g.state = 'playing'; g.player.hp = 180; g.enemy.hp = 0;
    t.endMatch('win', '击败对手 · 对手生命值归零', g.now);
  })()`);
  await sleep(1200);

  // 排行榜
  await evaluate(`(() => {
    const t = window.__ringTest;
    t.setRating(150);
    t.openRanking();
  })()`);
  await sleep(400);
  const rank = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('#rankList .rank-row')];
    return {
      count: rows.length,
      first: rows[0]?.innerText,
      selfRow: document.querySelector('#rankList .rank-row.is-self')?.innerText || null,
      myPanel: document.getElementById('myRankPanel').innerText,
      rules: document.querySelector('.rank-rules')?.innerText || ''
    };
  })()`);
  await screenshot('09-rank-self.png');
  check('排行榜展示前 10 名与玩家自身段位/积分', rank.count === 10 && rank.myPanel.includes('150') && rank.myPanel.includes('#11'), rank);
  check('排行榜包含排名规则', rank.rules.includes('0–49') && rank.rules.includes('失败一律 −3') && rank.rules.includes('超时判定'), rank.rules);

  // 高分段：自身进入前 10 时也要标出（你）
  const rankTop = await evaluate(`(() => {
    const g = __ringGame; const t = window.__ringTest;
    t.setRating(300);
    t.openRanking();
    return {
      first: document.querySelector('#rankList .rank-row')?.innerText || '',
      selfRow: document.querySelector('#rankList .rank-row.is-self')?.innerText || '',
      panel: document.getElementById('myRankPanel').innerText
    };
  })()`);
  check('玩家进入前 10 时榜单高亮并显示当前段位', rankTop.first.includes('你') && rankTop.selfRow.includes('彩金') && rankTop.panel.includes('#1'), rankTop);

  // 结算按钮流程
  await evaluate(`window.__ringTest.closeRanking()`);
  await sleep(120);
  const backToResult = await evaluate(`(() => ({
    rankHidden: document.getElementById('screenRank').hidden,
    resultHidden: document.getElementById('screenResult').hidden
  }))()`);
  check('关闭排行榜后回到结算界面', backToResult.rankHidden && !backToResult.resultHidden, backToResult);

  await evaluate(`document.getElementById('btnAgain').click()`);
  await sleep(220);
  const againState = await evaluate(`(() => ({
    state: __ringGame.state,
    matchingHidden: document.getElementById('screenMatching').hidden
  }))()`);
  check('再来一局按钮重新进入匹配', againState.state === 'matching' && !againState.matchingHidden, againState);

  await waitForState('countdown', 3000);
  const countdownReached = await evaluate(`(() => ({
    state: __ringGame.state,
    countdownHidden: document.getElementById('countdownLayer').hidden
  }))()`);
  check('匹配完成后进入 3 秒倒计时', countdownReached.state === 'countdown' && !countdownReached.countdownHidden, countdownReached);

  await evaluate(`window.__ringTest.goHome()`);
  await sleep(150);
  await evaluate(`document.getElementById('btnRankings').click()`);
  await sleep(200);
  const rankFromHome = await evaluate(`(() => ({
    rankHidden: document.getElementById('screenRank').hidden,
    startHidden: document.getElementById('screenStart').hidden
  }))()`);
  await evaluate(`document.getElementById('btnRankClose').click()`);
  await sleep(150);
  const rankBackHome = await evaluate(`(() => ({
    rankHidden: document.getElementById('screenRank').hidden,
    startHidden: document.getElementById('screenStart').hidden
  }))()`);
  check('开始页排行榜入口可查看并关闭返回', !rankFromHome.rankHidden && rankFromHome.startHidden === false && rankBackHome.rankHidden && !rankBackHome.startHidden, { rankFromHome, rankBackHome });

  await evaluate(`document.getElementById('btnMatch').click()`);
  await sleep(220);
  const matchEntry = await evaluate(`(() => ({
    state: __ringGame.state,
    startHidden: document.getElementById('screenStart').hidden,
    matchingHidden: document.getElementById('screenMatching').hidden
  }))()`);
  check('开始页排位匹配入口可进入匹配', matchEntry.state === 'matching' && matchEntry.startHidden && !matchEntry.matchingHidden, matchEntry);

  await evaluate(`window.__ringTest.goHome()`);
  await sleep(150);
  const home = await evaluate(`(() => ({
    state: __ringGame.state,
    startHidden: document.getElementById('screenStart').hidden,
    hudHidden: document.getElementById('hud').hidden
  }))()`);
  check('返回开始页面按钮恢复主界面', home.state === 'menu' && !home.startHidden && home.hudHidden, home);

  // 刷新后读取 localStorage 排位数据
  await send('Page.navigate', { url: BASE_URL });
  await sleep(900);
  const persisted = await evaluate(`(() => ({
    rating: document.getElementById('startRating').textContent,
    rank: document.getElementById('startRank').textContent,
    stored: JSON.parse(localStorage.getItem('ring-duel-profile-v1')).rating
  }))()`);
  check('刷新页面后保留排位积分', persisted.rating === '300' && persisted.rank === '彩金' && persisted.stored === 300, persisted);

  console.log('\nSUMMARY');
  console.log(JSON.stringify({ passed: results.filter(r => r.pass).length, failed: results.filter(r => !r.pass).length }, null, 2));
  console.log('FAILED:', JSON.stringify(results.filter(r => !r.pass), null, 2));
  console.log('EXCEPTIONS:', JSON.stringify(exceptions));
  console.log('CONSOLE_ERRORS:', JSON.stringify(consoleErrors));
  console.log('LOG_ERRORS:', JSON.stringify(logErrors));

  await send('Browser.close').catch(() => {});
  ws.close();
  await sleep(500);
  process.exit(results.some(r => !r.pass) ? 1 : 0);
})().catch(async (err) => {
  console.error('VERIFY ERROR:', err && err.stack || err);
  try { await send('Browser.close'); } catch (e) {}
  try { child.kill(); } catch (e) {}
  process.exit(2);
});
