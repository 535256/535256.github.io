/* =========================================================================
   环锋竞技场 · 1V1 俯视排位
   单文件原生 Canvas 实现，无任何外部依赖。
   ========================================================================= */
(() => {
  'use strict';

  // =========================================================================
  // 0. 常量与工具
  // =========================================================================
  const TAU = Math.PI * 2;
  const DEG = Math.PI / 180;
  const CFG = {
    ARENA_R: 30,
    MATCH_LIMIT: 240,
    COUNTDOWN: 3,
    PLAYER: {
      radius: 0.75,
      maxHp: 180,
      damage: 12,
      attackRange: 2.5,
      attackArc: 120 * DEG,
      comboInterval: 0.3,
      comboWindow: 0.55,
      comboLock: 1.0,
      hitStun: 0.5,
      walkSpeed: 5,
      runSpeed: 8,
      maxStamina: 100,
      staminaRegen: 10,
      runCost: 10,
      shieldDuration: 3,
      shieldCooldown: 2.5,
      dashCost: 25,
      dashDistance: 6,
      dashInvuln: 0.22,
      healRate: 5,
      healDuration: 5,
      healCooldown: 20
    },
    NORMAL: {
      hp: 30, damage: 8, speed: 3.5, radius: 0.6,
      attackRange: 1.5, attackInterval: 1.5,
      windup: 0.3, active: 0.1, hitStun: 0.3,
      maxCount: 8, spawnEvery: 10
    },
    ARCHER: {
      hp: 80, damage: 12, speed: 4.5, radius: 0.65,
      attackInterval: 1.8, windup: 0.4, hitStun: 0.4,
      arrowSpeed: 7, range: 35,
      maxCount: 3, spawnEvery: 30
    },
    BOSS: {
      hp: 200, damage: 20, speed: 4.2, radius: 1.5,
      attackRange: 2, attackInterval: 2.0,
      windup: 0.5, hitStun: 0.5,
      maxCount: 2, spawnEvery: 60,
      skillCooldown: 10,
      slamFirst: 3, spinFirst: 8,
      slamDamage: 30, slamStun: 0.8, slamRadius: 4,
      slamAirTime: 3,
      spinDuration: 3, spinTick: 0.5, spinDamage: 10,
      spinStun: 0.2, spinSpeed: 5.5, spinRadius: 3.15,
      spawnInvuln: 0.5
    },
    MAZE: {
      size: 120,
      cells: 20,
      cell: 6,
      half: 60,
      wallThick: 0.45,
      visionRadius: 4.5,
      spawnPoints: 3
    },
    // 第三关：远攻小球 + 激光束。球体直径取角色的一半，活动半径为 3 个角色直径。
    ORB: {
      radius: 0.38,
      maxHp: 50,
      tether: 4.5,
      orbit: 1.55,
      speed: 8.5,
      attackRange: 12,
      shotSpeed: 16,
      attackCooldown: 1,
      selfCharge: 20,
      monsterCharge: 10,
      enemyDamage: 15,
      monsterDamage: 12,
      enemyChargeLoss: 10
    },
    LASER: {
      length: 3.75,
      width: 0.28,
      duration: 1,
      damage: 60,
      maxCharges: 3,
      chargeMax: 100
    }
  };

  const MAP_INFO = {
    arena: { key: 'arena', name: '竞技场地图', short: '竞技场' },
    maze: { key: 'maze', name: '迷雾迷宫', short: '迷宫' }
  };

  const STAGE_INFO = {
    1: { stage: 1, key: 'arena', name: '竞技场', fullName: '竞技场地图', tag: 'STAGE 1 · ARENA' },
    2: { stage: 2, key: 'maze', name: '迷雾迷宫', fullName: '迷雾迷宫', tag: 'STAGE 2 · MAZE' },
    3: { stage: 3, key: 'arena', name: '远攻竞技场', fullName: '竞技场地图 · 小球激光', tag: 'STAGE 3 · ORB LASER' },
    4: { stage: 4, key: 'maze', name: '小球迷宫', fullName: '迷雾迷宫 · 小球激光', tag: 'STAGE 4 · MAZE ORB' }
  };
  const LAST_STAGE = 4;

  const $ = (id) => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const len2 = (x, y) => x * x + y * y;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const distXY = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const nowSec = () => performance.now() / 1000;
  const pad2 = (n) => String(n).padStart(2, '0');
  const fmtTime = (seconds) => {
    const s = Math.max(0, Math.floor(seconds));
    return `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
  };
  const normAngle = (a) => {
    while (a > Math.PI) a -= TAU;
    while (a < -Math.PI) a += TAU;
    return a;
  };
  const angleDiff = (a, b) => normAngle(a - b);
  const approachAngle = (cur, target, maxStep) => {
    const d = angleDiff(target, cur);
    return cur + clamp(d, -maxStep, maxStep);
  };
  const normVec = (x, y) => {
    const l = Math.hypot(x, y);
    return l > 1e-6 ? { x: x / l, y: y / l, l } : { x: 0, y: 0, l: 0 };
  };
  const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  // =========================================================================
  // 1. 段位、积分、档案
  // =========================================================================
  const TIERS = [
    { key: 'silver', name: '白银', min: 0, max: 50 },
    { key: 'gold', name: '黄金', min: 50, max: 100 },
    { key: 'obsidian', name: '黑耀', min: 100, max: 150 },
    { key: 'amethyst', name: '紫金', min: 150, max: 200 },
    { key: 'rainbow', name: '彩金', min: 200, max: Infinity }
  ];
  const TIER_COLORS = {
    silver: '#c7d4e2',
    gold: '#ffd166',
    obsidian: '#a58bff',
    amethyst: '#e07bff',
    rainbow: '#ffe3a1'
  };
  const tierFor = (rating) => {
    for (const t of TIERS) {
      if (rating < t.max) return t;
    }
    return TIERS[TIERS.length - 1];
  };
  const nextTierFor = (rating) => TIERS.find((t) => t.min > rating) || null;
  // 规则原文中“黑耀到紫金”覆盖 100–199；200 分以上（彩金）胜利 +5。
  const winGainFor = (rating) => (rating < 100 ? 9 : rating < 200 ? 7 : 5);
  const tierBadge = (tier) => `<span class="rank-badge tier-${tier.key}">${tier.name}</span>`;

  const PROFILE_KEY = 'ring-duel-profile-v1';
  const DEFAULT_PROFILE = { name: '你', rating: 0, wins: 0, losses: 0, draws: 0, stage: 1, cleared: false };

  function loadProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return { ...DEFAULT_PROFILE };
      const p = JSON.parse(raw);
      return {
        name: typeof p.name === 'string' && p.name ? p.name : '你',
        rating: Math.max(0, Number(p.rating) || 0),
        wins: Math.max(0, Number(p.wins) || 0),
        losses: Math.max(0, Number(p.losses) || 0),
        draws: Math.max(0, Number(p.draws) || 0),
        stage: clamp(Math.floor(Number(p.stage) || 1), 1, LAST_STAGE),
        cleared: !!p.cleared
      };
    } catch (e) {
      return { ...DEFAULT_PROFILE };
    }
  }

  function saveProfile() {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    } catch (e) {
      /* 本地存储不可用时静默降级 */
    }
  }

  let profile = loadProfile();
  let campaignSelection = null;

  const BOT_LEADERBOARD = [
    { name: '夜刃', rating: 286 },
    { name: '霜鸦', rating: 268 },
    { name: '白夜', rating: 247 },
    { name: '赤霄', rating: 231 },
    { name: '灰烬', rating: 218 },
    { name: '青灯', rating: 205 },
    { name: '无咎', rating: 192 },
    { name: '折雪', rating: 181 },
    { name: '孤鸿', rating: 169 },
    { name: '寒江', rating: 156 },
    { name: '烬河', rating: 143 },
    { name: '观澜', rating: 131 },
    { name: '不归', rating: 119 },
    { name: '逐星', rating: 108 },
    { name: '鸣沙', rating: 96 },
    { name: '墨羽', rating: 83 },
    { name: '长风', rating: 71 },
    { name: '听雨', rating: 58 },
    { name: '苍岚', rating: 44 },
    { name: '初弦', rating: 27 },
    { name: '小满', rating: 12 }
  ];

  const OPPONENT_NAMES = [
    '夜刃', '霜鸦', '白夜', '赤霄', '灰烬', '青灯', '无咎', '折雪',
    '孤鸿', '寒江', '烬河', '观澜', '不归', '逐星', '鸣沙', '墨羽',
    '长风', '听雨', '苍岚', '初弦', '小满', '残月', '惊蛰', '照野'
  ];

  // =========================================================================
  // 2. DOM / 视口 / 画布
  // =========================================================================
  const canvas = $('gameCanvas');
  const ctx = canvas.getContext('2d');
  const view = {
    w: 0, h: 0, dpr: 1,
    cx: 0, cy: 0, scale: 10,
    left: 0, top: 0,
    arenaScale: 10, mazeScale: 28,
    camX: 0, camY: 0
  };

  const dom = {
    app: $('app'),
    hud: $('hud'),
    screenStart: $('screenStart'),
    screenMatching: $('screenMatching'),
    screenResult: $('screenResult'),
    screenRank: $('screenRank'),
    countdownLayer: $('countdownLayer'),
    countdownNumber: $('countdownNumber'),
    countdownSub: $('countdownSub'),
    countdownBrief: $('countdownBrief'),
    briefWin: $('briefWin'),
    briefMap: $('briefMap'),
    announceLayer: $('announceLayer'),
    toastLayer: $('toastLayer'),
    cursorAim: $('cursorAim'),
    playerName: $('playerName'),
    enemyName: $('enemyName'),
    playerRankBadge: $('playerRankBadge'),
    enemyRankBadge: $('enemyRankBadge'),
    playerRatingHud: $('playerRatingHud'),
    enemyRatingHud: $('enemyRatingHud'),
    playerHpFill: $('playerHpFill'),
    enemyHpFill: $('enemyHpFill'),
    playerHpText: $('playerHpText'),
    enemyHpText: $('enemyHpText'),
    playerStaminaFill: $('playerStaminaFill'),
    enemyStaminaFill: $('enemyStaminaFill'),
    playerStaminaText: $('playerStaminaText'),
    enemyStaminaText: $('enemyStaminaText'),
    playerStatus: $('playerStatus'),
    enemyStatus: $('enemyStatus'),
    playerOrbStrip: $('playerOrbStrip'),
    enemyOrbStrip: $('enemyOrbStrip'),
    playerOrbHpFill: $('playerOrbHpFill'),
    enemyOrbHpFill: $('enemyOrbHpFill'),
    playerOrbHpText: $('playerOrbHpText'),
    enemyOrbHpText: $('enemyOrbHpText'),
    playerOrbMode: $('playerOrbMode'),
    enemyOrbMode: $('enemyOrbMode'),
    playerLaserState: $('playerLaserState'),
    enemyLaserState: $('enemyLaserState'),
    laserChip: $('laserChip'),
    laserState: $('laserState'),
    matchTimer: $('matchTimer'),
    matchSub: $('matchSub'),
    countNormal: $('countNormal'),
    countArcher: $('countArcher'),
    archerCountWrap: $('archerCountWrap'),
    countBoss: $('countBoss'),
    comboPips: $('comboPips'),
    healChip: $('healChip'),
    healCd: $('healCd'),
    dashChip: $('dashChip'),
    dashCd: $('dashCd'),
    shieldChip: $('shieldChip'),
    shieldState: $('shieldState'),
    startRank: $('startRank'),
    startRating: $('startRating'),
    startRecord: $('startRecord'),
    startNextTier: $('startNextTier'),
    startProgressFill: $('startProgressFill'),
    stageNode1: $('stageNode1'),
    stageNode2: $('stageNode2'),
    stageNode3: $('stageNode3'),
    stageNode4: $('stageNode4'),
    stageLink3: $('stageLink3'),
    stageLink: $('stageLink'),
    stageLink2: $('stageLink2'),
    stageCaption: $('stageCaption'),
    matchButtonMain: $('matchButtonMain'),
    matchButtonSub: $('matchButtonSub'),
    matchingTitle: $('matchingTitle'),
    matchingText: $('matchingText'),
    matchingFound: $('matchingFound'),
    foundName: $('foundName'),
    foundInfo: $('foundInfo'),
    resultCard: $('resultCard'),
    resultEmblem: $('resultEmblem'),
    resultKicker: $('resultKicker'),
    resultTitle: $('resultTitle'),
    resultReason: $('resultReason'),
    resultDuration: $('resultDuration'),
    resultDelta: $('resultDelta'),
    resultRating: $('resultRating'),
    resultRank: $('resultRank'),
    resultRatingFlow: $('resultRatingFlow'),
    resultRecord: $('resultRecord'),
    btnAgain: $('btnAgain'),
    btnHome: $('btnHome'),
    btnResultRank: $('btnResultRank'),
    rankList: $('rankList'),
    myRankPanel: $('myRankPanel'),
    screenSettings: $('screenSettings'),
    settingsKicker: $('settingsKicker'),
    settingsTabs: $('settingsTabs'),
    keymapList: $('keymapList'),
    volumeRange: $('volumeRange'),
    volumeValue: $('volumeValue'),
    muteToggle: $('muteToggle'),
    qualitySeg: $('qualitySeg'),
    difficultySeg: $('difficultySeg'),
    difficultyDesc: $('difficultyDesc'),
    effectsRange: $('effectsRange'),
    effectsValue: $('effectsValue'),
    shakeToggle: $('shakeToggle'),
    touchModeSeg: $('touchModeSeg'),
    touchScaleRange: $('touchScaleRange'),
    touchScaleValue: $('touchScaleValue'),
    btnEditLayout: $('btnEditLayout'),
    btnResetLayout: $('btnResetLayout'),
    btnResetKeys: $('btnResetKeys'),
    btnTestSound: $('btnTestSound'),
    btnSettings: $('btnSettings'),
    btnSettingsClose: $('btnSettingsClose'),
    btnSettingsDone: $('btnSettingsDone'),
    settingsPauseNote: $('settingsPauseNote'),
    btnHudSettings: $('btnHudSettings'),
    keymapHint: $('keymapHint'),
    touchControls: $('touchControls'),
    joyBase: $('joyBase'),
    joyKnob: $('joyKnob'),
    layoutBar: $('layoutBar'),
    btnLayoutDone: $('btnLayoutDone'),
    touchEls: {
      joystick: null,
      attack: $('touchAttack'),
      heal: $('touchHeal'),
      shield: $('touchShield'),
      dodge: $('touchDodge'),
      laser: $('touchLaser'),
      orb: $('touchOrb')
    },
    touchCds: {
      attack: $('touchAttackCd'),
      heal: $('touchHealCd'),
      shield: $('touchShieldCd'),
      dodge: $('touchDodgeCd'),
      laser: $('touchLaserCd'),
      orb: $('touchOrbCd')
    }
  };

  function usesMazeView() {
    return game.map === 'maze' && game.state !== 'menu' && game.state !== 'matching';
  }

  // 所有对局（含第一关/第三关的竞技场）统一采用近景跟随镜头，
  // 让角色在竞技场里的观感与第二关迷宫保持一致。
  function usesFollowCamera() {
    return game.state !== 'menu' && game.state !== 'matching' && !!game.player;
  }

  function resizeCanvas() {
    // 取 #app 的逻辑尺寸而不是 CSS 变换后的矩形：移动端横屏模式会把 #app 旋转 90°，
    // 此时 getBoundingClientRect 的宽高是交换过的，会导致画布按竖屏尺寸渲染。
    const appW = dom.app ? dom.app.clientWidth : 0;
    const appH = dom.app ? dom.app.clientHeight : 0;
    view.w = Math.max(320, appW || window.innerWidth);
    view.h = Math.max(320, appH || window.innerHeight);
    view.dpr = Math.min(qualityDprCap(), window.devicePixelRatio || 1);
    canvas.width = Math.floor(view.w * view.dpr);
    canvas.height = Math.floor(view.h * view.dpr);
    canvas.style.width = `${view.w}px`;
    canvas.style.height = `${view.h}px`;
    const rect = canvas.getBoundingClientRect();
    view.left = rect.left;
    view.top = rect.top;

    const pad = 26;
    const safeTop = Math.min(74, view.h * 0.12);
    const safeBottom = Math.min(62, view.h * 0.1);
    const availW = Math.max(120, view.w - pad * 2);
    const availH = Math.max(120, view.h - safeTop - safeBottom);
    view.arenaScale = Math.max(3.5, Math.min(availW / ((CFG.ARENA_R + 3.2) * 2), availH / ((CFG.ARENA_R + 3.2) * 2)));
    view.mazeScale = clamp(Math.min(view.w, view.h) / 30, 18, 32);

    // 对局中统一使用近景跟随镜头；开始/匹配界面保留全景装饰镜头。
    if (usesFollowCamera()) {
      view.scale = view.mazeScale;
      view.cx = view.w / 2;
      view.cy = view.h * 0.52;
    } else {
      view.scale = view.arenaScale;
      view.cx = view.w / 2;
      view.cy = safeTop + availH / 2;
    }
  }

  function updateCamera(dt = 0.016) {
    if (!usesFollowCamera() || !game.player) {
      view.camX = 0;
      view.camY = 0;
      return;
    }
    const p = game.player;
    if (game.cameraSnap) {
      view.camX = p.x;
      view.camY = p.y;
      game.cameraSnap = false;
    } else {
      const k = clamp(dt * 10, 0, 1);
      view.camX += (p.x - view.camX) * k;
      view.camY += (p.y - view.camY) * k;
    }
    const halfW = view.w / (2 * view.scale);
    const halfH = view.h / (2 * view.scale);
    if (isMazeMap()) {
      const m = game.maze;
      if (m) {
        view.camX = halfW * 2 >= m.size ? 0 : clamp(view.camX, -m.half + halfW, m.half - halfW);
        view.camY = halfH * 2 >= m.size ? 0 : clamp(view.camY, -m.half + halfH, m.half - halfH);
      }
    } else {
      // 竞技场是半径 ARENA_R 的圆：镜头限制在圆内能覆盖的范围。
      const R = CFG.ARENA_R;
      view.camX = halfW * 2 >= R * 2 ? 0 : clamp(view.camX, -R + halfW, R - halfW);
      view.camY = halfH * 2 >= R * 2 ? 0 : clamp(view.camY, -R + halfH, R - halfH);
    }
  }

  const worldToScreen = (x, y) => ({
    x: view.cx + (x - view.camX) * view.scale,
    y: view.cy + (y - view.camY) * view.scale
  });

  const screenToWorld = (clientX, clientY) => ({
    x: (clientX - view.left - view.cx) / view.scale + view.camX,
    y: (clientY - view.top - view.cy) / view.scale + view.camY
  });

  // =========================================================================
  // 3. 音效
  // =========================================================================
  const Sound = {
    ctx: null,
    master: null,
    enabled: true,
    init() {
      if (this.ctx) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = BASE_MASTER_VOLUME * currentVolume();
        this.master.connect(this.ctx.destination);
      } catch (e) {
        this.enabled = false;
      }
    },
    tone(freq, duration, type = 'sine', volume = 0.22, slideTo = null) {
      if (!this.enabled) return;
      this.init();
      if (!this.ctx || !this.master) return;
      try {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(Math.max(20, freq), t);
        if (slideTo !== null) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + duration);
        }
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(volume, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
        osc.connect(gain);
        gain.connect(this.master);
        osc.start(t);
        osc.stop(t + duration + 0.03);
      } catch (e) { /* 忽略音频错误 */ }
    },
    swing() { this.tone(320, 0.09, 'sawtooth', 0.12, 140); },
    hit() { this.tone(120, 0.12, 'square', 0.18, 70); },
    shield() { this.tone(880, 0.13, 'triangle', 0.18, 520); },
    shieldBreak() { this.tone(1040, 0.16, 'triangle', 0.16, 460); },
    orb() { this.tone(760, 0.07, 'sine', 0.08, 980); },
    laserCharge() { this.tone(620, 0.12, 'sine', 0.1, 1040); },
    laser() { this.tone(1600, 0.28, 'sawtooth', 0.14, 180); this.tone(240, 0.36, 'sine', 0.08, 120); },
    heal() { this.tone(420, 0.28, 'sine', 0.12, 650); },
    dash() { this.tone(540, 0.12, 'sine', 0.1, 980); },
    boss() { this.tone(68, 0.5, 'sawtooth', 0.2, 42); },
    slam() { this.tone(48, 0.5, 'square', 0.24, 30); this.tone(120, 0.3, 'sawtooth', 0.1, 40); },
    death() { this.tone(160, 0.6, 'sawtooth', 0.16, 55); },
    ui() { this.tone(620, 0.06, 'sine', 0.08, 780); },
    win() {
      this.tone(523, 0.3, 'sine', 0.12, 660);
      setTimeout(() => this.tone(659, 0.35, 'sine', 0.12, 880), 120);
    },
    lose() {
      this.tone(220, 0.4, 'sine', 0.12, 160);
      setTimeout(() => this.tone(150, 0.5, 'sine', 0.1, 90), 140);
    }
  };

  // =========================================================================
  // 4. 游戏状态
  // =========================================================================
  const game = {
    state: 'menu', // menu | matching | countdown | playing | ending | result
    now: 0,
    time: 0,
    countdown: 0,
    countdownLast: 4,
    player: null,
    enemy: null,
    enemyName: '对手',
    enemyRating: 0,
    monsters: [],
    arrows: [],
    effects: [],
    floaters: [],
    warnings: [],
    respawnQueue: [],
    timers: { normal: CFG.NORMAL.spawnEvery, archer: CFG.ARCHER.spawnEvery, boss: CFG.BOSS.spawnEvery },
    shake: 0,
    flash: 0,
    result: null,
    resultDelay: 0,
    matchTimers: [],
    announceTimer: null,
    rankReturn: 'menu',
    lastThirtyAnnounced: false,
    pendingOpponent: null,
    pendingMap: 'arena',
    pendingStage: 1,
    stage: 1,
    map: 'arena',
    maze: null,
    orbs: [],
    orbShots: [],
    cameraSnap: true,
    lastHitFloaterAt: 0,
    paused: false,
    pausedBySettings: false
  };

  const input = {
    keys: new Set(),
    attackHeld: false,
    attackQueued: false,
    mouseX: 0,
    mouseY: 0
  };

  // =========================================================================
  // 4.6 设置（音量 / 画质 / 按键映射 / 触屏布局）与触屏输入
  // =========================================================================
  const SETTINGS_KEY = 'ring-duel-settings-v1';
  const BASE_MASTER_VOLUME = 0.055;
  const ACTION_ORDER = ['up', 'down', 'left', 'right', 'attack', 'shield', 'dash', 'heal', 'laser', 'orb', 'run'];
  const ACTION_META = {
    up: { name: '前进', tag: '移动' },
    down: { name: '后退', tag: '移动' },
    left: { name: '左移', tag: '移动' },
    right: { name: '右移', tag: '移动' },
    attack: { name: '三连斩', tag: '战斗' },
    shield: { name: '护盾', tag: '战斗' },
    dash: { name: '瞬移（闪避）', tag: '战斗' },
    heal: { name: '持续回血', tag: '战斗' },
    laser: { name: '激光束', tag: '第 3 / 4 关' },
    orb: { name: '小球模式切换', tag: '第 3 / 4 关' },
    run: { name: '奔跑', tag: '移动' }
  };
  const TOUCH_CONTROL_IDS = ['joystick', 'attack', 'heal', 'shield', 'dodge', 'laser', 'orb'];
  const DEFAULT_LAYOUT = {
    joystick: { left: 24, bottom: 16 },
    attack: { left: 86, bottom: 14 },
    heal: { left: 86, bottom: 32 },
    shield: { left: 64, bottom: 14 },
    dodge: { left: 64, bottom: 32 },
    laser: { left: 75, bottom: 47 },
    // 小球目标切换键：默认在屏幕左上角（HUD 下方，避开顶部血条之后的第一块空间）
    orb: { left: 6, bottom: 66 }
  };
  const DEFAULT_SETTINGS = {
    volume: 0.8,
    muted: false,
    quality: 'high',
    effects: 100,
    shake: true,
    touchMode: 'auto',
    touchScale: 100,
    keys: {
      up: 'KeyW',
      down: 'KeyS',
      left: 'KeyA',
      right: 'KeyD',
      attack: 'Mouse0',
      shield: 'Mouse2',
      dash: 'Space',
      heal: 'KeyF',
      laser: 'KeyE',
      orb: 'KeyQ',
      run: 'ShiftLeft'
    },
    layout: DEFAULT_LAYOUT,
    difficulty: 'hell'
  };

  // AI 四档难度：地狱=当前完整逻辑；困难/简单按需求逐档削减攻击逻辑；
  // 宝宝=最初的简易追击（只追击、单次挥砍、低血回血），没有任何战术层。
  const DIFFICULTY_ORDER = ['hell', 'hard', 'easy', 'baby'];
  const DIFFICULTY_META = {
    hell: {
      name: '地狱',
      desc: '当前完整 AI：七种战术、骗盾/盾反、主动清怪、激光与残血追杀。'
    },
    hard: {
      name: '困难',
      desc: '在地狱基础上减少一点：去掉假动作骗盾和主动清怪，连击降到 2 段。'
    },
    easy: {
      name: '简单',
      desc: '在困难基础上再减：只保留正面追击与普通连击，不再盾反、闪避、清怪或放激光。'
    },
    baby: {
      name: '宝宝',
      desc: '最初的简易攻击逻辑：直线追击、单次挥砍、低血时回血。'
    }
  };
  const DIFFICULTY_FLAGS = {
    hell: {
      tactics: true, bait: true, counter: true, killWindow: true, threatEscape: true,
      shield: true, dash: true, clearMonsters: true, laser: true, monsterAttacks: true,
      comboCap: 3, thinkInterval: 0.11, attackGap: 1, aimTurn: 7.2, straightChase: false
    },
    hard: {
      tactics: true, bait: false, counter: true, killWindow: true, threatEscape: true,
      shield: true, dash: true, clearMonsters: false, laser: true, monsterAttacks: true,
      comboCap: 2, thinkInterval: 0.15, attackGap: 1.18, aimTurn: 6.4, straightChase: false
    },
    easy: {
      tactics: false, bait: false, counter: false, killWindow: false, threatEscape: false,
      shield: false, dash: false, clearMonsters: false, laser: false, monsterAttacks: false,
      comboCap: 2, thinkInterval: 0.22, attackGap: 1.4, aimTurn: 5.2, straightChase: false
    },
    baby: {
      tactics: false, bait: false, counter: false, killWindow: false, threatEscape: false,
      shield: false, dash: false, clearMonsters: false, laser: false, monsterAttacks: false,
      comboCap: 1, thinkInterval: 0.32, attackGap: 1.7, aimTurn: 3.6, straightChase: true
    }
  };

  function aiFlags() {
    return DIFFICULTY_FLAGS[SETTINGS.difficulty] || DIFFICULTY_FLAGS.hell;
  }

  function cloneSettings(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function loadSettings() {
    const settings = cloneSettings(DEFAULT_SETTINGS);
    try {
      const raw = window.localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved && typeof saved === 'object') {
          for (const key of ['volume', 'muted', 'quality', 'effects', 'shake', 'touchMode', 'touchScale', 'difficulty']) {
            if (saved[key] !== undefined && saved[key] !== null) settings[key] = saved[key];
          }
          if (saved.keys && typeof saved.keys === 'object') {
            for (const action of ACTION_ORDER) {
              if (typeof saved.keys[action] === 'string' && saved.keys[action]) settings.keys[action] = saved.keys[action];
            }
          }
          if (saved.layout && typeof saved.layout === 'object') {
            for (const id of TOUCH_CONTROL_IDS) {
              const pos = saved.layout[id];
              if (pos && Number.isFinite(Number(pos.left)) && Number.isFinite(Number(pos.bottom))) {
                settings.layout[id] = { left: Number(pos.left), bottom: Number(pos.bottom) };
              }
            }
          }
        }
      }
    } catch (e) { /* 忽略本地存储异常，回退默认设置 */ }
    settings.volume = clamp(Number(settings.volume) || 0, 0, 1);
    settings.effects = clamp(Number(settings.effects) || 0, 0, 100);
    settings.touchScale = clamp(Number(settings.touchScale) || 100, 80, 140);
    if (settings.quality !== 'low' && settings.quality !== 'medium') settings.quality = 'high';
    if (settings.touchMode !== 'on' && settings.touchMode !== 'off') settings.touchMode = 'auto';
    if (!DIFFICULTY_ORDER.includes(settings.difficulty)) settings.difficulty = 'hell';
    settings.muted = !!settings.muted;
    settings.shake = settings.shake !== false;
    return settings;
  }

  const SETTINGS = loadSettings();
  const touchState = {
    moveX: 0,
    moveY: 0,
    joyPointer: null,
    press: new Set(),
    editing: false,
    visible: false
  };
  // 移动端全程横屏：触屏设备统一按横屏界面渲染，竖持时把 #app 旋转 90°。
  const landscapeState = {
    active: false,
    applied: false,
    rotated: false,
    w: 0,
    h: 0
  };
  let landscapeHintShown = false;
  let keyCaptureAction = null;
  let keyCaptureAt = 0;

  function saveSettings() {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(SETTINGS));
    } catch (e) { /* 忽略本地存储异常 */ }
  }

  function currentVolume() {
    return SETTINGS.muted ? 0 : clamp(SETTINGS.volume, 0, 1);
  }

  function qualityDprCap() {
    if (SETTINGS.quality === 'low') return 1;
    if (SETTINGS.quality === 'medium') return 1.5;
    return 2;
  }

  function fxScale() {
    const base = SETTINGS.quality === 'low' ? 0.4 : SETTINGS.quality === 'medium' ? 0.7 : 1;
    return Math.max(0.12, base * (clamp(SETTINGS.effects, 0, 100) / 100));
  }

  function applyVolume() {
    const volume = currentVolume();
    if (Sound.master) {
      try { Sound.master.gain.value = BASE_MASTER_VOLUME * volume; } catch (e) { /* 忽略 */ }
    }
    Sound.muted = volume <= 0.001;
  }

  function normalizeKeyCode(code) {
    return code === 'ShiftRight' ? 'ShiftLeft' : code;
  }

  function actionOfCode(code) {
    const normalized = normalizeKeyCode(code);
    for (const action of ACTION_ORDER) {
      if (SETTINGS.keys[action] === normalized) return action;
    }
    return null;
  }

  function actionHeld(action) {
    const code = SETTINGS.keys[action];
    if (!code) return false;
    if (code === 'ShiftLeft') return input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
    return input.keys.has(code);
  }

  const KEY_NAMES = {
    Space: '空格',
    ShiftLeft: 'Shift',
    ShiftRight: 'Shift',
    ControlLeft: 'Ctrl',
    ControlRight: 'Ctrl',
    AltLeft: 'Alt',
    AltRight: 'Alt',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Escape: 'Esc',
    Enter: '回车',
    Tab: 'Tab',
    Backspace: '退格',
    CapsLock: 'Caps'
  };

  function keyDisplay(code) {
    if (!code) return '未绑定';
    if (code.startsWith('Mouse')) {
      const names = ['左键', '中键', '右键', '侧键1', '侧键2'];
      return `鼠标${names[Number(code.slice(5))] || '键'}`;
    }
    if (KEY_NAMES[code]) return KEY_NAMES[code];
    if (code.startsWith('Key')) return code.slice(3);
    if (code.startsWith('Digit')) return code.slice(5);
    if (code.startsWith('Numpad')) return `小键盘 ${code.slice(6)}`;
    return code;
  }

  function isCoarsePointer() {
    try {
      if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
      if (navigator.maxTouchPoints > 0 && window.matchMedia && window.matchMedia('(hover: none)').matches) return true;
    } catch (e) { /* 忽略 */ }
    return false;
  }

  function touchWanted() {
    if (SETTINGS.touchMode === 'on') return true;
    if (SETTINGS.touchMode === 'off') return false;
    return isCoarsePointer();
  }

  function controlElement(id) {
    return id === 'joystick' ? dom.joyBase : dom.touchEls[id];
  }

  function refreshTouchLayout() {
    if (!dom.touchControls) return;
    dom.touchControls.style.setProperty('--touch-scale', String(SETTINGS.touchScale / 100));
    for (const id of TOUCH_CONTROL_IDS) {
      const el = controlElement(id);
      if (!el) continue;
      const pos = SETTINGS.layout[id] || DEFAULT_LAYOUT[id];
      el.style.left = `${pos.left}%`;
      el.style.bottom = `${pos.bottom}%`;
    }
  }

  function updateTouchVisibility() {
    if (!dom.touchControls) return;
    const wanted = touchWanted();
    document.body.classList.toggle('is-touch', wanted);
    const inBattle = game.state === 'playing' || game.state === 'countdown';
    const settingsOpen = dom.screenSettings ? !dom.screenSettings.hidden : false;
    const show = wanted && (touchState.editing || (inBattle && !settingsOpen));
    if (show !== touchState.visible) {
      touchState.visible = show;
      if (!show) resetTouchInput();
    }
    dom.touchControls.hidden = !show;
  }

  function resetTouchInput() {
    touchState.moveX = 0;
    touchState.moveY = 0;
    touchState.joyPointer = null;
    if (dom.joyKnob) dom.joyKnob.style.transform = 'translate(-50%, -50%)';
    if (dom.joyBase) dom.joyBase.classList.remove('is-active');
    touchState.press.clear();
    for (const id of ['attack', 'heal', 'shield', 'dodge', 'laser', 'orb']) {
      const el = dom.touchEls[id];
      if (el) el.classList.remove('is-pressed');
    }
    input.attackHeld = false;
  }

  function canTouchAct() {
    return game.state === 'playing' && !game.paused && !touchState.editing;
  }

  function updateJoystick(event) {
    if (!dom.joyBase || !dom.joyKnob) return;
    const rect = dom.joyBase.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = event.clientX - cx;
    let dy = event.clientY - cy;
    const travel = rect.width * 0.33;
    const mag = Math.hypot(dx, dy);
    if (mag > travel && mag > 0) {
      dx = (dx / mag) * travel;
      dy = (dy / mag) * travel;
    }
    if (landscapeState.rotated) {
      // #app 被旋转了 90°，把屏幕上的拖动方向换算回游戏内方向
      const vx = dx;
      const vy = dy;
      dx = vy;
      dy = -vx;
    }
    dom.joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    const dead = travel * 0.22;
    if (mag <= dead) {
      touchState.moveX = 0;
      touchState.moveY = 0;
      return;
    }
    const len = Math.max(0.001, Math.hypot(dx, dy));
    const strength = clamp((mag - dead) / Math.max(1, travel - dead), 0, 1);
    touchState.moveX = (dx / len) * strength;
    touchState.moveY = (dy / len) * strength;
  }

  function bindTouchButton(id, onDown, onUp) {
    const el = dom.touchEls[id];
    if (!el) return;
    el.addEventListener('pointerdown', (event) => {
      if (touchState.editing) {
        startControlDrag(id, event);
        return;
      }
      if (!canTouchAct()) return;
      event.preventDefault();
      try { el.setPointerCapture(event.pointerId); } catch (e) { /* 忽略 */ }
      el.classList.add('is-pressed');
      touchState.press.add(id);
      onDown();
    });
    const release = () => {
      if (!touchState.press.has(id)) return;
      touchState.press.delete(id);
      el.classList.remove('is-pressed');
      if (onUp) onUp();
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
  }

  function bindTouchControls() {
    const joy = dom.joyBase;
    if (!joy) return;
    joy.addEventListener('pointerdown', (event) => {
      if (touchState.editing) {
        startControlDrag('joystick', event);
        return;
      }
      if (!canTouchAct()) return;
      event.preventDefault();
      try { joy.setPointerCapture(event.pointerId); } catch (e) { /* 忽略 */ }
      touchState.joyPointer = event.pointerId;
      joy.classList.add('is-active');
      updateJoystick(event);
    });
    joy.addEventListener('pointermove', (event) => {
      if (touchState.joyPointer !== event.pointerId) return;
      event.preventDefault();
      updateJoystick(event);
    });
    const stop = (event) => {
      if (touchState.joyPointer !== event.pointerId) return;
      touchState.joyPointer = null;
      touchState.moveX = 0;
      touchState.moveY = 0;
      joy.classList.remove('is-active');
      if (dom.joyKnob) dom.joyKnob.style.transform = 'translate(-50%, -50%)';
    };
    joy.addEventListener('pointerup', stop);
    joy.addEventListener('pointercancel', stop);

    bindTouchButton('attack', () => {
      input.attackHeld = true;
      input.attackQueued = true;
      Sound.init();
    }, () => {
      input.attackHeld = false;
    });
    bindTouchButton('heal', () => {
      Sound.init();
      requestHeal();
    });
    bindTouchButton('shield', () => {
      Sound.init();
      if (game.player) tryActivateShield(game.player, nowSec());
    });
    bindTouchButton('dodge', () => {
      Sound.init();
      requestDash();
    });
    bindTouchButton('laser', () => {
      Sound.init();
      requestLaser();
    });
    bindTouchButton('orb', () => {
      Sound.init();
      toggleOrbMode();
    });
  }

  function isPortraitViewport() {
    return window.innerHeight > window.innerWidth;
  }

  function updateBattleLandscape() {
    // 触屏设备（粗指针）全程使用横屏界面：竖持时旋转 #app，横持时自然贴合。
    const active = isCoarsePointer();
    const rotated = active && isPortraitViewport();
    const w = rotated ? window.innerHeight : 0;
    const h = rotated ? window.innerWidth : 0;
    if (active === landscapeState.applied
      && rotated === landscapeState.rotated
      && w === landscapeState.w
      && h === landscapeState.h) {
      return;
    }
    const wasRotated = landscapeState.rotated;
    landscapeState.applied = active;
    landscapeState.rotated = rotated;
    landscapeState.w = w;
    landscapeState.h = h;
    document.documentElement.classList.toggle('battle-landscape', active);
    document.documentElement.classList.toggle('battle-landscape-rotated', rotated);
    document.documentElement.classList.toggle('ui-landscape', active);
    if (dom.app) {
      dom.app.style.width = rotated ? `${w}px` : '';
      dom.app.style.height = rotated ? `${h}px` : '';
    }
    resizeCanvas();
    if (rotated && !wasRotated && !landscapeHintShown) {
      landscapeHintShown = true;
      showToast('横屏模式 · 请横持手机');
    }
  }

  function enterBattleLandscape() {
    updateBattleLandscape();
  }

  function exitBattleLandscape() {
    updateBattleLandscape();
  }

  function syncTouchHud(p) {
    if (!dom.touchEls) return;
    const cds = dom.touchCds;
    if (cds.attack) cds.attack.textContent = `连斩 ${clamp((p.attackChain || 0) + 1, 1, 3)}/3`;
    const copy = (target, source) => {
      if (target && source) target.textContent = source.textContent;
    };
    copy(cds.heal, dom.healCd);
    copy(cds.shield, dom.shieldState);
    copy(cds.dodge, dom.dashCd);
    const mark = (id, chip, activeClass = 'is-active', coolingClass = 'is-cooling') => {
      const el = dom.touchEls[id];
      if (!el) return;
      el.classList.toggle(activeClass, !!(chip && chip.classList.contains(activeClass)));
      el.classList.toggle(coolingClass, !!(chip && chip.classList.contains(coolingClass)));
    };
    mark('heal', dom.healChip);
    mark('shield', dom.shieldChip);
    mark('dodge', dom.dashChip);
    const orbStage = isOrbStage();
    if (dom.touchEls.laser) dom.touchEls.laser.classList.toggle('is-disabled', !orbStage);
    if (cds.laser) {
      cds.laser.textContent = orbStage ? (dom.laserState ? dom.laserState.textContent : '0/3') : '—';
    }
    mark('laser', dom.laserChip);
    if (dom.touchEls.orb) {
      const orb = p.orb;
      dom.touchEls.orb.classList.toggle('is-disabled', !orbStage);
      dom.touchEls.orb.classList.toggle('is-active', !!(orbStage && orb && !orb.dead && orb.mode === 1));
      if (cds.orb) {
        cds.orb.textContent = !orbStage
          ? '—'
          : !orb || orb.dead
            ? '复活中'
            : orb.mode === 1
              ? '充能'
              : '攻击';
      }
    }
  }

  function startControlDrag(id, event) {
    const el = controlElement(id);
    if (!el) return;
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const startLeft = SETTINGS.layout[id].left;
    const startBottom = SETTINGS.layout[id].bottom;
    el.classList.add('is-dragging');
    try { el.setPointerCapture(event.pointerId); } catch (e) { /* 忽略 */ }
    const move = (ev) => {
      const dLeft = ((ev.clientX - startX) / Math.max(1, window.innerWidth)) * 100;
      const dBottom = ((ev.clientY - startY) / Math.max(1, window.innerHeight)) * 100;
      SETTINGS.layout[id].left = clamp(startLeft + dLeft, 4, 96);
      SETTINGS.layout[id].bottom = clamp(startBottom - dBottom, 2, 96);
      el.style.left = `${SETTINGS.layout[id].left}%`;
      el.style.bottom = `${SETTINGS.layout[id].bottom}%`;
    };
    const done = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', done);
      el.removeEventListener('pointercancel', done);
      el.classList.remove('is-dragging');
      saveSettings();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', done);
    el.addEventListener('pointercancel', done);
  }

  function renderKeymap() {
    if (!dom.keymapList) return;
    dom.keymapList.innerHTML = ACTION_ORDER.map((action) => {
      const meta = ACTION_META[action];
      return `<div class="keymap-row">`
        + `<span class="keymap-row__name">${meta.name}<span class="keymap-row__tag">${meta.tag}</span></span>`
        + `<button type="button" class="keymap-key" data-action="${action}">${keyDisplay(SETTINGS.keys[action])}</button>`
        + `</div>`;
    }).join('');
    for (const btn of dom.keymapList.querySelectorAll('.keymap-key')) {
      btn.addEventListener('click', () => beginKeyCapture(btn.dataset.action, btn));
    }
  }

  function setSegActive(container, value) {
    if (!container) return;
    for (const btn of container.querySelectorAll('.seg-btn')) {
      btn.classList.toggle('is-active', btn.dataset.value === value);
    }
  }

  function refreshSettingsUI() {
    if (dom.volumeRange) dom.volumeRange.value = String(Math.round(SETTINGS.volume * 100));
    if (dom.volumeValue) dom.volumeValue.textContent = `${Math.round(SETTINGS.volume * 100)}%`;
    if (dom.muteToggle) dom.muteToggle.setAttribute('aria-checked', SETTINGS.muted ? 'true' : 'false');
    if (dom.effectsRange) dom.effectsRange.value = String(Math.round(SETTINGS.effects));
    if (dom.effectsValue) dom.effectsValue.textContent = `${Math.round(SETTINGS.effects)}%`;
    if (dom.shakeToggle) dom.shakeToggle.setAttribute('aria-checked', SETTINGS.shake ? 'true' : 'false');
    if (dom.touchScaleRange) dom.touchScaleRange.value = String(Math.round(SETTINGS.touchScale));
    if (dom.touchScaleValue) dom.touchScaleValue.textContent = `${Math.round(SETTINGS.touchScale)}%`;
    setSegActive(dom.qualitySeg, SETTINGS.quality);
    setSegActive(dom.touchModeSeg, SETTINGS.touchMode);
    setSegActive(dom.difficultySeg, SETTINGS.difficulty);
    if (dom.difficultyDesc) {
      const meta = DIFFICULTY_META[SETTINGS.difficulty] || DIFFICULTY_META.hell;
      dom.difficultyDesc.textContent = meta.desc;
    }
    renderKeymap();
    refreshTouchLayout();
  }

  function beginKeyCapture(action, btn) {
    keyCaptureAction = action;
    keyCaptureAt = performance.now();
    for (const other of dom.keymapList.querySelectorAll('.keymap-key')) {
      other.classList.remove('is-capturing');
    }
    if (btn) {
      btn.classList.add('is-capturing');
      btn.textContent = '请按新按键…';
    }
    if (dom.keymapHint) {
      dom.keymapHint.textContent = `正在更换「${ACTION_META[action].name}」：按下新按键，Esc 取消。`;
    }
  }

  function assignKeyBinding(action, code) {
    const normalized = normalizeKeyCode(code);
    const keyboardOnly = action === 'up' || action === 'down' || action === 'left' || action === 'right' || action === 'run';
    if (keyboardOnly && normalized.startsWith('Mouse')) {
      return '移动与奔跑只能绑定键盘按键。';
    }
    for (const other of ACTION_ORDER) {
      if (other !== action && SETTINGS.keys[other] === normalized) {
        return `「${keyDisplay(normalized)}」已绑定给「${ACTION_META[other].name}」，请换一个按键。`;
      }
    }
    SETTINGS.keys[action] = normalized;
    saveSettings();
    return null;
  }

  function endKeyCapture(message) {
    keyCaptureAction = null;
    renderKeymap();
    if (dom.keymapHint) {
      dom.keymapHint.textContent = message
        || '点击右侧按键标签后按下新按键即可更换（支持鼠标左键/右键），按 Esc 取消。';
    }
  }

  function enterLayoutEdit() {
    touchState.editing = true;
    refreshTouchLayout();
    if (dom.touchControls) {
      dom.touchControls.classList.add('is-editing');
      dom.touchControls.hidden = false;
    }
    if (dom.layoutBar) dom.layoutBar.hidden = false;
    if (dom.screenSettings) dom.screenSettings.hidden = true;
    updateTouchVisibility();
  }

  function exitLayoutEdit() {
    touchState.editing = false;
    if (dom.touchControls) dom.touchControls.classList.remove('is-editing');
    if (dom.layoutBar) dom.layoutBar.hidden = true;
    saveSettings();
    updateTouchVisibility();
    if (dom.screenSettings) {
      dom.screenSettings.hidden = false;
      refreshSettingsUI();
    }
  }

  function openSettings() {
    if (!dom.screenSettings) return;
    if (!dom.screenSettings.hidden) return;
    refreshSettingsUI();
    const inBattle = game.state === 'playing' || game.state === 'countdown';
    if (inBattle && !game.paused) {
      game.paused = true;
      game.pausedBySettings = true;
      input.keys.clear();
      input.attackHeld = false;
      input.attackQueued = false;
      resetTouchInput();
      dom.settingsKicker.textContent = 'PAUSED · 对局已暂停';
      dom.settingsPauseNote.textContent = '对局已暂停：计时、体力与冷却都不会流逝，关闭设置后继续。';
    } else {
      dom.settingsKicker.textContent = 'PAUSE & OPTIONS';
      dom.settingsPauseNote.textContent = '对局中打开设置会自动暂停，关闭后从暂停处继续。';
    }
    dom.screenSettings.hidden = false;
  }

  function closeSettings() {
    if (!dom.screenSettings || dom.screenSettings.hidden) return;
    dom.screenSettings.hidden = true;
    if (game.pausedBySettings) {
      game.paused = false;
      game.pausedBySettings = false;
    }
    if (keyCaptureAction) endKeyCapture();
  }

  // 切换难度：立即保存，并把闯关进度清回第 1 关；对局中切换则先退出对局。
  function setDifficulty(value) {
    const next = DIFFICULTY_ORDER.includes(value) ? value : 'hell';
    if (SETTINGS.difficulty === next) {
      refreshSettingsUI();
      return;
    }
    SETTINGS.difficulty = next;
    saveSettings();
    const inBattle = game.state === 'playing' || game.state === 'countdown'
      || game.state === 'ending' || game.state === 'result';
    closeSettings();
    resetCampaign();
    game.stage = profile.stage;
    game.pendingStage = profile.stage;
    if (inBattle) goHome();
    renderStart();
    refreshSettingsUI();
    const meta = DIFFICULTY_META[next] || DIFFICULTY_META.hell;
    showToast(`难度已切换为「${meta.name}」 · 闯关进度已重置，从第 1 关重新开始`, 'warn');
    Sound.ui();
  }

  function bindSettingsEvents() {
    const openers = [dom.btnSettings, dom.btnHudSettings];
    for (const el of openers) {
      if (!el) continue;
      el.addEventListener('click', () => {
        Sound.init();
        Sound.ui();
        openSettings();
      });
    }
    if (dom.btnSettingsClose) dom.btnSettingsClose.addEventListener('click', closeSettings);
    if (dom.btnSettingsDone) dom.btnSettingsDone.addEventListener('click', closeSettings);
    if (dom.screenSettings) {
      dom.screenSettings.addEventListener('click', (e) => {
        if (e.target === dom.screenSettings) closeSettings();
      });
    }

    if (dom.settingsTabs) {
      dom.settingsTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.settings-tab');
        if (!tab) return;
        for (const item of dom.settingsTabs.querySelectorAll('.settings-tab')) {
          item.classList.toggle('is-active', item === tab);
        }
        for (const pane of dom.screenSettings.querySelectorAll('.settings-pane')) {
          pane.classList.toggle('is-active', pane.dataset.pane === tab.dataset.tab);
        }
      });
    }

    if (dom.volumeRange) {
      dom.volumeRange.addEventListener('input', () => {
        SETTINGS.volume = clamp(Number(dom.volumeRange.value) / 100, 0, 1);
        if (SETTINGS.volume > 0) SETTINGS.muted = false;
        applyVolume();
        saveSettings();
        refreshSettingsUI();
        Sound.ui();
      });
    }

    if (dom.muteToggle) {
      dom.muteToggle.addEventListener('click', () => {
        SETTINGS.muted = !SETTINGS.muted;
        applyVolume();
        saveSettings();
        refreshSettingsUI();
        if (!SETTINGS.muted) Sound.ui();
      });
    }

    if (dom.effectsRange) {
      dom.effectsRange.addEventListener('input', () => {
        SETTINGS.effects = clamp(Number(dom.effectsRange.value), 0, 100);
        saveSettings();
        refreshSettingsUI();
      });
    }

    if (dom.shakeToggle) {
      dom.shakeToggle.addEventListener('click', () => {
        SETTINGS.shake = !SETTINGS.shake;
        saveSettings();
        refreshSettingsUI();
        Sound.ui();
      });
    }

    if (dom.touchScaleRange) {
      dom.touchScaleRange.addEventListener('input', () => {
        SETTINGS.touchScale = clamp(Number(dom.touchScaleRange.value), 80, 140);
        saveSettings();
        refreshSettingsUI();
      });
    }

    const segHandler = (container, onPick) => {
      if (!container) return;
      container.addEventListener('click', (e) => {
        const btn = e.target.closest('.seg-btn');
        if (!btn || !container.contains(btn)) return;
        onPick(btn.dataset.value);
      });
    };

    segHandler(dom.qualitySeg, (value) => {
      SETTINGS.quality = value === 'low' || value === 'medium' ? value : 'high';
      saveSettings();
      refreshSettingsUI();
      resizeCanvas();
      Sound.ui();
    });

    segHandler(dom.touchModeSeg, (value) => {
      SETTINGS.touchMode = value === 'on' || value === 'off' ? value : 'auto';
      saveSettings();
      refreshSettingsUI();
      updateTouchVisibility();
      updateBattleLandscape();
      Sound.ui();
    });

    segHandler(dom.difficultySeg, (value) => setDifficulty(value));

    if (dom.btnEditLayout) {
      dom.btnEditLayout.addEventListener('click', () => {
        if (!touchWanted()) {
          SETTINGS.touchMode = 'on';
          saveSettings();
          refreshSettingsUI();
        }
        enterLayoutEdit();
        Sound.ui();
      });
    }

    if (dom.btnLayoutDone) {
      dom.btnLayoutDone.addEventListener('click', () => {
        exitLayoutEdit();
        Sound.ui();
      });
    }

    if (dom.btnResetLayout) {
      dom.btnResetLayout.addEventListener('click', () => {
        SETTINGS.layout = cloneSettings(DEFAULT_LAYOUT);
        saveSettings();
        refreshTouchLayout();
        Sound.ui();
      });
    }

    if (dom.btnResetKeys) {
      dom.btnResetKeys.addEventListener('click', () => {
        SETTINGS.keys = cloneSettings(DEFAULT_SETTINGS.keys);
        saveSettings();
        refreshSettingsUI();
        Sound.ui();
      });
    }

    if (dom.btnTestSound) {
      dom.btnTestSound.addEventListener('click', () => {
        Sound.init();
        Sound.ui();
        setTimeout(() => Sound.hit(), 140);
      });
    }

    window.addEventListener('keydown', (e) => {
      if (!keyCaptureAction) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        endKeyCapture();
        return;
      }
      const action = keyCaptureAction;
      const failure = assignKeyBinding(action, e.code);
      endKeyCapture(failure || `「${ACTION_META[action].name}」已改为 ${keyDisplay(e.code)}。`);
    }, true);

    window.addEventListener('pointerdown', (e) => {
      if (!keyCaptureAction) return;
      if (performance.now() - keyCaptureAt < 160) return;
      if (e.target && typeof e.target.closest === 'function' && !e.target.closest('.keymap-key')) {
        endKeyCapture();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.pointerType !== 'mouse') {
        endKeyCapture();
        return;
      }
      const action = keyCaptureAction;
      const code = `Mouse${e.button}`;
      const failure = assignKeyBinding(action, code);
      endKeyCapture(failure || `「${ACTION_META[action].name}」已改为 ${keyDisplay(code)}。`);
    }, true);
  }

  function initSettings() {
    applyVolume();
    refreshTouchLayout();
    renderKeymap();
    if (dom.screenSettings) dom.screenSettings.hidden = true;
    if (dom.layoutBar) dom.layoutBar.hidden = true;
  }

  function makeFighter(opts) {
    return {
      kind: opts.isPlayer ? 'player' : 'enemy',
      isPlayer: !!opts.isPlayer,
      name: opts.name,
      rating: opts.rating,
      x: opts.x,
      y: opts.y,
      facing: opts.facing || 0,
      radius: CFG.PLAYER.radius,
      maxHp: CFG.PLAYER.maxHp,
      hp: CFG.PLAYER.maxHp,
      stamina: CFG.PLAYER.maxStamina,
      maxStamina: CFG.PLAYER.maxStamina,
      dead: false,
      deathAt: 0,
      shieldActive: false,
      shieldUntil: 0,
      shieldReadyAt: 0,
      sprintLockUntil: 0,
      stunUntil: 0,
      invulnUntil: 0,
      attackChain: 0,
      attackReadyAt: 0,
      chainExpireAt: 0,
      comboLockUntil: 0,
      comboDisplayUntil: 0,
      attackAnimStart: 0,
      attackAnimUntil: 0,
      attackAnimStep: -1,
      healActive: false,
      healStart: 0,
      healEnd: 0,
      healCdUntil: 0,
      healTickAcc: 0,
      hitFlashUntil: 0,
      laserCharge: 0,
      laserCharges: 0,
      laserBeamUntil: 0,
      laserBeamAngle: 0,
      laserBeamHits: null,
      orb: null,
      lastDashAt: -999,
      ai: null,
      hurtAt: 0
    };
  }

  function makeOpponent() {
    const used = new Set([profile.name]);
    const candidates = OPPONENT_NAMES.filter((n) => !used.has(n));
    const name = candidates[Math.floor(Math.random() * candidates.length)] || '无名挑战者';
    const variance = Math.round(rand(-38, 44));
    const rating = Math.max(0, profile.rating + variance);
    return { name, rating };
  }

  const isMazeMap = () => game.map === 'maze' && !!game.maze;
  const isOrbStage = () => game.stage === 3 || game.stage === 4;

  function makeOrb(owner) {
    const side = owner.isPlayer ? -1 : 1;
    let ox = owner.x + side * 1.2;
    let oy = owner.y - 0.25;
    if (game.map === 'maze' && game.maze) {
      // 第四关（迷宫）出生即保证小球落在自身视野半径内的开阔处：
      // 优先放在朝向前方，被墙挡住就换方向 / 贴近角色，避免小球卡在墙里“看不见”。
      const dirs = [
        owner.facing,
        owner.facing + 0.7,
        owner.facing - 0.7,
        owner.facing + 1.5,
        owner.facing - 1.5,
        owner.facing + Math.PI
      ];
      const dists = [1.15, 0.85, 0.55];
      let placed = false;
      for (const d of dists) {
        for (const a of dirs) {
          const px = owner.x + Math.cos(a) * d;
          const py = owner.y + Math.sin(a) * d;
          if (!mazePointBlocked(px, py, CFG.ORB.radius * 0.6)) {
            ox = px;
            oy = py;
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
      if (!placed) {
        ox = owner.x;
        oy = owner.y;
      }
    }
    return {
      kind: 'orb',
      owner,
      isPlayer: owner.isPlayer,
      x: ox,
      y: oy,
      radius: CFG.ORB.radius,
      maxHp: CFG.ORB.maxHp,
      hp: CFG.ORB.maxHp,
      dead: false,
      mode: 2,
      angle: owner.isPlayer ? Math.PI : 0,
      attackReadyAt: 0.6,
      nextModeAt: 1.4,
      reviveAt: 0,
      hitFlashUntil: 0,
      invulnUntil: 0
    };
  }

  function reviveOrb(orb, now) {
    const owner = orb.owner;
    if (!orb || !owner || owner.dead) return;
    orb.dead = false;
    orb.hp = orb.maxHp;
    orb.mode = 2;
    orb.x = owner.x + Math.cos(owner.facing + Math.PI) * 1.15;
    orb.y = owner.y + Math.sin(owner.facing + Math.PI) * 1.15;
    orb.attackReadyAt = now + 0.6;
    orb.nextModeAt = game.time + 1.4;
    orb.reviveAt = 0;
    orb.hitFlashUntil = 0;
    addEffect({ type: 'orbDash', x: orb.x, y: orb.y, dur: 0.3, color: orb.isPlayer ? '#7cecff' : '#ff8f9d' });
    showToast(orb.isPlayer ? '己方小球已复活' : '敌方小球已复活', orb.isPlayer ? 'normal' : 'warn');
    Sound.ui();
  }

  function addLaserCharge(fighter, amount) {
    if (!fighter || fighter.dead) return;
    if (fighter.laserCharges >= CFG.LASER.maxCharges) {
      fighter.laserCharge = 0;
      return;
    }
    fighter.laserCharge += amount;
    while (fighter.laserCharge >= CFG.LASER.chargeMax && fighter.laserCharges < CFG.LASER.maxCharges) {
      fighter.laserCharge -= CFG.LASER.chargeMax;
      fighter.laserCharges += 1;
      addFloater(fighter.x, fighter.y - 1.9, `激光 +1 · ${fighter.laserCharges}/3`, '#8beaff', 11);
      Sound.laserCharge();
    }
    if (fighter.laserCharges >= CFG.LASER.maxCharges) fighter.laserCharge = 0;
  }

  function drainLaserCharge(fighter, amount) {
    if (!fighter || fighter.dead) return;
    fighter.laserCharge = Math.max(0, fighter.laserCharge - amount);
  }

  function tryFireLaser(fighter, now) {
    if (!isOrbStage() || !fighter || fighter.dead || game.state !== 'playing') return false;
    if (now < fighter.stunUntil || fighter.laserCharges <= 0 || now < fighter.laserBeamUntil) return false;
    fighter.laserCharges -= 1;
    fighter.laserBeamUntil = now + CFG.LASER.duration;
    fighter.laserBeamAngle = fighter.facing;
    fighter.laserBeamHits = new Set();
    addEffect({ type: 'laserCast', x: fighter.x, y: fighter.y, angle: fighter.facing, dur: 0.3 });
    Sound.laser();
    return true;
  }

  function requestLaser() {
    if (game.state !== 'playing' || !game.player) return;
    if (!isOrbStage()) {
      showToast('激光束仅在第 3 / 4 关可用', 'warn');
      return;
    }
    if (!tryFireLaser(game.player, nowSec())) {
      if (game.player.laserCharges <= 0) showToast('激光充能不足', 'warn');
    }
  }

  function toggleOrbMode() {
    const p = game.player;
    if (game.state !== 'playing' || !p || !p.orb || p.orb.dead) return;
    if (!isOrbStage()) {
      showToast('远攻小球仅在第 3 / 4 关可用', 'warn');
      return;
    }
    p.orb.mode = p.orb.mode === 1 ? 2 : 1;
    showToast(p.orb.mode === 1 ? '小球模式 1 · 为自身充能' : '小球模式 2 · 随机攻击敌方/怪物', 'normal');
    Sound.ui();
  }

  function orbTargets(orb) {
    const foe = orb.owner.isPlayer ? game.enemy : game.player;
    const out = [];
    if (foe && !foe.dead && dist(orb, foe) <= CFG.ORB.attackRange) out.push(foe);
    for (const m of game.monsters) {
      if (!m.dead && dist(orb, m) <= CFG.ORB.attackRange) out.push(m);
    }
    return out;
  }

  function fireOrbShot(orb, target, now) {
    if (!orb || orb.dead || !target || target.dead) return false;
    orb.attackReadyAt = now + CFG.ORB.attackCooldown;
    const color = orb.isPlayer ? '#7cecff' : '#ff8f9d';
    game.orbShots.push({
      kind: 'orbShot',
      x: orb.x,
      y: orb.y,
      target,
      owner: orb.owner,
      orb,
      mode: orb.mode,
      speed: CFG.ORB.shotSpeed,
      dead: false,
      expireAt: now + 3.2,
      color
    });
    addEffect({ type: 'orbMuzzle', x: orb.x, y: orb.y, dur: 0.16, color });
    Sound.orb();
    return true;
  }

  function updateOrbs(dt, now) {
    if (!isOrbStage()) return;
    for (const orb of game.orbs) {
      if (!orb) continue;
      if (orb.dead) {
        if (orb.reviveAt > 0 && now >= orb.reviveAt) reviveOrb(orb, now);
        continue;
      }
      const owner = orb.owner;
      if (!owner || owner.dead) continue;

      if (!orb.isPlayer && game.time >= orb.nextModeAt) {
        const foe = owner.isPlayer ? game.enemy : game.player;
        const nearbyMonsters = game.monsters.filter((m) => !m.dead && dist(owner, m) < 7.5).length;
        let mode = 1;
        if (owner.laserCharges >= CFG.LASER.maxCharges) mode = 2;
        else if (owner.laserCharges < 1) mode = 1;
        else if (foe && foe.hp <= foe.maxHp * 0.38) mode = 2;
        else if (nearbyMonsters > 0 && owner.hp > 58) mode = 2;
        else mode = Math.random() < 0.45 ? 1 : 2;
        orb.mode = mode;
        orb.nextModeAt = now + 1.4 + Math.random() * 1.2;
      }

      const oldDx = orb.x - owner.x;
      const oldDy = orb.y - owner.y;
      const oldLen = Math.hypot(oldDx, oldDy);
      let baseX = oldLen > 0.01 ? oldDx / oldLen : Math.cos(owner.facing + Math.PI);
      let baseY = oldLen > 0.01 ? oldDy / oldLen : Math.sin(owner.facing + Math.PI);

      let tx = owner.x + baseX * CFG.ORB.orbit;
      let ty = owner.y + baseY * CFG.ORB.orbit;
      let pushX = 0;
      let pushY = 0;
      const threats = [game.player, game.enemy, ...game.monsters];
      for (const t of threats) {
        if (!t || t.dead || t === owner) continue;
        const d = dist(orb, t);
        if (d < 4.4 && d > 0.001) {
          const k = (4.4 - d) / 4.4;
          pushX += ((orb.x - t.x) / d) * k * 2.4;
          pushY += ((orb.y - t.y) / d) * k * 2.4;
        }
      }
      tx += pushX;
      ty += pushY;

      if (now - owner.lastDashAt < 0.3 && Math.hypot(orb.x - owner.x, orb.y - owner.y) > CFG.ORB.tether) {
        orb.x = owner.x + Math.cos(owner.facing) * 1.15;
        orb.y = owner.y + Math.sin(owner.facing) * 1.15;
        addEffect({ type: 'orbDash', x: orb.x, y: orb.y, dur: 0.28, color: orb.isPlayer ? '#7cecff' : '#ff8f9d' });
      }

      const desired = normVec(tx - orb.x, ty - orb.y);
      if (desired.l > 0.001) {
        const step = Math.min(desired.l, CFG.ORB.speed * dt);
        orb.x += desired.x * step;
        orb.y += desired.y * step;
      }
      const od = Math.hypot(orb.x - owner.x, orb.y - owner.y);
      if (od > CFG.ORB.tether) {
        const k = CFG.ORB.tether / od;
        orb.x = owner.x + (orb.x - owner.x) * k;
        orb.y = owner.y + (orb.y - owner.y) * k;
      }
      // 迷宫关（第四关）不能套用竞技场圆形边界，否则小球会被拉回竞技场边缘、离开角色视野；
      // 迷宫地图改用墙体碰撞解算，保证小球始终贴着角色、在视野内。
      if (isMazeMap()) mazeResolveEntity(orb);
      else clampToArena(orb);

      if (now >= orb.attackReadyAt) {
        let target = null;
        if (orb.mode === 1) {
          target = owner;
        } else {
          const options = orbTargets(orb);
          if (options.length) target = options[Math.floor(Math.random() * options.length)];
        }
        if (target) fireOrbShot(orb, target, now);
      }
    }
  }

  function updateOrbShots(dt, now) {
    for (const shot of game.orbShots) {
      if (shot.dead) continue;
      const target = shot.target;
      if (!target || target.dead || now > shot.expireAt) {
        shot.dead = true;
        continue;
      }
      const dx = target.x - shot.x;
      const dy = target.y - shot.y;
      const d = Math.hypot(dx, dy);
      const step = shot.speed * dt;
      if (d <= target.radius + 0.12 + step) {
        shot.dead = true;
        if (shot.mode === 1) {
          addLaserCharge(shot.owner, CFG.ORB.selfCharge);
          addFloater(target.x, target.y - 1.5, `+${CFG.ORB.selfCharge}% 充能`, '#8beaff', 11);
          addEffect({ type: 'orbCharge', x: target.x, y: target.y, dur: 0.32 });
        } else if (target.kind === 'player' || target.kind === 'enemy') {
          const hitResult = applyDamage(target, CFG.ORB.enemyDamage, shot.owner, { sourcePos: { x: shot.x, y: shot.y } }, now);
          if (hitResult === 'hit') {
            drainLaserCharge(target, CFG.ORB.enemyChargeLoss);
            addFloater(target.x, target.y - 1.75, `-${CFG.ORB.enemyChargeLoss}% 激光`, '#ffb0b8', 10);
            addEffect({ type: 'orbHit', x: target.x, y: target.y, dur: 0.32, color: '#ff8f9d' });
          }
        } else {
          const hitResult = applyDamage(target, CFG.ORB.monsterDamage, shot.owner, { sourcePos: { x: shot.x, y: shot.y } }, now);
          if (hitResult === 'hit') {
            addLaserCharge(shot.owner, CFG.ORB.monsterCharge);
            addFloater(target.x, target.y - 1.35, `+${CFG.ORB.monsterCharge}% 充能`, '#8beaff', 10);
            addEffect({ type: 'orbHit', x: target.x, y: target.y, dur: 0.32, color: '#ffd58e' });
          }
        }
        checkMatchEnd(now);
      } else {
        shot.x += (dx / d) * step;
        shot.y += (dy / d) * step;
      }
    }
    game.orbShots = game.orbShots.filter((s) => !s.dead);
  }

  function segmentDistance(px, py, ax, ay, bx, by) {
    const abx = bx - ax;
    const aby = by - ay;
    const l2 = abx * abx + aby * aby;
    if (l2 <= 1e-8) return Math.hypot(px - ax, py - ay);
    let t = ((px - ax) * abx + (py - ay) * aby) / l2;
    t = clamp(t, 0, 1);
    return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
  }

  function updateLaserBeams(dt, now) {
    for (const f of [game.player, game.enemy]) {
      if (!f || f.dead || f.laserBeamUntil <= now) continue;
      const other = f === game.player ? game.enemy : game.player;
      const targets = [];
      if (other && !other.dead) targets.push(other);
      if (other && other.orb && !other.orb.dead) targets.push(other.orb);
      for (const m of game.monsters) if (!m.dead) targets.push(m);
      const x2 = f.x + Math.cos(f.laserBeamAngle) * CFG.LASER.length;
      const y2 = f.y + Math.sin(f.laserBeamAngle) * CFG.LASER.length;
      if (!f.laserBeamHits) f.laserBeamHits = new Set();
      for (const t of targets) {
        if (f.laserBeamHits.has(t)) continue;
        if (segmentDistance(t.x, t.y, f.x, f.y, x2, y2) > t.radius + CFG.LASER.width * 0.5 + 0.08) continue;
        f.laserBeamHits.add(t);
        applyDamage(t, CFG.LASER.damage, f, { sourcePos: { x: f.x, y: f.y } }, now);
        addEffect({ type: 'laserHit', x: t.x, y: t.y, dur: 0.3, color: f.isPlayer ? '#7cecff' : '#ff8f9d' });
        checkMatchEnd(now);
      }
    }
  }

  function mazeCellCenter(c, r) {
    const m = game.maze;
    return {
      x: -m.half + m.cell * (c + 0.5),
      y: -m.half + m.cell * (r + 0.5)
    };
  }

  function mazeCellAt(x, y) {
    const m = game.maze;
    return {
      c: clamp(Math.floor((x + m.half) / m.cell), 0, m.cells - 1),
      r: clamp(Math.floor((y + m.half) / m.cell), 0, m.cells - 1)
    };
  }

  function createMaze() {
    const n = CFG.MAZE.cells;
    const cell = CFG.MAZE.cell;
    const half = CFG.MAZE.half;
    const thick = CFG.MAZE.wallThick;

    // vWalls[r][c]：格子 (c,r) 左侧的竖墙；hWalls[r][c]：上方横墙。
    const vWalls = Array.from({ length: n }, () => Array(n + 1).fill(true));
    const hWalls = Array.from({ length: n + 1 }, () => Array(n).fill(true));
    const visited = Array.from({ length: n }, () => Array(n).fill(false));
    const startC = 1;
    const startR = 1;
    const stack = [{ c: startC, r: startR }];
    visited[startR][startC] = true;

    while (stack.length) {
      const cur = stack[stack.length - 1];
      const options = [];
      if (cur.c > 0 && !visited[cur.r][cur.c - 1]) options.push({ c: cur.c - 1, r: cur.r, dir: 'left' });
      if (cur.c < n - 1 && !visited[cur.r][cur.c + 1]) options.push({ c: cur.c + 1, r: cur.r, dir: 'right' });
      if (cur.r > 0 && !visited[cur.r - 1][cur.c]) options.push({ c: cur.c, r: cur.r - 1, dir: 'up' });
      if (cur.r < n - 1 && !visited[cur.r + 1][cur.c]) options.push({ c: cur.c, r: cur.r + 1, dir: 'down' });
      if (!options.length) {
        stack.pop();
        continue;
      }
      const next = options[Math.floor(Math.random() * options.length)];
      if (next.dir === 'left') vWalls[cur.r][cur.c] = false;
      else if (next.dir === 'right') vWalls[cur.r][cur.c + 1] = false;
      else if (next.dir === 'up') hWalls[cur.r][cur.c] = false;
      else hWalls[cur.r + 1][cur.c] = false;
      visited[next.r][next.c] = true;
      stack.push({ c: next.c, r: next.r });
    }

    // 少量“编织”开口，减少死胡同，让近战追击和绕后更有空间。
    for (let r = 0; r < n; r++) {
      for (let c = 1; c < n; c++) {
        if (vWalls[r][c] && Math.random() < 0.14) vWalls[r][c] = false;
      }
    }
    for (let r = 1; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (hWalls[r][c] && Math.random() < 0.14) hWalls[r][c] = false;
      }
    }

    // 出生点布局：第 2 关双方只隔 1 面墙，第 4 关双方隔 3 面墙。
    // 双方出生在同一行的相邻格，把中间的竖向边界强制为实墙；随后修复连通性。
    const spawnRow = 1;
    const spawnGap = isOrbStage() ? 3 : 1;
    const playerCol = 1;
    const enemyCol = playerCol + spawnGap;
    const forcedSpawnWalls = new Set();
    for (let c = playerCol + 1; c <= enemyCol; c++) {
      vWalls[spawnRow][c] = true;
      forcedSpawnWalls.add(`v:${spawnRow}:${c}`);
    }
    const mazeReach = () => {
      const seen = Array.from({ length: n }, () => Array(n).fill(false));
      const queue = [[0, 0]];
      seen[0][0] = true;
      for (let qi = 0; qi < queue.length; qi++) {
        const [c, r] = queue[qi];
        const visit = (nc, nr) => {
          if (!seen[nr][nc]) {
            seen[nr][nc] = true;
            queue.push([nc, nr]);
          }
        };
        if (c > 0 && !vWalls[r][c]) visit(c - 1, r);
        if (c < n - 1 && !vWalls[r][c + 1]) visit(c + 1, r);
        if (r > 0 && !hWalls[r][c]) visit(c, r - 1);
        if (r < n - 1 && !hWalls[r + 1][c]) visit(c, r + 1);
      }
      return { seen, count: queue.length };
    };
    let reach = mazeReach();
    let repairGuard = 0;
    while (reach.count < n * n && repairGuard++ < 400) {
      const openings = [];
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (!reach.seen[r][c]) continue;
          if (c < n - 1 && !reach.seen[r][c + 1] && vWalls[r][c + 1] && !forcedSpawnWalls.has(`v:${r}:${c + 1}`)) {
            openings.push({ type: 'v', r, c: c + 1 });
          }
          if (r < n - 1 && !reach.seen[r + 1][c] && hWalls[r + 1][c]) {
            openings.push({ type: 'h', r: r + 1, c });
          }
        }
      }
      if (!openings.length) break;
      const pick = openings[Math.floor(Math.random() * openings.length)];
      if (pick.type === 'v') vWalls[pick.r][pick.c] = false;
      else hWalls[pick.r][pick.c] = false;
      reach = mazeReach();
    }

    const walls = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c <= n; c++) {
        if (!vWalls[r][c]) continue;
        walls.push({
          x: -half + c * cell - thick / 2,
          y: -half + r * cell,
          w: thick,
          h: cell
        });
      }
    }
    for (let r = 0; r <= n; r++) {
      for (let c = 0; c < n; c++) {
        if (!hWalls[r][c]) continue;
        walls.push({
          x: -half + c * cell,
          y: -half + r * cell - thick / 2,
          w: cell,
          h: thick
        });
      }
    }

    const playerStart = mazeCellCenterFor(half, cell, playerCol, spawnRow);
    const enemyStart = mazeCellCenterFor(half, cell, enemyCol, spawnRow);

    const candidates = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if ((c === playerCol && r === spawnRow) || (c === enemyCol && r === spawnRow)) continue;
        const dPlayer = Math.abs(c - playerCol) + Math.abs(r - spawnRow);
        const dEnemy = Math.abs(c - enemyCol) + Math.abs(r - spawnRow);
        if (dPlayer >= 7 && dEnemy >= 7) candidates.push({ c, r });
      }
    }
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const spawns = [];
    for (const candidate of candidates) {
      if (spawns.length >= CFG.MAZE.spawnPoints) break;
      if (spawns.some((s) => Math.abs(s.c - candidate.c) + Math.abs(s.r - candidate.r) < 3)) continue;
      const center = mazeCellCenterFor(half, cell, candidate.c, candidate.r);
      spawns.push({ ...center, c: candidate.c, r: candidate.r });
    }
    while (spawns.length < CFG.MAZE.spawnPoints) {
      const c = Math.floor(Math.random() * n);
      const r = Math.floor(Math.random() * n);
      if ((c === playerCol && r === spawnRow) || (c === enemyCol && r === spawnRow)) continue;
      const center = mazeCellCenterFor(half, cell, c, r);
      if (spawns.some((s) => Math.hypot(s.x - center.x, s.y - center.y) < 8)) continue;
      spawns.push({ ...center, c, r });
    }

    return {
      size: CFG.MAZE.size,
      cells: n,
      cell,
      half,
      thick,
      visionRadius: CFG.MAZE.visionRadius,
      vWalls,
      hWalls,
      walls,
      playerStart,
      enemyStart,
      spawns
    };
  }

  function mazeCellCenterFor(half, cell, c, r) {
    return {
      x: -half + cell * (c + 0.5),
      y: -half + cell * (r + 0.5)
    };
  }

  function mazePointBlocked(x, y, pad = 0) {
    if (!game.maze) return false;
    for (const w of game.maze.walls) {
      if (x >= w.x - pad && x <= w.x + w.w + pad && y >= w.y - pad && y <= w.y + w.h + pad) return true;
    }
    return false;
  }

  function mazeLineClear(x1, y1, x2, y2) {
    if (!isMazeMap()) return true;
    const d = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(1, Math.ceil(d / 0.35));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (mazePointBlocked(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 0.02)) return false;
    }
    return true;
  }

  function mazeResolveEntity(e) {
    const m = game.maze;
    if (!m) return;
    const minX = -m.half + e.radius + m.thick * 0.5;
    const maxX = m.half - e.radius - m.thick * 0.5;
    const minY = -m.half + e.radius + m.thick * 0.5;
    const maxY = m.half - e.radius - m.thick * 0.5;
    e.x = clamp(e.x, minX, maxX);
    e.y = clamp(e.y, minY, maxY);

    for (let iter = 0; iter < 3; iter++) {
      let hit = false;
      for (const w of m.walls) {
        const nx = clamp(e.x, w.x, w.x + w.w);
        const ny = clamp(e.y, w.y, w.y + w.h);
        let dx = e.x - nx;
        let dy = e.y - ny;
        let d = Math.hypot(dx, dy);
        if (d >= e.radius || d < 1e-7) {
          if (d < 1e-7 && e.x > w.x && e.x < w.x + w.w && e.y > w.y && e.y < w.y + w.h) {
            const left = e.x - w.x;
            const right = w.x + w.w - e.x;
            const top = e.y - w.y;
            const bottom = w.y + w.h - e.y;
            const smallest = Math.min(left, right, top, bottom);
            if (smallest === left) e.x = w.x - e.radius - 0.001;
            else if (smallest === right) e.x = w.x + w.w + e.radius + 0.001;
            else if (smallest === top) e.y = w.y - e.radius - 0.001;
            else e.y = w.y + w.h + e.radius + 0.001;
            hit = true;
          }
          continue;
        }
        const push = e.radius - d + 0.001;
        e.x += (dx / d) * push;
        e.y += (dy / d) * push;
        hit = true;
      }
      if (!hit) break;
    }

    e.x = clamp(e.x, minX, maxX);
    e.y = clamp(e.y, minY, maxY);
  }

  function clampEntityToMap(entity) {
    if (isMazeMap()) mazeResolveEntity(entity);
    else clampToArena(entity);
  }

  function mazeNeighborOpen(c, r, dc, dr) {
    const m = game.maze;
    if (!m) return false;
    if (dc === 1) return c < m.cells - 1 && !m.vWalls[r][c + 1];
    if (dc === -1) return c > 0 && !m.vWalls[r][c];
    if (dr === 1) return r < m.cells - 1 && !m.hWalls[r + 1][c];
    if (dr === -1) return r > 0 && !m.hWalls[r][c];
    return false;
  }

  function mazeNextWaypoint(entity, tx, ty, now = 0) {
    if (!isMazeMap()) return { x: tx, y: ty };
    const m = game.maze;
    const from = mazeCellAt(entity.x, entity.y);
    const to = mazeCellAt(tx, ty);
    if (mazeLineClear(entity.x, entity.y, tx, ty)) return { x: tx, y: ty };
    if (from.c === to.c && from.r === to.r) return { x: tx, y: ty };

    const key = `${from.c},${from.r}>${to.c},${to.r}`;
    if (entity._mazeKey !== key || !entity._mazePath || now > (entity._mazeAt || 0) + 0.3) {
      entity._mazeKey = key;
      entity._mazeAt = now;
      const total = m.cells * m.cells;
      const prev = new Int32Array(total).fill(-1);
      const queue = [from.r * m.cells + from.c];
      const startIdx = queue[0];
      const targetIdx = to.r * m.cells + to.c;
      let head = 0;
      while (head < queue.length && queue[head] !== targetIdx) {
        const idx = queue[head++];
        const c = idx % m.cells;
        const r = Math.floor(idx / m.cells);
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (const [dc, dr] of dirs) {
          if (!mazeNeighborOpen(c, r, dc, dr)) continue;
          const nc = c + dc;
          const nr = r + dr;
          const ni = nr * m.cells + nc;
          if (prev[ni] !== -1 || ni === startIdx) continue;
          prev[ni] = idx;
          queue.push(ni);
        }
      }
      if (prev[targetIdx] === -1) {
        entity._mazePath = null;
      } else {
        const path = [];
        let cur = targetIdx;
        while (cur !== startIdx && cur >= 0) {
          path.push(cur);
          cur = prev[cur];
        }
        path.reverse();
        entity._mazePath = path;
      }
    }
    if (!entity._mazePath || !entity._mazePath.length) return { x: tx, y: ty };
    const nextIdx = entity._mazePath[0];
    const c = nextIdx % m.cells;
    const r = Math.floor(nextIdx / m.cells);
    return mazeCellCenter(c, r);
  }

  function mazeRandomOpenPoint() {
    const m = game.maze;
    const c = Math.floor(Math.random() * m.cells);
    const r = Math.floor(Math.random() * m.cells);
    return mazeCellCenter(c, r);
  }

  function mazeSlamPointNear(target) {
    const m = game.maze;
    const base = mazeCellAt(target.x, target.y);
    const options = [];
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const c = clamp(base.c + dc, 0, m.cells - 1);
        const r = clamp(base.r + dr, 0, m.cells - 1);
        if (Math.abs(c - base.c) + Math.abs(r - base.r) <= 2) options.push({ c, r });
      }
    }
    const pick = options[Math.floor(Math.random() * options.length)] || base;
    const center = mazeCellCenter(pick.c, pick.r);
    const lim = m.half - CFG.BOSS.slamRadius;
    center.x = clamp(center.x, -lim, lim);
    center.y = clamp(center.y, -lim, lim);
    return center;
  }

  function mazeRandomSpawnPoint() {
    if (!game.maze || !game.maze.spawns.length) return { x: 0, y: 0 };
    return game.maze.spawns[Math.floor(Math.random() * game.maze.spawns.length)];
  }

  function resetMatchEntities(opponent, mapKind = 'arena', stage = profile.stage) {
    game.stage = clamp(Math.floor(Number(stage) || 1), 1, LAST_STAGE);
    game.map = mapKind === 'maze' ? 'maze' : 'arena';
    game.maze = game.map === 'maze' ? createMaze() : null;
    game.cameraSnap = true;
    view.camX = 0;
    view.camY = 0;
    game.time = 0;
    game.countdown = CFG.COUNTDOWN;
    game.countdownLast = 4;
    game.monsters = [];
    game.arrows = [];
    game.orbs = [];
    game.orbShots = [];
    game.effects = [];
    game.floaters = [];
    game.warnings = [];
    game.respawnQueue = [];
    game.timers = {
      normal: CFG.NORMAL.spawnEvery,
      archer: game.map === 'maze' ? Infinity : CFG.ARCHER.spawnEvery,
      boss: CFG.BOSS.spawnEvery
    };
    game.shake = 0;
    game.flash = 0;
    game.result = null;
    game.resultDelay = 0;
    game.lastThirtyAnnounced = false;
    game.enemyName = opponent.name;
    game.enemyRating = opponent.rating;

    const playerStart = game.maze ? game.maze.playerStart : { x: -20, y: 0 };
    const enemyStart = game.maze ? game.maze.enemyStart : { x: 20, y: 0 };
    game.player = makeFighter({
      isPlayer: true, name: profile.name, rating: profile.rating,
      x: playerStart.x, y: playerStart.y, facing: 0
    });
    game.enemy = makeFighter({
      isPlayer: false, name: opponent.name, rating: opponent.rating,
      x: enemyStart.x, y: enemyStart.y, facing: Math.PI
    });
    if (isOrbStage()) {
      game.player.orb = makeOrb(game.player);
      game.enemy.orb = makeOrb(game.enemy);
      game.orbs = [game.player.orb, game.enemy.orb];
    }
    game.enemy.ai = {
      thinkAt: 0,
      moveX: 0,
      moveY: 0,
      run: false,
      strafeDir: Math.random() < 0.5 ? -1 : 1,
      nextStrafeFlip: 0,
      dashCdUntil: 0,
      lastHealTry: 0,
      lastSeenX: 0,
      lastSeenY: 0,
      lastSeenAt: -999,
      patrolX: 0,
      patrolY: 0,
      patrolAt: 0,
      patrolStarted: false,
      style: 'press',
      nextStyleAt: 0,
      preferredRange: 2.0,
      feintBack: false,
      feintFlipAt: 0,
      nextDashIn: 0,
      nextDashOut: 0
    };
    input.keys.clear();
    input.attackHeld = false;
    input.attackQueued = false;
    const target = worldToScreen(enemyStart.x, enemyStart.y);
    input.mouseX = target.x;
    input.mouseY = target.y;
    resizeCanvas();
    if (usesFollowCamera()) {
      updateCamera(1);
    }
  }

  // =========================================================================
  // 5. 界面流程
  // =========================================================================
  function clearMatchTimers() {
    for (const id of game.matchTimers) clearTimeout(id);
    game.matchTimers = [];
  }

  function stageInfo(stage = profile.stage) {
    return STAGE_INFO[clamp(Math.floor(Number(stage) || 1), 1, LAST_STAGE)] || STAGE_INFO[1];
  }

  function resetCampaign() {
    profile.stage = 1;
    profile.cleared = false;
    campaignSelection = null;
    saveProfile();
  }

  function campaignUnlockedStage() {
    return profile.cleared ? LAST_STAGE : clamp(Math.floor(Number(profile.stage) || 1), 1, LAST_STAGE);
  }

  function isCampaignReplay(stageNo) {
    return profile.cleared || stageNo !== profile.stage;
  }

  function handleStartButton() {
    if (profile.cleared && campaignSelection == null) campaignSelection = 1;
    startMatchmaking();
  }

  function handleResultPrimary() {
    if (!game.result) return;
    if (game.result.completed) campaignSelection = 1;
    startMatchmaking();
  }

  function chooseMatchMap(stageNo) {
    const forced = new URLSearchParams(location.search).get('map');
    if (forced === 'arena' || forced === 'maze') return forced;
    return stageInfo(stageNo || profile.stage).key;
  }

  function startMatchmaking() {
    Sound.init();
    Sound.ui();
    clearMatchTimers();
    hideAllScreens();
    dom.hud.hidden = true;
    dom.countdownLayer.hidden = true;
    dom.cursorAim.hidden = true;
    game.state = 'matching';
    game.pendingOpponent = makeOpponent();
    const unlocked = campaignUnlockedStage();
    const targetStage = campaignSelection != null && campaignSelection >= 1 && campaignSelection <= unlocked
      ? campaignSelection
      : profile.stage;
    const replay = isCampaignReplay(targetStage);
    game.pendingStage = targetStage;
    game.pendingMap = chooseMatchMap(targetStage);
    const mapInfo = MAP_INFO[game.pendingMap];
    const stage = stageInfo(game.pendingStage);
    dom.screenMatching.hidden = false;
    dom.matchingTitle.textContent = `第 ${game.pendingStage} 关 · ${stage.name}`;
    dom.matchingText.textContent = replay
      ? `重玩第 ${game.pendingStage} 关 · 不会改变闯关进度`
      : game.pendingStage === 1
        ? '击败 AI 角色即可解锁第 2 关'
        : game.pendingStage === 2
          ? '击败 AI 角色即可解锁第 3 关'
          : game.pendingStage === 3
            ? '击败 AI 角色即可解锁第 4 关'
            : '击败 AI 角色即可完成本次闯关';
    dom.matchingFound.hidden = true;
    dom.foundName.textContent = game.pendingOpponent.name;
    const tier = tierFor(game.pendingOpponent.rating);
    dom.foundInfo.textContent = `${tier.name} · ${game.pendingOpponent.rating} 分 · 关底对手`;
    const id1 = window.setTimeout(() => {
      if (game.state !== 'matching') return;
      dom.matchingTitle.textContent = `第 ${game.pendingStage} 关 · ${stage.name}`;
      dom.matchingText.textContent = `${stage.tag} · ${mapInfo.name} · 正在进入关卡…`;
      dom.matchingFound.hidden = false;
      Sound.tone(760, 0.08, 'sine', 0.08, 980);
    }, 760);
    const id2 = window.setTimeout(() => {
      if (game.state !== 'matching') return;
      beginMatch();
    }, 1640);
    game.matchTimers.push(id1, id2);
  }

  function beginMatch() {
    clearMatchTimers();
    if (!game.pendingOpponent) game.pendingOpponent = makeOpponent();
    hideAllScreens();
    resetMatchEntities(game.pendingOpponent, game.pendingMap, game.pendingStage);
    game.state = 'countdown';
    enterBattleLandscape();
    resizeCanvas();
    updateCamera(1);
    dom.hud.hidden = false;
    dom.countdownLayer.hidden = false;
    dom.cursorAim.hidden = true;
    const stage = stageInfo(game.stage);
    dom.countdownSub.textContent = game.map === 'maze'
      ? `第 ${game.stage} 关 · ${stage.name} · 视野 4.5U${isOrbStage() ? ' · 小球激光' : ''} · 倒计时结束后开始计时`
      : `第 ${game.stage} 关 · ${stage.name} · 双方已就位 · 倒计时结束后开始计时`;
    updateCountdownLabel(3, true);
    setupCountdownBrief();
    updateNames();
    renderStart();
    updateHud();
    Sound.tone(520, 0.1, 'sine', 0.09, 680);
  }

  function startBattle() {
    game.state = 'playing';
    game.time = 0;
    dom.countdownLayer.hidden = true;
    game.countdown = 0;
    dom.cursorAim.hidden = false;
    const stage = stageInfo(game.stage);
    announce(`第 ${game.stage} 关 · 开战`, game.map === 'maze' ? `${stage.name} · 只有圆形视野内可见` : `${stage.name} · 击败 AI 才能过关`, 'normal', 1300);
    Sound.tone(380, 0.18, 'triangle', 0.12, 540);
    setTimeout(() => Sound.tone(760, 0.22, 'triangle', 0.1, 920), 140);
    updateCursor();
  }

  function hideAllScreens() {
    dom.screenStart.hidden = true;
    dom.screenMatching.hidden = true;
    dom.screenResult.hidden = true;
    dom.screenRank.hidden = true;
  }

  function goHome() {
    clearMatchTimers();
    Sound.ui();
    game.state = 'menu';
    game.stage = profile.stage;
    game.pendingStage = profile.stage;
    game.map = 'arena';
    game.maze = null;
    game.player = null;
    game.enemy = null;
    game.monsters = [];
    game.arrows = [];
    game.orbs = [];
    game.orbShots = [];
    game.effects = [];
    game.floaters = [];
    game.warnings = [];
    game.respawnQueue = [];
    view.camX = 0;
    view.camY = 0;
    exitBattleLandscape();
    hideAllScreens();
    dom.screenStart.hidden = false;
    dom.hud.hidden = true;
    dom.countdownLayer.hidden = true;
    dom.cursorAim.hidden = true;
    input.keys.clear();
    input.attackHeld = false;
    input.attackQueued = false;
    resizeCanvas();
    renderStart();
  }

  function updateCountdownLabel(number, force = false) {
    if (!force && game.countdownLast === number) return;
    game.countdownLast = number;
    dom.countdownNumber.textContent = String(number);
    dom.countdownNumber.style.animation = 'none';
    void dom.countdownNumber.offsetWidth;
    dom.countdownNumber.style.animation = '';
    const mapHint = game.map === 'maze'
      ? (isOrbStage() ? '迷雾迷宫 · 小球激光 · 视野受限 · ' : '迷雾迷宫 · 视野受限 · ')
      : (isOrbStage() ? '远攻小球 · 激光束 · ' : '');
    dom.countdownSub.textContent = number === 3
      ? `第 ${game.stage || profile.stage} 关 · ${mapHint}双方已就位 · 倒计时结束后开始计时`
      : '准备战斗 · 倒计时期间无法行动';
  }

  function setupCountdownBrief() {
    if (!dom.countdownBrief) return;
    const orb = isOrbStage();
    let mapText = '';
    if (game.map === 'maze') {
      mapText = orb ? '迷雾迷宫 + 小球激光 · 视野仅 4.5U' : '迷雾迷宫 · 只有 4.5U 圆形视野';
    } else {
      mapText = orb ? '远攻竞技场 · 双小球 + 激光充能' : '开阔竞技场 · 四角刷怪 · 怪物属于第三方';
    }
    dom.briefWin.textContent = '击败 AI 角色即可过关';
    dom.briefMap.textContent = mapText;
  }

  function openRanking() {
    Sound.ui();
    game.rankReturn = game.state === 'result' ? 'result' : 'menu';
    dom.screenRank.hidden = false;
    renderRanking();
  }

  function closeRanking() {
    Sound.ui();
    dom.screenRank.hidden = true;
  }

  function announce(text, sub = '', type = 'normal', duration = 1600) {
    if (game.announceTimer) clearTimeout(game.announceTimer);
    dom.announceLayer.innerHTML = `
      <div class="announce-main ${type === 'danger' ? 'is-danger' : type === 'warn' ? 'is-warn' : ''}">${escapeHtml(text)}</div>
      ${sub ? `<div class="announce-sub">${escapeHtml(sub)}</div>` : ''}
    `;
    dom.announceLayer.classList.add('show');
    game.announceTimer = window.setTimeout(() => {
      dom.announceLayer.classList.remove('show');
      game.announceTimer = null;
    }, duration);
  }

  function showToast(text, type = 'normal') {
    if (!dom.toastLayer) return;
    const el = document.createElement('div');
    el.className = `toast${type === 'danger' ? ' is-danger' : type === 'warn' ? ' is-warn' : ''}`;
    el.textContent = text;
    dom.toastLayer.appendChild(el);
    while (dom.toastLayer.children.length > 5) dom.toastLayer.firstChild.remove();
    setTimeout(() => {
      el.style.transition = 'opacity 260ms ease, transform 260ms ease';
      el.style.opacity = '0';
      el.style.transform = 'translateX(8px)';
      setTimeout(() => el.remove(), 300);
    }, 2800);
  }

  // =========================================================================
  // 6. 战斗：通用伤害、控制、资源
  // =========================================================================
  function addEffect(effect) {
    game.effects.push({ start: game.now, ...effect });
  }

  function addFloater(x, y, text, color = '#ffffff', size = 13) {
    game.floaters.push({
      x, y, text, color, size,
      start: game.now,
      dur: 0.85,
      drift: rand(-0.35, 0.35)
    });
  }

  function addBurst(x, y, color, count = 8, speed = 4) {
    const total = Math.max(1, Math.round(count * fxScale()));
    for (let i = 0; i < total; i++) {
      const a = rand(0, TAU);
      const s = rand(speed * 0.35, speed);
      addEffect({
        type: 'spark',
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        color,
        dur: rand(0.22, 0.45),
        size: rand(0.06, 0.14)
      });
    }
  }

  function interruptHeal(fighter, now) {
    if (!fighter || !fighter.healActive) return;
    fighter.healActive = false;
    fighter.healEnd = 0;
    fighter.healCdUntil = now + CFG.PLAYER.healCooldown;
    addFloater(fighter.x, fighter.y - 1.7, '回血中断', '#ffb3ba', 10);
  }

  function updateShield(fighter, now) {
    if (!fighter || fighter.dead || !fighter.shieldActive) return;
    if (now < fighter.shieldUntil) return;
    fighter.shieldActive = false;
    fighter.shieldUntil = 0;
    fighter.shieldReadyAt = now + CFG.PLAYER.shieldCooldown;
    addEffect({ type: 'shieldBreak', x: fighter.x, y: fighter.y, dur: 0.35 });
  }

  function tryActivateShield(fighter, now, opts = {}) {
    if (!fighter || fighter.dead || game.state !== 'playing') return false;
    const silent = !!opts.silent;
    if (now < fighter.stunUntil) {
      if (!silent) showToast('僵直中 · 无法生成护盾', 'warn');
      return false;
    }
    if (fighter.shieldActive) {
      if (!silent) showToast('护盾已存在 · 不可叠加', 'warn');
      return false;
    }
    if (now < fighter.shieldReadyAt) {
      if (!silent) showToast(`护盾冷却中 · ${(fighter.shieldReadyAt - now).toFixed(1)}s`, 'warn');
      return false;
    }
    fighter.shieldActive = true;
    fighter.shieldUntil = now + CFG.PLAYER.shieldDuration;
    fighter.shieldReadyAt = 0;
    addEffect({ type: 'shieldCast', x: fighter.x, y: fighter.y, dur: 0.4 });
    Sound.shield();
    return true;
  }

  function applyStun(target, duration, now) {
    if (!target || target.dead || target.airborne) return;
    target.stunUntil = Math.max(target.stunUntil, now + duration);
    if (target.kind === 'player' || target.kind === 'enemy') {
      target.attackChain = 0;
      target.chainExpireAt = 0;
      target.comboDisplayUntil = 0;
      interruptHeal(target, now);
    } else if (target.kind === 'normal' || target.kind === 'archer') {
      if (target.action === 'windup' || target.action === 'active') {
        target.action = 'idle';
        target.attackReadyAt = Math.max(target.attackReadyAt, now + 0.5);
      }
    } else if (target.kind === 'boss') {
      if (target.action === 'windup') {
        target.action = 'idle';
        target.attackReadyAt = Math.max(target.attackReadyAt, now + 0.8);
      }
    }
  }

  function applyDamage(target, amount, source, opts, now) {
    if (!target || target.dead) return 'dead';
    if (target.invulnUntil > now || target.airborne) {
      addFloater(target.x, target.y - 1.2, '无敌', '#9fb4c9', 10);
      return 'immune';
    }
    if (target.shieldActive) {
      target.shieldActive = false;
      target.shieldUntil = 0;
      target.shieldReadyAt = now + CFG.PLAYER.shieldCooldown;
      addFloater(target.x, target.y - 1.5, '护盾抵挡', '#7cf2ff', 13);
      addEffect({ type: 'shieldBreak', x: target.x, y: target.y, dur: 0.35 });
      addBurst(target.x, target.y, '#7cf2ff', 9, 4);
      Sound.shieldBreak();
      return 'shielded';
    }

    target.hp = Math.max(0, target.hp - amount);
    target.hitFlashUntil = now + 0.14;
    target.hurtAt = now;
    if (isMazeMap() && target === game.enemy && source === game.player && target.ai) {
      target.ai.lastSeenX = game.player.x;
      target.ai.lastSeenY = game.player.y;
      target.ai.lastSeenAt = now;
    }
    if (target.kind === 'player' || target.kind === 'enemy') {
      interruptHeal(target, now);
      game.shake = Math.max(game.shake, target.isPlayer ? 0.45 : 0.3);
    } else {
      game.shake = Math.max(game.shake, target.kind === 'boss' ? 0.18 : 0.08);
    }

    const isPlayerTarget = target.kind === 'player' || target.kind === 'enemy';
    addFloater(
      target.x + rand(-0.15, 0.15),
      target.y - (isPlayerTarget ? 1.15 : 0.9),
      `-${Math.round(amount)}`,
      isPlayerTarget ? '#ff9ca7' : '#ffd27a',
      isPlayerTarget ? 15 : 12
    );
    addBurst(target.x, target.y, isPlayerTarget ? '#ff7f91' : '#ffcf70', 6, 3.5);
    Sound.hit();

    if (target.hp <= 0) {
      killEntity(target, source, now);
    } else if (opts.stun) {
      applyStun(target, opts.stun, now);
    }
    return 'hit';
  }

  function killEntity(target, source, now) {
    if (target.dead) return;
    target.dead = true;
    target.deathAt = now;
    target.hp = 0;
    target.shieldActive = false;
    target.shieldUntil = 0;
    target.healActive = false;
    target.attackChain = 0;
    target.chainExpireAt = 0;
    if ((target.kind === 'player' || target.kind === 'enemy') && target.orb) {
      target.orb.dead = true;
      target.orb.hp = 0;
      target.orb.reviveAt = Infinity;
    }

    if (target.kind === 'orb') {
      addBurst(target.x, target.y, target.isPlayer ? '#7cecff' : '#ff8f9d', 18, 4.2);
      addEffect({ type: 'deathRing', x: target.x, y: target.y, r: 0.8, dur: 0.5, color: target.isPlayer ? '#7cecff' : '#ff8f9d' });
      Sound.death();
      showToast(target.isPlayer ? '己方小球被击碎 · 15 秒后复活' : '敌方小球被击碎 · 15 秒后复活', target.isPlayer ? 'warn' : 'normal');
      if (target.owner) target.owner.orb = target;
      target.reviveAt = now + 15;
    } else if (target.kind === 'normal') {
      addBurst(target.x, target.y, '#ff8e76', 16, 5);
      addEffect({ type: 'deathRing', x: target.x, y: target.y, r: 1.1, dur: 0.5, color: '#ff8e76' });
      Sound.death();
      game.respawnQueue.push({ at: now + 0.35, kind: 'normal' });
    } else if (target.kind === 'archer') {
      addBurst(target.x, target.y, '#9be8b0', 18, 5);
      addEffect({ type: 'deathRing', x: target.x, y: target.y, r: 1.3, dur: 0.6, color: '#9be8b0' });
      Sound.death();
      showToast('弓箭精英怪被击杀', 'normal');
    } else if (target.kind === 'boss') {
      addBurst(target.x, target.y, '#c08cff', 30, 7);
      addEffect({ type: 'deathRing', x: target.x, y: target.y, r: 3.2, dur: 0.9, color: '#c08cff' });
      game.shake = 0.9;
      Sound.boss();
      showToast('BOSS 被击杀', 'warn');
    } else {
      addBurst(target.x, target.y, target.isPlayer ? '#ff7f91' : '#ffb06b', 24, 6);
      addEffect({ type: 'deathRing', x: target.x, y: target.y, r: 2, dur: 0.8, color: target.isPlayer ? '#ff7f91' : '#ffb06b' });
      Sound.death();
    }

    if (target.kind === 'boss') {
      game.warnings = game.warnings.filter((w) => w.owner !== target);
    }
  }

  function checkMatchEnd(now) {
    if (game.state !== 'playing') return;
    const p = game.player;
    const e = game.enemy;
    if (!p || !e) return;
    if (p.dead && e.dead) {
      endMatch('draw', '双方同时阵亡 · 平局', now);
    } else if (e.dead) {
      endMatch('win', '击败对手 · 对手生命值归零', now);
    } else if (p.dead) {
      endMatch('lose', '生命值归零 · 对手获胜', now);
    }
  }

  function endMatch(outcome, reason, now) {
    if (game.state !== 'playing') return;
    game.state = 'ending';
    game.resultDelay = 0.9;
    game.shake = Math.max(game.shake, outcome === 'win' ? 0.5 : 0.75);
    input.attackHeld = false;
    input.attackQueued = false;
    dom.cursorAim.hidden = true;
    if (game.player) game.player.shieldActive = false;
    if (game.enemy) game.enemy.shieldActive = false;

    const before = profile.rating;
    const nominal = outcome === 'win' ? winGainFor(before) : outcome === 'lose' ? -3 : 0;
    const after = Math.max(0, before + nominal);
    const actualDelta = after - before;
    const stageAtStart = clamp(Math.floor(Number(game.stage) || 1), 1, LAST_STAGE);
    const aiKilled = !!(game.enemy && (game.enemy.dead || game.enemy.hp <= 0));
    const replay = isCampaignReplay(stageAtStart);
    let advanced = false;
    let completed = false;
    if (outcome === 'win' && aiKilled && !replay) {
      if (stageAtStart < LAST_STAGE) {
        profile.stage = stageAtStart + 1;
        advanced = true;
      } else {
        profile.cleared = true;
        completed = true;
      }
    }
    profile.rating = after;
    if (outcome === 'win') profile.wins += 1;
    else if (outcome === 'lose') profile.losses += 1;
    else profile.draws += 1;
    saveProfile();

    game.result = {
      outcome,
      reason: outcome === 'win' && !aiKilled
        ? `${reason} · 未击杀 AI，${replay ? '重玩本关不计闯关进度' : '无法进入下一关'}`
        : reason,
      duration: game.time,
      before,
      after,
      delta: actualDelta,
      nominal,
      tierBefore: tierFor(before),
      tierAfter: tierFor(after),
      opponent: game.enemyName,
      opponentRating: game.enemyRating,
      stage: stageAtStart,
      aiKilled,
      advanced,
      completed,
      replay
    };

    if (outcome === 'win' && replay) {
      announce('重玩完成', `第 ${stageAtStart} 关 · 闯关进度保持不变`, 'normal', 1600);
      Sound.win();
    } else if (outcome === 'win' && advanced) {
      const next = stageInfo(stageAtStart + 1);
      announce('关卡通过', `第 ${stageAtStart + 1} 关 · ${next.name}已解锁`, 'normal', 1800);
      Sound.win();
    } else if (outcome === 'win' && completed) {
      announce('闯关完成', `第 ${stageAtStart} 关已通过 · 本次闯关完成`, 'normal', 1800);
      Sound.win();
    } else if (outcome === 'win' && !aiKilled) {
      announce('时间胜利', '未击杀 AI · 本关未通过', 'warn', 1600);
      Sound.tone(300, 0.5, 'triangle', 0.1, 240);
    } else if (outcome === 'win') {
      announce('胜 利', '对手已倒下', 'normal', 1500);
      Sound.win();
    } else if (outcome === 'lose') {
      announce('战 败', '本局结束', 'danger', 1500);
      Sound.lose();
    } else {
      announce('平 局', '双方均不加减分', 'warn', 1500);
      Sound.tone(300, 0.5, 'triangle', 0.1, 240);
    }
  }

  function endByTimeout(now) {
    const p = game.player;
    const e = game.enemy;
    if (!p || !e) return;
    const pp = p.maxHp > 0 ? p.hp / p.maxHp : 0;
    const ep = e.maxHp > 0 ? e.hp / e.maxHp : 0;
    if (Math.abs(pp - ep) > 1e-9) {
      if (pp > ep) endMatch('win', '时间耗尽 · 生命值百分比领先', now);
      else endMatch('lose', '时间耗尽 · 生命值百分比落后', now);
      return;
    }
    if (p.rating !== e.rating) {
      if (p.rating > e.rating) endMatch('win', '时间耗尽 · 生命值相同，排位积分领先', now);
      else endMatch('lose', '时间耗尽 · 生命值相同，排位积分落后', now);
      return;
    }
    endMatch('draw', '时间耗尽 · 生命值与积分均相同', now);
  }

  // =========================================================================
  // 7. 玩家操作
  // =========================================================================
  function updateCursor() {
    if (game.state === 'playing' && !touchWanted()) {
      dom.cursorAim.hidden = false;
      dom.cursorAim.style.left = `${input.mouseX}px`;
      dom.cursorAim.style.top = `${input.mouseY}px`;
    } else {
      dom.cursorAim.hidden = true;
    }
  }

  function movementVector() {
    let x = touchState.moveX;
    let y = touchState.moveY;
    if (actionHeld('left')) x -= 1;
    if (actionHeld('right')) x += 1;
    if (actionHeld('up')) y -= 1;
    if (actionHeld('down')) y += 1;
    return normVec(x, y);
  }

  function updatePlayer(dt, now) {
    const p = game.player;
    if (!p || p.dead) return;

    updateHeal(p, dt, now);
    updateShield(p, now);

    const mv = movementVector();
    if (touchWanted()) {
      // 触屏操作：角色朝向与摇杆（移动方向键）的输入方向保持一致。
      // 摇杆回中时保留上一帧朝向，避免松手后角色乱转。
      if (Math.hypot(mv.x, mv.y) > 0.05) {
        p.facing = Math.atan2(mv.y, mv.x);
      }
    } else {
      const aim = screenToWorld(input.mouseX, input.mouseY);
      if (Number.isFinite(aim.x) && Number.isFinite(aim.y) && distXY(aim.x, aim.y, p.x, p.y) > 0.05) {
        p.facing = Math.atan2(aim.y - p.y, aim.x - p.x);
      }
    }

    const wantRun = actionHeld('run');
    updateResourcesAndMove(p, dt, now, mv.x, mv.y, wantRun);

    const queuedAttack = input.attackQueued;
    input.attackQueued = false;
    if (input.attackHeld || queuedAttack) {
      tryStartAttack(p, now);
    }

    if (now > p.chainExpireAt && now > p.attackReadyAt && now >= p.comboLockUntil) {
      p.attackChain = 0;
      if (now > p.comboDisplayUntil) p.comboDisplayUntil = 0;
    }
    if (now > p.comboDisplayUntil) p.comboDisplayUntil = 0;
  }

  function updateResourcesAndMove(f, dt, now, moveX, moveY, wantRun) {
    if (f.dead) return;
    const stunned = now < f.stunUntil;
    let mx = stunned ? 0 : moveX;
    let my = stunned ? 0 : moveY;
    const moving = Math.hypot(mx, my) > 0.01;

    let running = !!wantRun && moving && f.stamina > 0 && now >= f.sprintLockUntil;

    if (running) {
      f.stamina -= CFG.PLAYER.runCost * dt;
      if (f.stamina <= 0) {
        f.stamina = 0;
        running = false;
        f.sprintLockUntil = now + 0.7;
      }
    } else {
      f.stamina = Math.min(f.maxStamina, f.stamina + CFG.PLAYER.staminaRegen * dt);
    }

    f.stamina = clamp(f.stamina, 0, f.maxStamina);

    if (stunned) return;
    if (!moving) return;

    const speed = running ? CFG.PLAYER.runSpeed : CFG.PLAYER.walkSpeed;
    f.x += mx * speed * dt;
    f.y += my * speed * dt;
    clampEntityToMap(f);
  }

  function updateHeal(f, dt, now) {
    if (!f || f.dead) return;
    if (!f.healActive) return;
    if (now >= f.healEnd) {
      f.healActive = false;
      f.healCdUntil = now + CFG.PLAYER.healCooldown;
      f.healEnd = 0;
      return;
    }
    const before = f.hp;
    f.hp = Math.min(f.maxHp, f.hp + CFG.PLAYER.healRate * dt);
    if (f.orb && !f.orb.dead && f.orb.hp < f.orb.maxHp) {
      f.orb.hp = Math.min(f.orb.maxHp, f.orb.hp + 5 * dt);
      f.orbHealAcc = (f.orbHealAcc || 0) + dt;
      if (f.orbHealAcc >= 1) {
        f.orbHealAcc -= 1;
        addFloater(f.orb.x, f.orb.y - 0.7, '+5', '#83ffc1', 9);
      }
    }
    if (f.hp > before) {
      f.healTickAcc += dt;
      if (f.healTickAcc >= 0.999) {
        f.healTickAcc -= 1;
        addFloater(f.x + rand(-0.2, 0.2), f.y - 1.3, '+5', '#83ffc1', 11);
        addBurst(f.x, f.y, '#65f2b0', 3, 1.6);
      }
    }
  }

  function tryHeal(f, now) {
    if (!f || f.dead || game.state !== 'playing') return false;
    if (now < f.stunUntil) return false;
    if (f.healActive) return false;
    if (now < f.healCdUntil) return false;
    if (f.hp >= f.maxHp) {
      if (f.isPlayer) showToast('生命值已满', 'normal');
      return false;
    }
    f.healActive = true;
    f.healStart = now;
    f.healEnd = now + CFG.PLAYER.healDuration;
    f.healTickAcc = 0;
    addEffect({ type: 'healStart', x: f.x, y: f.y, dur: 0.5, color: '#65f2b0' });
    addFloater(f.x, f.y - 1.5, '回血', '#83ffc1', 11);
    Sound.heal();
    return true;
  }

  function requestHeal() {
    if (game.state !== 'playing' || !game.player) return;
    tryHeal(game.player, nowSec());
  }

  function performDash(f, dirX, dirY, now) {
    if (!f || f.dead || game.state !== 'playing') return false;
    if (now < f.stunUntil) return false;
    if (f.stamina < CFG.PLAYER.dashCost) return false;
    const dir = normVec(dirX, dirY);
    if (dir.l < 0.01) {
      dir.x = Math.cos(f.facing);
      dir.y = Math.sin(f.facing);
    }
    const oldX = f.x;
    const oldY = f.y;
    f.stamina -= CFG.PLAYER.dashCost;
    f.stamina = Math.max(0, f.stamina);
    if (isMazeMap()) {
      let remaining = CFG.PLAYER.dashDistance;
      for (let i = 0; i < 24 && remaining > 0.01; i++) {
        const step = Math.min(0.28, remaining);
        const bx = f.x;
        const by = f.y;
        f.x += dir.x * step;
        f.y += dir.y * step;
        mazeResolveEntity(f);
        if (Math.hypot(f.x - bx, f.y - by) < step * 0.35) break;
        remaining -= step;
      }
    } else {
      f.x += dir.x * CFG.PLAYER.dashDistance;
      f.y += dir.y * CFG.PLAYER.dashDistance;
      clampToArena(f);
    }
    f.lastDashAt = now;
    f.invulnUntil = Math.max(f.invulnUntil, now + CFG.PLAYER.dashInvuln);
    f.sprintLockUntil = Math.max(f.sprintLockUntil, now + 0.18);
    f.attackChain = 0;
    f.chainExpireAt = 0;
    f.comboDisplayUntil = 0;
    f.attackAnimUntil = 0;
    interruptHeal(f, now);
    addEffect({
      type: 'dash',
      fromX: oldX,
      fromY: oldY,
      x: f.x,
      y: f.y,
      dur: 0.23,
      color: f.isPlayer ? '#66efff' : '#ff8a96'
    });
    addBurst(f.x, f.y, f.isPlayer ? '#66efff' : '#ff8a96', 8, 3.5);
    Sound.dash();
    return true;
  }

  function requestDash() {
    if (game.state !== 'playing' || !game.player) return;
    const mv = movementVector();
    performDash(game.player, mv.x, mv.y, nowSec());
  }

  function tryStartAttack(f, now) {
    if (!f || f.dead || game.state !== 'playing') return false;
    if (now < f.stunUntil) return false;
    if (now < f.comboLockUntil) return false;
    if (now < f.attackReadyAt) return false;

    if (f.attackChain > 2) f.attackChain = 0;
    if (now > f.chainExpireAt && f.attackChain > 0) f.attackChain = 0;

    const step = f.attackChain;
    f.attackChain = step + 1;
    f.attackReadyAt = now + CFG.PLAYER.comboInterval;
    f.chainExpireAt = now + CFG.PLAYER.comboWindow;
    f.attackAnimStart = now;
    f.attackAnimUntil = now + 0.22;
    f.attackAnimStep = step;
    f.comboDisplayUntil = now + (step === 2 ? 0.62 : 0.46);

    if (step === 2) {
      f.comboLockUntil = now + CFG.PLAYER.comboLock;
      f.attackChain = 0;
      f.chainExpireAt = 0;
    }

    resolveSwing(f, step, now);
    Sound.swing();
    return true;
  }

  function resolveSwing(f, step, now) {
    const targets = [];
    const other = f === game.player ? game.enemy : game.player;
    if (other && !other.dead) targets.push(other);
    if (isOrbStage() && other && other.orb && !other.orb.dead) targets.push(other.orb);
    for (const m of game.monsters) {
      if (!m.dead && !m.airborne) targets.push(m);
    }

    const arc = step === 2 ? TAU : CFG.PLAYER.attackArc;
    const half = arc / 2;
    let hitAny = false;

    for (const t of targets) {
      if (t.dead) continue;
      const d = dist(f, t);
      if (d > CFG.PLAYER.attackRange + 0.001) continue;
      if (isMazeMap() && !mazeLineClear(f.x, f.y, t.x, t.y)) continue;
      if (step !== 2) {
        const a = Math.atan2(t.y - f.y, t.x - f.x);
        if (Math.abs(angleDiff(a, f.facing)) > half) continue;
      }
      const result = applyDamage(t, CFG.PLAYER.damage, f, {
        stun: CFG.PLAYER.hitStun,
        blockable: true,
        sourcePos: { x: f.x, y: f.y }
      }, now);
      if (result === 'hit' || result === 'shielded') hitAny = true;
    }

    addEffect({
      type: 'slash',
      x: f.x,
      y: f.y,
      facing: f.facing,
      step,
      range: CFG.PLAYER.attackRange,
      arc: step === 2 ? TAU : CFG.PLAYER.attackArc,
      dur: 0.22,
      color: f.isPlayer ? '#78f4ff' : '#ff8a96'
    });

    if (hitAny) game.shake = Math.max(game.shake, 0.12);
    checkMatchEnd(now);
  }

  function clampToArena(entity) {
    const maxR = CFG.ARENA_R - entity.radius - 0.01;
    const d = Math.hypot(entity.x, entity.y);
    if (d > maxR) {
      const k = maxR / d;
      entity.x *= k;
      entity.y *= k;
    }
  }

  function updatePlayerFromInput(dt, now) {
    updatePlayer(dt, now);
  }

  // =========================================================================
  // 8. 敌方 AI
  // =========================================================================
  function nearestLivingPlayer(from) {
    const list = [game.player, game.enemy].filter((p) => p && !p.dead);
    if (!list.length) return null;
    let best = list[0];
    let bestD = dist(from, best);
    for (let i = 1; i < list.length; i++) {
      const d = dist(from, list[i]);
      if (d < bestD) {
        best = list[i];
        bestD = d;
      }
    }
    return best;
  }

  function nearestThreatMonster(from, maxDist = 4.2) {
    let best = null;
    let bestD = maxDist;
    for (const m of game.monsters) {
      if (m.dead) continue;
      const d = dist(from, m);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }

  function findIncomingArrow(f) {
    let best = null;
    let bestD = 5.5;
    for (const a of game.arrows) {
      if (a.dead) continue;
      const d = dist(f, a);
      if (d > bestD) continue;
      const a2 = Math.atan2(f.y - a.y, f.x - a.x);
      const heading = Math.atan2(a.vy, a.vx);
      if (Math.abs(angleDiff(a2, heading)) < 0.5) {
        best = a;
        bestD = d;
      }
    }
    return best;
  }

  function dangerVector(f) {
    let vx = 0;
    let vy = 0;
    let danger = false;
    for (const w of game.warnings) {
      if (game.now < w.end) {
        const d = distXY(f.x, f.y, w.x, w.y);
        if (d < w.r + f.radius + 0.2) {
          const push = normVec(f.x - w.x, f.y - w.y);
          if (push.l < 0.01) {
            const a = rand(0, TAU);
            vx += Math.cos(a);
            vy += Math.sin(a);
          } else {
            vx += push.x;
            vy += push.y;
          }
          danger = true;
        }
      }
    }
    for (const m of game.monsters) {
      if (m.kind !== 'boss' || m.dead || m.action !== 'spin') continue;
      const d = dist(f, m);
      if (d < 5.5) {
        const push = normVec(f.x - m.x, f.y - m.y);
        if (push.l < 0.01) {
          const a = rand(0, TAU);
          vx += Math.cos(a);
          vy += Math.sin(a);
        } else {
          vx += push.x * 1.3;
          vy += push.y * 1.3;
        }
        danger = true;
      }
    }
    return danger ? normVec(vx, vy) : null;
  }

  function monsterThreatVector(f, now) {
    let vx = 0;
    let vy = 0;
    let threat = false;
    for (const m of game.monsters) {
      if (m.dead) continue;
      const d = dist(f, m);
      const bodyClose = d < f.radius + m.radius + 0.4;
      const meleeWindup = (m.kind === 'normal' || m.kind === 'boss')
        && (m.action === 'windup' || m.action === 'active')
        && d < (m.kind === 'boss' ? 3.4 : 2.2);
      const bossClose = m.kind === 'boss' && d < 2.9;
      if (!bodyClose && !meleeWindup && !bossClose) continue;
      const away = normVec(f.x - m.x, f.y - m.y);
      if (away.l < 0.01) {
        const a = rand(0, TAU);
        vx += Math.cos(a);
        vy += Math.sin(a);
      } else {
        const side = (m.seed || 0) > Math.PI ? 1 : -1;
        vx += away.x + -away.y * 0.45 * side;
        vy += away.y + away.x * 0.45 * side;
      }
      threat = true;
    }
    return threat ? normVec(vx, vy) : null;
  }

  function arrowDodgeVector(f, a) {
    const heading = Math.atan2(a.vy, a.vx);
    const perp = { x: -Math.sin(heading), y: Math.cos(heading) };
    const rel = { x: f.x - a.x, y: f.y - a.y };
    const side = (rel.x * perp.x + rel.y * perp.y) >= 0 ? 1 : -1;
    const away = normVec(f.x - a.x, f.y - a.y);
    return normVec(perp.x * side + away.x * 0.45, perp.y * side + away.y * 0.45);
  }

  function aiReadSituation(e, p, now) {
    const d = dist(e, p);
    const eRatio = e.hp / e.maxHp;
    const pRatio = p.hp / p.maxHp;
    const pAttacking = p.attackAnimUntil > now
      || (p.attackChain > 0 && now < p.chainExpireAt);
    const pStunned = now < p.stunUntil;
    const pCooldown = now < p.attackReadyAt || now < p.comboLockUntil;
    return {
      d,
      eRatio,
      pRatio,
      eAdvantage: eRatio - pRatio,
      eLow: eRatio <= 0.38,
      pLow: pRatio <= 0.30,
      pAttacking,
      pStunned,
      pCooldown,
      pVulnerable: pStunned || pCooldown,
      pShield: !!p.shieldActive,
      pVisible: !isMazeMap() || mazeLineClear(e.x, e.y, p.x, p.y),
      playerThreat: pAttacking && d < 3.2 && (!isMazeMap() || mazeLineClear(e.x, e.y, p.x, p.y))
    };
  }

  // 用血量、护盾、僵直、技能冷却、距离和危险源决定当前打法。
  // 首要目标始终是击杀敌方：只要出现击杀窗口，就优先进攻而不是继续拉扯/清怪。
  function chooseAiTactic(e, p, now, s) {
    const F = aiFlags();
    if (s.pStunned && s.d < 2.9 && F.killWindow) return 'punish';
    if (s.pAttacking && s.d < 2.8 && F.counter) return 'counter';
    if (s.pLow && !s.pShield && F.killWindow) return 'finish';
    if (s.pVulnerable && s.d < 2.7 && F.killWindow) return 'punish';
    if (s.eLow && (e.healActive || now < e.healCdUntil) && !s.pLow) {
      return 'disengage';
    }
    if (s.pShield && F.bait) return 'bait';
    if (s.eAdvantage >= 0.16) return 'pressure';
    if (s.eLow) return 'bait';
    return 'probe';
  }

  // 击杀窗口：敌方低血、被控、刚出完刀或护盾已破时，停止绕圈/清怪，直接压上去。
  function aiHasKillWindow(s) {
    if (s.pShield) return false;
    return s.pLow || s.pStunned || (s.pVulnerable && s.d < 2.7)
      || (s.pRatio <= 0.42 && s.d < 4.8);
  }

  function aiPointSafe(f, x, y, pad = 0) {
    if (isMazeMap()) {
      if (!game.maze) return true;
      if (mazePointBlocked(x, y, f.radius + pad)) return false;
      return mazeLineClear(f.x, f.y, x, y);
    }
    return Math.hypot(x, y) <= CFG.ARENA_R - f.radius - pad;
  }

  // 预测预警圈、旋转、怪物起手、箭矢和玩家挥砍，形成带紧迫度的威胁向量。
  function aiThreatAssessment(f, now, p) {
    const threats = [];
    let vx = 0;
    let vy = 0;
    let urgency = 0;

    const add = (type, x, y, weight, urgent, extra = {}) => {
      const away = normVec(f.x - x, f.y - y);
      if (away.l < 0.01) {
        const a = rand(0, TAU);
        vx += Math.cos(a) * weight;
        vy += Math.sin(a) * weight;
      } else {
        vx += away.x * weight;
        vy += away.y * weight;
      }
      urgency = Math.max(urgency, urgent);
      threats.push(Object.assign({ type, x, y, weight, urgency: urgent }, extra));
    };

    for (const w of game.warnings) {
      if (w.end <= now) continue;
      const d = distXY(f.x, f.y, w.x, w.y);
      if (d > w.r + 1.6) continue;
      const left = w.end - now;
      const inside = d < w.r + f.radius;
      add('warning', w.x, w.y, inside ? 2.5 : 1.1,
        inside ? clamp(1.2 - left, 0.55, 1) : 0.35,
        { r: w.r, end: w.end });
    }

    for (const m of game.monsters) {
      if (m.dead) continue;
      const d = dist(f, m);
      const bodyClose = d < f.radius + m.radius + 0.55;
      const windup = (m.kind === 'normal' || m.kind === 'boss')
        && (m.action === 'windup' || m.action === 'active')
        && d < (m.kind === 'boss' ? 3.5 : 2.6);
      if (m.kind === 'boss' && m.action === 'spin' && d < 5.4) {
        add('spin', m.x, m.y, 2.1, 0.82, { r: 4.9, monster: m });
      }
      if (bodyClose) {
        add('monster', m.x, m.y, 1.25, 0.6, { r: m.radius, monster: m });
      }
      if (windup) {
        const left = m.actionEnd - now;
        add('monster', m.x, m.y, 1.8, left < 0.3 ? 0.95 : 0.72,
          { r: m.radius + 0.6, monster: m });
      }
    }

    for (const a of game.arrows) {
      if (a.dead) continue;
      const rx = f.x - a.x;
      const ry = f.y - a.y;
      const speed2 = a.vx * a.vx + a.vy * a.vy;
      if (speed2 < 0.01) continue;
      const t = -(rx * a.vx + ry * a.vy) / speed2;
      if (t <= 0 || t > 1.15) continue;
      const miss = Math.hypot(rx + a.vx * t, ry + a.vy * t);
      if (miss < f.radius + 0.9) {
        add('arrow', a.x, a.y, 1.45, clamp(1.05 - t * 0.65, 0.55, 1),
          { vx: a.vx, vy: a.vy });
      }
    }

    if (p && p.attackAnimUntil > now
      && (!isMazeMap() || mazeLineClear(f.x, f.y, p.x, p.y))
      && dist(f, p) < 3.2) {
      add('player', p.x, p.y, 1.15, 0.62, { player: p });
    }

    return threats.length ? { vector: normVec(vx, vy), urgency, threats } : null;
  }

  // 在 16 个方向中评估 1.8U 后的位置，避开墙体、预警、怪物、箭矢和玩家挥砍。
  function aiEscapeDirection(f, threatInfo, p, now, s) {
    const dirs = [];
    const seen = new Set();
    const addDir = (x, y) => {
      const v = normVec(x, y);
      if (v.l < 0.5) return;
      const key = `${Math.round(v.x * 20)},${Math.round(v.y * 20)}`;
      if (seen.has(key)) return;
      seen.add(key);
      dirs.push(v);
    };

    addDir(threatInfo.vector.x, threatInfo.vector.y);
    for (const t of threatInfo.threats) {
      const away = normVec(f.x - t.x, f.y - t.y);
      addDir(away.x, away.y);
      addDir(-away.y, away.x);
      addDir(away.y, -away.x);
    }
    for (let i = 0; i < 16; i++) {
      const a = (TAU * i) / 16;
      addDir(Math.cos(a), Math.sin(a));
    }

    let best = null;
    for (const dir of dirs) {
      const wx = f.x + dir.x * 1.8;
      const wy = f.y + dir.y * 1.8;
      if (!aiPointSafe(f, wx, wy, 0.18)) continue;
      let score = 0;
      for (const t of threatInfo.threats) {
        const d = Math.hypot(wx - t.x, wy - t.y);
        if (t.type === 'warning' || t.type === 'spin') {
          const r = (t.r || 0) + f.radius + 0.25;
          if (d < r) score -= 180;
          else score += Math.min(d, 5) * 4.5;
        } else if (t.type === 'monster') {
          if (d < (t.r || 0.6) + f.radius + 0.3) score -= 110;
          else score += Math.min(d, 3.5) * 3;
        } else if (t.type === 'arrow') {
          const ax = t.x + t.vx * 0.42;
          const ay = t.y + t.vy * 0.42;
          if (Math.hypot(wx - ax, wy - ay) < f.radius + 0.55) score -= 105;
        } else if (t.type === 'player') {
          const px = wx - p.x;
          const py = wy - p.y;
          const pd = Math.hypot(px, py);
          if (pd < 2.75 && Math.abs(angleDiff(Math.atan2(py, px), p.facing)) < 1.05) {
            score -= 95;
          }
        }
      }
      if (s.eLow) score += Math.hypot(wx - p.x, wy - p.y) * 4.5;
      const dashX = f.x + dir.x * 4.6;
      const dashY = f.y + dir.y * 4.6;
      const dashSafe = aiPointSafe(f, dashX, dashY, 0.05);
      if (dashSafe) score += 2;
      score += rand(-1.2, 1.2);
      if (!best || score > best.score) best = { dir, score, dashSafe };
    }
    return best;
  }

  function aiAttackPlanFor(tactic, s) {
    if (tactic === 'punish' || tactic === 'counter') return 3;
    if (tactic === 'finish') return 3;
    if (tactic === 'pressure') return 2;
    if (tactic === 'bait') return s.pShield ? 0 : 1;
    if (tactic === 'disengage') return s.pLow && s.d < 2.2 ? 1 : 0;
    return s.d < 2.2 ? 1 : 2;
  }

  function aiPlanCooldown(tactic) {
    if (tactic === 'finish') return 0.38;
    if (tactic === 'punish' || tactic === 'counter') return 0.45;
    if (tactic === 'pressure') return 0.62;
    if (tactic === 'bait') return 1.05;
    if (tactic === 'disengage') return 1.2;
    return 0.78;
  }

  function pickAiStyle(e, now) {
    const ai = e.ai;
    if (now < ai.nextStyleAt) return;
    const F = aiFlags();
    const tactic = ai.tactic || 'probe';
    let style = 'orbit';
    let range = 2.4;
    if (tactic === 'finish' || tactic === 'punish' || tactic === 'counter') {
      style = 'press';
      range = rand(1.48, 1.72);
    } else if (tactic === 'pressure') {
      style = Math.random() < 0.65 ? 'press' : 'orbit';
      range = rand(1.85, 2.15);
    } else if (tactic === 'bait' && F.bait) {
      style = 'feint';
      range = rand(2.45, 2.85);
    } else if (tactic === 'disengage') {
      style = 'orbit';
      range = rand(3.25, 3.8);
    } else {
      style = F.bait && Math.random() < 0.4 ? 'feint' : 'orbit';
      range = rand(2.15, 2.65);
    }
    ai.style = style;
    ai.preferredRange = range;
    ai.nextStyleAt = now + rand(1.2, 2.0);
    ai.feintBack = false;
    ai.feintFlipAt = now + rand(0.3, 0.45);
  }

  // 判断附近怪物是否值得主动清理。玩家离得远、怪物数量可控时，
  // AI 会把怪物当成可以被拉扯清掉的目标，而不是永远只逃。
  function aiMonsterSituation(e, p, now, s) {
    const near = game.monsters.filter((m) => !m.dead && dist(e, m) <= 9);
    if (!near.length) return 'none';
    const playerFar = s.d > 6.0 || (isMazeMap() && !s.pVisible);
    if (!playerFar) return 'none';

    const boss = near.find((m) => m.kind === 'boss');
    const bossDanger = !!boss && (boss.airborne || boss.action === 'spin'
      || boss.action === 'windup' || boss.action === 'active');
    const normals = near.filter((m) => m.kind === 'normal' || m.kind === 'archer').length;

    if (e.hp < 60) return 'evade';
    if (normals >= 3) return 'evade';
    if (boss && (bossDanger || normals >= 1 || near.length >= 2)) return 'evade';
    if (boss && boss.hp > 70) return 'evade';
    return 'clear';
  }

  function aiClearMonsters(e, p, now, s, threatInfo) {
    if (s.d < 5.6) return false; // 玩家重新靠近，立刻回到对人战斗
    let target = null;
    let best = 9;
    for (const m of game.monsters) {
      if (m.dead) continue;
      const d = dist(e, m);
      if (d < best) {
        best = d;
        target = m;
      }
    }
    if (!target) return false;
    const ai = e.ai;
    ai.monsterMode = 'clear';
    ai.comboLimit = 0;
    ai.attackPlanUntil = 0;
    ai.monsterKiteUntil = Math.max(ai.monsterKiteUntil || 0, 0);
    const away = normVec(e.x - target.x, e.y - target.y);
    const toward = normVec(target.x - e.x, target.y - e.y);
    const perp = { x: -toward.y, y: toward.x };
    e.facing = Math.atan2(target.y - e.y, target.x - e.x);

    const imminent = (target.action === 'windup' || target.action === 'active')
      && best < 2.3;
    if (imminent) {
      if (!e.shieldActive && now >= e.shieldReadyAt && Math.random() < 0.55) {
        tryActivateShield(e, now, { silent: true });
      }
      ai.monsterKiteUntil = now + 0.28;
      ai.moveX = away.x * 0.85 + perp.x * 0.35;
      ai.moveY = away.y * 0.85 + perp.y * 0.35;
      ai.run = false;
      ai.navX = e.x + ai.moveX * 4;
      ai.navY = e.y + ai.moveY * 4;
      return true;
    }

    if (now < ai.monsterKiteUntil) {
      ai.moveX = ai.monsterKiteX || away.x;
      ai.moveY = ai.monsterKiteY || away.y;
      ai.run = false;
      ai.navX = e.x + ai.moveX * 3;
      ai.navY = e.y + ai.moveY * 3;
      return true;
    }

    if (best <= 2.2 && now >= ai.nextMonsterAttackAt) {
      if (tryStartAttack(e, now)) {
        ai.nextMonsterAttackAt = now + 0.42;
        ai.monsterKiteUntil = now + rand(0.34, 0.56);
        ai.monsterKiteX = away.x;
        ai.monsterKiteY = away.y;
        return true;
      }
    }

    ai.moveX = toward.x;
    ai.moveY = toward.y;
    ai.run = best > 2.8;
    ai.navX = target.x;
    ai.navY = target.y;
    return true;
  }

  function updateEnemy(dt, now) {
    const e = game.enemy;
    if (!e || e.dead) return;
    const p = game.player;
    if (!p || p.dead) return;

    updateHeal(e, dt, now);
    updateShield(e, now);

    const flags = aiFlags();
    let aimTarget = p;
    const arrow = flags.threatEscape ? findIncomingArrow(e) : null;
    if (arrow) aimTarget = { x: arrow.x, y: arrow.y };
    const desired = Math.atan2(aimTarget.y - e.y, aimTarget.x - e.x);
    e.facing = approachAngle(e.facing, desired, flags.aimTurn * dt);

    if (!e.ai) {
      e.ai = {
        thinkAt: 0, moveX: 0, moveY: 0, run: false, strafeDir: 1,
        nextStrafeFlip: 0, dashCdUntil: 0, lastHealTry: 0,
        lastSeenX: 0, lastSeenY: 0, lastSeenAt: -999,
        patrolX: 0, patrolY: 0, patrolAt: 0, patrolStarted: false,
        style: 'press', nextStyleAt: 0, preferredRange: 2.0,
        feintBack: false, feintFlipAt: 0, nextDashIn: 0, nextDashOut: 0,
        tactic: 'probe', nextTacticAt: 0, comboLimit: 0,
        attackPlanUntil: 0, nextAttackAt: 0,
        evadeUntil: 0, evadeX: 0, evadeY: 0, lastTacticSeen: '',
        monsterMode: 'none', monsterKiteUntil: 0,
        monsterKiteX: 0, monsterKiteY: 0, nextMonsterAttackAt: 0,
        farmUntil: 0, objective: 'kill'
      };
    }
    const ai = e.ai;
    if (ai.tactic === undefined) ai.tactic = 'probe';
    if (ai.nextTacticAt === undefined) ai.nextTacticAt = 0;
    if (ai.comboLimit === undefined) ai.comboLimit = 0;
    if (ai.attackPlanUntil === undefined) ai.attackPlanUntil = 0;
    if (ai.nextAttackAt === undefined) ai.nextAttackAt = 0;
    if (ai.monsterKiteUntil === undefined) ai.monsterKiteUntil = 0;
    if (ai.nextMonsterAttackAt === undefined) ai.nextMonsterAttackAt = 0;
    if (ai.monsterMode === undefined) ai.monsterMode = 'none';
    if (ai.farmUntil === undefined) ai.farmUntil = 0;
    if (ai.objective === undefined) ai.objective = 'kill';

    if (now >= ai.thinkAt) {
      aiThink(e, p, now);
      ai.thinkAt = now + flags.thinkInterval;
    }

    if (flags.laser && isOrbStage() && e.laserCharges > 0 && now >= e.laserBeamUntil && now >= e.stunUntil) {
      const d = dist(e, p);
      if (d <= CFG.LASER.length + 0.6 && (!isMazeMap() || mazeLineClear(e.x, e.y, p.x, p.y))) {
        e.facing = Math.atan2(p.y - e.y, p.x - e.x);
        tryFireLaser(e, now);
      }
    }

    let mv = normVec(ai.moveX, ai.moveY);
    if (isMazeMap() && (ai.navX !== undefined || ai.navY !== undefined)) {
      const navX = ai.navX !== undefined ? ai.navX : e.x;
      const navY = ai.navY !== undefined ? ai.navY : e.y;
      if (!mazeLineClear(e.x, e.y, navX, navY)) {
        const wp = mazeNextWaypoint(e, navX, navY, now);
        mv = normVec(wp.x - e.x, wp.y - e.y);
      }
    }
    updateResourcesAndMove(e, dt, now, mv.x, mv.y, ai.run);

    if (now < e.stunUntil) return;
    const d = dist(e, p);
    const angleToP = Math.atan2(p.y - e.y, p.x - e.x);
    const pVisible = !isMazeMap() || mazeLineClear(e.x, e.y, p.x, p.y);
    const facingTarget = pVisible
      && Math.abs(angleDiff(angleToP, e.facing)) <= 0.62
      && d <= CFG.PLAYER.attackRange + 0.08;

    if (ai.comboLimit > 0 && now >= ai.attackPlanUntil) {
      ai.comboLimit = 0;
      ai.attackPlanUntil = 0;
      e.attackChain = 0;
      e.chainExpireAt = 0;
      ai.nextAttackAt = now + 0.35;
    }

    const planActive = ai.comboLimit > 0 && now < ai.attackPlanUntil;
    if (facingTarget && planActive) {
      if (tryStartAttack(e, now)) {
        ai.comboLimit--;
        if (ai.comboLimit <= 0) {
          ai.attackPlanUntil = 0;
          e.attackChain = 0;
          e.chainExpireAt = 0;
          ai.nextAttackAt = now + aiPlanCooldown(ai.tactic) * flags.attackGap;
        }
      }
    } else if (!planActive && flags.monsterAttacks && now >= ai.evadeUntil
      && now >= (ai.monsterKiteUntil || 0)) {
      const nearMonster = nearestThreatMonster(e, 2.3);
      if (nearMonster) {
        const a = Math.atan2(nearMonster.y - e.y, nearMonster.x - e.x);
        if (Math.abs(angleDiff(a, e.facing)) <= 0.7
          && (!isMazeMap() || mazeLineClear(e.x, e.y, nearMonster.x, nearMonster.y))) tryStartAttack(e, now);
      }
    }

    if (now > e.chainExpireAt && now > e.attackReadyAt && now >= e.comboLockUntil) {
      e.attackChain = 0;
      if (now > e.comboDisplayUntil) e.comboDisplayUntil = 0;
    }
    if (now > e.comboDisplayUntil) e.comboDisplayUntil = 0;
  }

  function aiThink(e, p, now) {
    const ai = e.ai;
    const F = aiFlags();
    const s = aiReadSituation(e, p, now);
    const killWindow = F.killWindow && aiHasKillWindow(s);
    ai.objective = killWindow ? 'kill' : (s.eLow ? 'survive' : 'pressure');
    let moveX = 0;
    let moveY = 0;
    let run = false;

    if (now > ai.nextStrafeFlip) {
      ai.strafeDir *= -1;
      ai.nextStrafeFlip = now + rand(0.55, 1.35);
    }
    if (now >= ai.nextTacticAt && F.tactics) {
      ai.tactic = chooseAiTactic(e, p, now, s);
      ai.nextTacticAt = now + rand(0.25, 0.5);
    }
    // 局势突变时立即切战术，不等下一次常规评估。
    if (F.tactics) {
      if (s.pShield && F.bait) ai.tactic = 'bait';
      else if (s.pStunned && s.d < 2.9 && F.killWindow) ai.tactic = 'punish';
      else if (s.pAttacking && s.d < 2.8 && F.counter) ai.tactic = 'counter';
      // 出现击杀窗口时直接压上，不再等下一次常规战术轮询。
      if (killWindow && !s.pAttacking && !s.pStunned) {
        ai.tactic = s.pLow ? 'finish' : 'punish';
        ai.nextTacticAt = now + 0.22;
      }
    } else {
      ai.tactic = 'probe';
    }
    if (ai.lastTacticSeen !== ai.tactic) {
      ai.lastTacticSeen = ai.tactic;
      ai.nextStyleAt = 0;
    }
    if (F.tactics) pickAiStyle(e, now);

    const threatInfo = F.threatEscape ? aiThreatAssessment(e, now, p) : null;
    let monsterMode = F.clearMonsters ? aiMonsterSituation(e, p, now, s) : 'none';
    // 清怪只是临时手段，不能忘了最终目标。击杀窗口优先，清怪最多持续 2.2s。
    if (killWindow) {
      monsterMode = 'none';
      ai.farmUntil = 0;
    } else if (monsterMode === 'clear') {
      if (!ai.farmUntil) ai.farmUntil = now + 2.2;
      if (now > ai.farmUntil) {
        monsterMode = 'none';
        ai.farmUntil = 0;
      }
    } else {
      ai.farmUntil = 0;
    }
    ai.monsterMode = monsterMode;
    const onlyMonsterThreats = !!threatInfo
      && threatInfo.threats.every((t) => t.type === 'monster');
    if (monsterMode === 'clear'
      && (!threatInfo || onlyMonsterThreats)
      && aiClearMonsters(e, p, now, s, threatInfo)) {
      return;
    }
    if (monsterMode === 'evade' && !threatInfo) {
      const threatMonster = nearestThreatMonster(e, 9);
      if (threatMonster) {
        const away = normVec(e.x - threatMonster.x, e.y - threatMonster.y);
        const side = { x: -away.y * ai.strafeDir, y: away.x * ai.strafeDir };
        ai.moveX = away.x * 0.8 + side.x * 0.3;
        ai.moveY = away.y * 0.8 + side.y * 0.3;
        ai.run = e.stamina > 18;
        return;
      }
    }
    if (threatInfo) {
      const onlyPlayer = threatInfo.threats.every((t) => t.type === 'player');

      // 面对玩家挥砍：不等战术轮询，有盾立即盾反，没有盾才脱离。
      if (onlyPlayer && s.d < 2.9) {
        if (!e.shieldActive && now >= e.shieldReadyAt && F.shield) {
          tryActivateShield(e, now, { silent: true });
        }
        if (e.shieldActive) {
          ai.comboLimit = 3;
          ai.attackPlanUntil = now + 1.2;
          const toward = normVec(p.x - e.x, p.y - e.y);
          const perp = { x: -toward.y * ai.strafeDir, y: toward.x * ai.strafeDir };
          ai.moveX = perp.x * 0.45;
          ai.moveY = perp.y * 0.45;
          ai.run = false;
          return;
        }
      }

      let escape = null;
      if (now < ai.evadeUntil && (ai.evadeX || ai.evadeY)) {
        const held = { x: ai.evadeX, y: ai.evadeY };
        if (aiPointSafe(e, e.x + held.x * 1.8, e.y + held.y * 1.8, 0.18)) {
          escape = {
            dir: held,
            score: 0,
            dashSafe: aiPointSafe(e, e.x + held.x * 4.6, e.y + held.y * 4.6, 0.05)
          };
        }
      }
      if (!escape) {
        escape = aiEscapeDirection(e, threatInfo, p, now, s);
        if (escape) {
          ai.evadeX = escape.dir.x;
          ai.evadeY = escape.dir.y;
          ai.evadeUntil = now + rand(0.24, 0.38);
        }
      }
      // 被近战怪贴身/起手时，直接沿远离该怪的方向脱身，避免被追着绕圈。
      const monsterThreat = threatInfo.threats.find((t) => t.type === 'monster');
      if (monsterThreat) {
        const away = normVec(e.x - monsterThreat.x, e.y - monsterThreat.y);
        if (away.l > 0.1
          && aiPointSafe(e, e.x + away.x * 1.8, e.y + away.y * 1.8, 0.18)) {
          escape = {
            dir: { x: away.x, y: away.y },
            score: 0,
            dashSafe: aiPointSafe(e, e.x + away.x * 4.6, e.y + away.y * 4.6, 0.05)
          };
          ai.evadeX = away.x;
          ai.evadeY = away.y;
          ai.evadeUntil = now + rand(0.28, 0.42);
        }
      }
      const dir = escape ? escape.dir : threatInfo.vector;
      const urgent = threatInfo.urgency;
      const hasWarning = threatInfo.threats.some((t) => t.type === 'warning' || t.type === 'spin');
      const hasArrow = threatInfo.threats.some((t) => t.type === 'arrow');

      if (!e.shieldActive && now >= e.shieldReadyAt && F.shield && urgent >= 0.74
        && (!escape || escape.score < -65 || e.stamina < CFG.PLAYER.dashCost + 8
          || s.eRatio < 0.42 || (hasWarning && urgent > 0.9)
          || (hasArrow && urgent > 0.86))) {
        tryActivateShield(e, now, { silent: true });
      }

      let dashed = false;
      if (escape && escape.dashSafe && F.dash && urgent >= 0.62
        && e.stamina >= CFG.PLAYER.dashCost && now >= ai.dashCdUntil
        && Math.random() < 0.88) {
        if (performDash(e, dir.x, dir.y, now)) {
          ai.dashCdUntil = now + 1.1;
          dashed = true;
        }
      }
      if (!dashed) {
        moveX = dir.x;
        moveY = dir.y;
        run = e.stamina > 14;
      }
      ai.comboLimit = 0;
      ai.attackPlanUntil = 0;
      ai.moveX = moveX;
      ai.moveY = moveY;
      ai.run = run;
      ai.navX = e.x + moveX * 6;
      ai.navY = e.y + moveY * 6;
      return;
    }

    // 迷宫迷雾：AI 只能依据自身 4.5U 视野内的真实位置行动；
    // 失去视野后会先追到最后目击点，再在迷宫内巡逻。怪物不受此限制。
    if (isMazeMap()) {
      const visible = s.pVisible && s.d <= CFG.MAZE.visionRadius;
      if (visible) {
        ai.lastSeenX = p.x;
        ai.lastSeenY = p.y;
        ai.lastSeenAt = now;
      }
      if (!visible) {
        if (now - ai.lastSeenAt <= 5.0) {
          const remain = Math.hypot(ai.lastSeenX - e.x, ai.lastSeenY - e.y);
          if (remain > 1.2) {
            const toward = normVec(ai.lastSeenX - e.x, ai.lastSeenY - e.y);
            ai.moveX = toward.x;
            ai.moveY = toward.y;
            ai.run = e.stamina > 25;
            ai.navX = ai.lastSeenX;
            ai.navY = ai.lastSeenY;
            return;
          }
          ai.lastSeenAt = 0;
        }
        if (now > ai.patrolAt || Math.hypot(ai.patrolX - e.x, ai.patrolY - e.y) < 1.4) {
          if (!ai.patrolStarted) {
            const center = mazeCellCenter(10, 10);
            ai.patrolX = center.x;
            ai.patrolY = center.y;
            ai.patrolStarted = true;
          } else {
            const pt = mazeRandomOpenPoint();
            ai.patrolX = pt.x;
            ai.patrolY = pt.y;
          }
          ai.patrolAt = now + 5.0;
        }
        const toward = normVec(ai.patrolX - e.x, ai.patrolY - e.y);
        ai.moveX = toward.x;
        ai.moveY = toward.y;
        ai.run = false;
        ai.navX = ai.patrolX;
        ai.navY = ai.patrolY;
        return;
      }
    }

    if (s.eRatio < 0.62 && !e.healActive && now >= e.healCdUntil && now >= e.stunUntil) {
      if (Math.random() < 0.85) tryHeal(e, now);
    }
    if (e.healActive && s.eRatio < 0.64) ai.tactic = 'disengage';

    if (s.pAttacking && s.d < 3.2 && now >= e.shieldReadyAt && !e.shieldActive && F.shield) {
      if (ai.tactic === 'counter' || ai.tactic === 'finish' || Math.random() < 0.3) {
        tryActivateShield(e, now, { silent: true });
      }
    }

    const toward = normVec(p.x - e.x, p.y - e.y);
    const perp = { x: -toward.y * ai.strafeDir, y: toward.x * ai.strafeDir };

    if (F.straightChase && ai.tactic !== 'disengage') {
      // 宝宝难度：不绕圈、不假动作，直接贴着玩家走并挥砍。
      ai.style = 'press';
      ai.preferredRange = 1.45;
      moveX = toward.x;
      moveY = toward.y;
      ai.navX = p.x;
      ai.navY = p.y;
      run = false;
    } else if (ai.tactic === 'disengage') {
      const away = normVec(e.x - p.x, e.y - p.y);
      if (s.d < 3.8 || s.eLow) {
        moveX = away.x;
        moveY = away.y;
        run = e.stamina > 20;
      } else {
        moveX = perp.x * 0.9;
        moveY = perp.y * 0.9;
      }
      ai.navX = e.x + away.x * 6;
      ai.navY = e.y + away.y * 6;
      if (s.d < 2.2 && e.stamina >= CFG.PLAYER.dashCost
        && F.dash && now >= ai.nextDashOut && now >= ai.dashCdUntil
        && Math.random() < 0.55) {
        if (performDash(e, away.x, away.y, now)) {
          ai.nextDashOut = now + rand(1.6, 2.8);
          ai.dashCdUntil = now + 1.1;
        }
      }
    } else {
      if (ai.style === 'feint' && now >= ai.feintFlipAt) {
        ai.feintBack = !ai.feintBack;
        ai.feintFlipAt = now + rand(0.28, 0.48);
      }
      if (s.d > ai.preferredRange + 0.32) {
        moveX = toward.x;
        moveY = toward.y;
        ai.navX = p.x;
        ai.navY = p.y;
        if (s.d > 5.8 && e.stamina > 30) run = true;
        if (s.d > 3.1 && s.d < 7.2 && e.stamina >= CFG.PLAYER.dashCost
          && F.dash && now >= ai.nextDashIn && now >= ai.dashCdUntil
          && (ai.style === 'press' || ai.style === 'feint')
          && Math.random() < 0.36) {
          if (performDash(e, toward.x, toward.y, now)) {
            ai.nextDashIn = now + rand(2.0, 3.4);
            ai.dashCdUntil = now + 1.3;
          }
        }
      } else if (s.d < ai.preferredRange - 0.32) {
        moveX = -toward.x + perp.x * 0.25;
        moveY = -toward.y + perp.y * 0.25;
        ai.navX = e.x + moveX * 4;
        ai.navY = e.y + moveY * 4;
        if (s.pAttacking && s.d < 2.0 && e.stamina >= CFG.PLAYER.dashCost
          && F.dash && now >= ai.nextDashOut && now >= ai.dashCdUntil
          && Math.random() < 0.34) {
          if (performDash(e, -toward.x, -toward.y, now)) {
            ai.nextDashOut = now + rand(2.2, 3.6);
            ai.dashCdUntil = now + 1.2;
          }
        }
      } else if (ai.style === 'feint') {
        const sign = ai.feintBack ? -1 : 1;
        moveX = toward.x * sign * 0.78 + perp.x * 0.28;
        moveY = toward.y * sign * 0.78 + perp.y * 0.28;
        ai.navX = e.x + moveX * 4;
        ai.navY = e.y + moveY * 4;
      } else if (ai.style === 'press') {
        moveX = toward.x * 0.28 + perp.x * 0.4;
        moveY = toward.y * 0.28 + perp.y * 0.4;
        ai.navX = p.x;
        ai.navY = p.y;
      } else {
        moveX = perp.x * 0.95 + toward.x * (s.pAttacking ? -0.45 : 0.08);
        moveY = perp.y * 0.95 + toward.y * (s.pAttacking ? -0.45 : 0.08);
        ai.navX = e.x + moveX * 4;
        ai.navY = e.y + moveY * 4;
      }
    }

    if (ai.comboLimit > 0 && now >= ai.attackPlanUntil) {
      ai.comboLimit = 0;
      ai.attackPlanUntil = 0;
      ai.nextAttackAt = now + 0.35;
    }
    if (s.pVisible && s.d <= 3.25 && ai.comboLimit <= 0 && now >= ai.nextAttackAt) {
      const limit = Math.min(aiAttackPlanFor(ai.tactic, s), F.comboCap);
      if (limit > 0) {
        ai.comboLimit = limit;
        ai.attackPlanUntil = now + 1.3;
      }
    }

    const c = normVec(e.x, e.y);
    const centerDist = Math.hypot(e.x, e.y);
    if (!isMazeMap() && centerDist > CFG.ARENA_R - 4.5) {
      moveX += -c.x * 1.4;
      moveY += -c.y * 1.4;
      run = true;
    }

    const mv = normVec(moveX, moveY);
    ai.moveX = mv.x;
    ai.moveY = mv.y;
    ai.run = run;
  }

  // =========================================================================
  // 9. 怪物
  // =========================================================================
  function aliveMonsterCount(kind) {
    let n = 0;
    for (const m of game.monsters) {
      if (!m.dead && m.kind === kind) n++;
    }
    return n;
  }

  function spawnMonster(kind, now = game.now) {
    if (game.state !== 'playing') return null;
    if (isMazeMap() && kind === 'archer') return null;
    const cfg = kind === 'normal' ? CFG.NORMAL : kind === 'archer' ? CFG.ARCHER : CFG.BOSS;
    if (aliveMonsterCount(kind) >= cfg.maxCount) return null;

    const spawn = isMazeMap() ? mazeRandomSpawnPoint() : { x: 0, y: 0 };
    const m = {
      kind,
      x: spawn.x,
      y: spawn.y,
      facing: rand(0, TAU),
      radius: cfg.radius,
      maxHp: cfg.hp,
      hp: cfg.hp,
      speed: cfg.speed,
      damage: cfg.damage,
      dead: false,
      deathAt: 0,
      hitFlashUntil: 0,
      invulnUntil: now + 0.5,
      spawnAt: now,
      stunUntil: 0,
      action: 'idle',
      actionEnd: 0,
      windupStart: 0,
      attackReadyAt: now + 0.8,
      target: null,
      seed: rand(0, TAU),
      // BOSS 专属
      airborne: false,
      landAt: 0,
      landing: null,
      skill1ReadyAt: kind === 'boss' ? now + CFG.BOSS.slamFirst : 0,
      skill2ReadyAt: kind === 'boss' ? now + CFG.BOSS.spinFirst : 0,
      spinEnd: 0,
      spinTicks: 0,
      nextSpinTick: 0
    };
    game.monsters.push(m);

    addEffect({ type: 'spawn', x: m.x, y: m.y, r: cfg.radius * 2.2, dur: 0.65, color: kind === 'boss' ? '#c08cff' : kind === 'archer' ? '#8ef0b2' : '#ff9b7f' });
    addBurst(m.x, m.y, kind === 'boss' ? '#c08cff' : '#ffb08b', kind === 'boss' ? 24 : 10, 5);

    if (kind === 'boss') {
      announce('BOSS 降 临', isMazeMap() ? '迷宫刷新 · 跳跃砸地 / 旋转追击' : '中心点刷新 · 跳跃砸地 / 旋转追击', 'danger', 1900);
      showToast('BOSS 已刷新：200 生命 · 范围技能可被护盾抵挡一次', 'danger');
      Sound.boss();
      game.shake = Math.max(game.shake, 0.6);
    } else if (kind === 'archer') {
      showToast('弓箭精英怪已刷新：远程箭矢可被护盾抵挡', 'warn');
      Sound.tone(280, 0.25, 'triangle', 0.09, 420);
    } else {
      Sound.tone(210, 0.12, 'sawtooth', 0.05, 160);
    }
    return m;
  }

  function updateSpawns(dt, now) {
    if (game.time >= game.timers.normal) {
      game.timers.normal += CFG.NORMAL.spawnEvery;
      if (aliveMonsterCount('normal') < CFG.NORMAL.maxCount) spawnMonster('normal', now);
    }
    if (game.time >= game.timers.archer) {
      game.timers.archer += CFG.ARCHER.spawnEvery;
      if (aliveMonsterCount('archer') < CFG.ARCHER.maxCount) spawnMonster('archer', now);
    }
    if (game.time >= game.timers.boss) {
      game.timers.boss += CFG.BOSS.spawnEvery;
      if (aliveMonsterCount('boss') < CFG.BOSS.maxCount) spawnMonster('boss', now);
    }

    for (let i = game.respawnQueue.length - 1; i >= 0; i--) {
      const r = game.respawnQueue[i];
      if (now >= r.at) {
        game.respawnQueue.splice(i, 1);
        if (aliveMonsterCount('normal') < CFG.NORMAL.maxCount) spawnMonster('normal', now);
      }
    }
  }

  function moveTowards(entity, tx, ty, speed, dt, stopDistance = 0) {
    if (isMazeMap()) {
      const wp = mazeNextWaypoint(entity, tx, ty, game.now);
      tx = wp.x;
      ty = wp.y;
    }
    const dx = tx - entity.x;
    const dy = ty - entity.y;
    const d = Math.hypot(dx, dy);
    if (d <= stopDistance + 0.001) return;
    const step = Math.min(d - stopDistance, speed * dt);
    if (step <= 0) return;
    entity.x += (dx / d) * step;
    entity.y += (dy / d) * step;
    clampEntityToMap(entity);
  }

  function updateMonsters(dt, now) {
    for (const m of game.monsters) {
      if (m.dead) continue;
      if (m.kind === 'normal') updateNormalMonster(m, dt, now);
      else if (m.kind === 'archer') updateArcherMonster(m, dt, now);
      else if (m.kind === 'boss') updateBossMonster(m, dt, now);
    }

    for (let i = game.monsters.length - 1; i >= 0; i--) {
      const m = game.monsters[i];
      if (m.dead && now - m.deathAt > 1.1) game.monsters.splice(i, 1);
    }
  }

  function updateNormalMonster(m, dt, now) {
    if (now < m.stunUntil) return;
    if (m.action === 'windup') {
      if (now >= m.actionEnd) {
        // 前摇结束进入 0.1s 攻击判定窗口；期间只结算一次命中。
        m.action = 'active';
        m.actionEnd = now + CFG.NORMAL.active;
        m.activeHit = false;
      }
      return;
    }
    if (m.action === 'active') {
      const target = m.target;
      if (!m.activeHit && target && !target.dead && dist(m, target) <= CFG.NORMAL.attackRange
        && (!isMazeMap() || mazeLineClear(m.x, m.y, target.x, target.y))) {
        m.activeHit = true;
        applyDamage(target, CFG.NORMAL.damage, m, {
          stun: CFG.NORMAL.hitStun,
          blockable: true,
          sourcePos: { x: m.x, y: m.y }
        }, now);
        checkMatchEnd(now);
      }
      if (now >= m.actionEnd) m.action = 'idle';
      return;
    }

    const target = nearestLivingPlayer(m);
    if (!target) return;
    m.target = target;
    const desired = Math.atan2(target.y - m.y, target.x - m.x);
    m.facing = approachAngle(m.facing, desired, 6.5 * dt);
    const d = dist(m, target);

    if (d <= CFG.NORMAL.attackRange && now >= m.attackReadyAt
      && (!isMazeMap() || mazeLineClear(m.x, m.y, target.x, target.y))) {
      m.action = 'windup';
      m.windupStart = now;
      m.actionEnd = now + CFG.NORMAL.windup;
      m.attackReadyAt = now + CFG.NORMAL.attackInterval;
      return;
    }

    if (d > 1.0) moveTowards(m, target.x, target.y, CFG.NORMAL.speed, dt, 1.0);
  }

  function updateArcherMonster(m, dt, now) {
    if (now < m.stunUntil) return;
    if (m.action === 'windup') {
      if (now >= m.actionEnd) {
        const a = Math.atan2((m.target ? m.target.y : 0) - m.y, (m.target ? m.target.x : 0) - m.x);
        m.facing = a;
        // 精英怪对双方玩家都保持敌意：每次拉弓向所有存活玩家各射出一箭。
        for (const target of [game.player, game.enemy]) {
          if (!target || target.dead) continue;
          if (dist(m, target) > CFG.ARCHER.range) continue;
          const angle = Math.atan2(target.y - m.y, target.x - m.x);
          fireArrow(m, angle, now);
        }
        m.action = 'idle';
      }
      return;
    }

    const target = nearestLivingPlayer(m);
    if (!target) return;
    m.target = target;
    const d = dist(m, target);
    const desired = Math.atan2(target.y - m.y, target.x - m.x);
    m.facing = approachAngle(m.facing, desired, 5.2 * dt);

    if (d <= CFG.ARCHER.range && now >= m.attackReadyAt) {
      m.action = 'windup';
      m.windupStart = now;
      m.actionEnd = now + CFG.ARCHER.windup;
      m.attackReadyAt = now + CFG.ARCHER.attackInterval;
      return;
    }

    // 主动远离玩家：同时对双方计算排斥力，避免在两人之间来回切换目标而原地抖动。
    const threats = [game.player, game.enemy].filter((p) => p && !p.dead);
    if (!threats.length) return;
    let fx = 0;
    let fy = 0;
    for (const p of threats) {
      const dx = m.x - p.x;
      const dy = m.y - p.y;
      const pd = Math.max(0.01, Math.hypot(dx, dy));
      const weight = 1 / Math.max(2.5, pd);
      fx += (dx / pd) * weight;
      fy += (dy / pd) * weight;
    }
    let flee = normVec(fx, fy);
    if (flee.l < 0.05) {
      // 两名玩家分居两侧且距离相等时，沿两人连线的稳定切线撤离。
      let axis = normVec(
        threats[1] ? threats[1].x - threats[0].x : 1,
        threats[1] ? threats[1].y - threats[0].y : 0
      );
      if (axis.l < 1e-4) axis = { x: 1, y: 0, l: 1 };
      const sign = m.seed < Math.PI ? 1 : -1;
      flee = { x: -axis.y * sign, y: axis.x * sign, l: 1 };
    }

    const edge = Math.hypot(m.x, m.y);
    if (edge > CFG.ARENA_R - 4.5) {
      const c = normVec(m.x, m.y);
      const tangent = Math.random() < 0.5
        ? { x: -c.y, y: c.x }
        : { x: c.y, y: -c.x };
      flee = normVec(flee.x * 0.35 - c.x * 1.5 + tangent.x * 0.9, flee.y * 0.35 - c.y * 1.5 + tangent.y * 0.9);
    }
    m.x += flee.x * CFG.ARCHER.speed * dt;
    m.y += flee.y * CFG.ARCHER.speed * dt;
    clampToArena(m);
  }

  function fireArrow(archer, angle, now) {
    const speed = CFG.ARCHER.arrowSpeed;
    game.arrows.push({
      x: archer.x + Math.cos(angle) * 0.9,
      y: archer.y + Math.sin(angle) * 0.9,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed,
      traveled: 0,
      maxTravel: CFG.ARCHER.range,
      angle,
      damage: CFG.ARCHER.damage,
      stun: CFG.ARCHER.hitStun,
      owner: archer,
      dead: false
    });
    addEffect({
      type: 'muzzle',
      x: archer.x + Math.cos(angle) * 0.8,
      y: archer.y + Math.sin(angle) * 0.8,
      angle,
      dur: 0.16,
      color: '#9be8b0'
    });
    Sound.tone(340, 0.1, 'triangle', 0.06, 540);
  }

  function updateArrows(dt, now) {
    for (const a of game.arrows) {
      if (a.dead) continue;
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.traveled += a.speed * dt;
      if (a.traveled > a.maxTravel || Math.hypot(a.x, a.y) > CFG.ARENA_R + 1) {
        a.dead = true;
        continue;
      }
      for (const target of [game.player, game.enemy]) {
        if (!target || target.dead) continue;
        if (distXY(a.x, a.y, target.x, target.y) <= target.radius + 0.24) {
          applyDamage(target, a.damage, a.owner, {
            stun: a.stun,
            blockable: true,
            sourcePos: { x: a.x, y: a.y }
          }, now);
          a.dead = true;
          addBurst(a.x, a.y, '#ffd27a', 5, 2.5);
          checkMatchEnd(now);
          break;
        }
      }
    }
    game.arrows = game.arrows.filter((a) => !a.dead);
  }

  function updateBossMonster(m, dt, now) {
    if (m.airborne) {
      if (now >= m.landAt) {
        landBoss(m, now);
      }
      return;
    }

    if (now < m.stunUntil) {
      if (m.action === 'spin') {
        m.nextSpinTick = Math.max(m.nextSpinTick, now + 0.1);
      }
      return;
    }

    if (m.action === 'spin') {
      if (now >= m.spinEnd) {
        m.action = 'idle';
        m.attackReadyAt = now + 0.6;
        return;
      }
      const target = nearestLivingPlayer(m);
      if (target) {
        m.target = target;
        m.facing = approachAngle(m.facing, Math.atan2(target.y - m.y, target.x - m.x), 8 * dt);
        moveTowards(m, target.x, target.y, CFG.BOSS.spinSpeed, dt, 0.8);
      }
      while (m.spinTicks < 6 && now >= m.nextSpinTick) {
        m.spinTicks += 1;
        m.nextSpinTick += CFG.BOSS.spinTick;
        for (const target of [game.player, game.enemy]) {
          if (!target || target.dead) continue;
          if (dist(m, target) <= CFG.BOSS.spinRadius + target.radius * 0.35
            && (!isMazeMap() || mazeLineClear(m.x, m.y, target.x, target.y))) {
            applyDamage(target, CFG.BOSS.spinDamage, m, {
              stun: CFG.BOSS.spinStun,
              blockable: false,
              sourcePos: { x: m.x, y: m.y }
            }, now);
          }
        }
        addEffect({ type: 'spinTick', x: m.x, y: m.y, r: CFG.BOSS.spinRadius, dur: 0.28, color: '#ff766b' });
        checkMatchEnd(now);
        if (game.state !== 'playing') return;
      }
      return;
    }

    if (m.action === 'windup') {
      if (now >= m.actionEnd) {
        const target = m.target;
        if (target && !target.dead && dist(m, target) <= CFG.BOSS.attackRange
          && (!isMazeMap() || mazeLineClear(m.x, m.y, target.x, target.y))) {
          applyDamage(target, CFG.BOSS.damage, m, {
            stun: CFG.BOSS.hitStun,
            blockable: true,
            sourcePos: { x: m.x, y: m.y }
          }, now);
          checkMatchEnd(now);
        }
        m.action = 'idle';
      }
      return;
    }

    if (now >= m.skill1ReadyAt) {
      startBossSlam(m, now);
      return;
    }
    if (now >= m.skill2ReadyAt) {
      startBossSpin(m, now);
      return;
    }

    const target = nearestLivingPlayer(m);
    if (!target) return;
    m.target = target;
    const desired = Math.atan2(target.y - m.y, target.x - m.x);
    m.facing = approachAngle(m.facing, desired, 4.4 * dt);
    const d = dist(m, target);
    const meleeRange = CFG.BOSS.attackRange;

    if (d <= meleeRange && now >= m.attackReadyAt
      && (!isMazeMap() || mazeLineClear(m.x, m.y, target.x, target.y))) {
      m.action = 'windup';
      m.windupStart = now;
      m.actionEnd = now + CFG.BOSS.windup;
      m.attackReadyAt = now + CFG.BOSS.attackInterval;
      return;
    }

    if (d > meleeRange * 0.72) {
      moveTowards(m, target.x, target.y, CFG.BOSS.speed, dt, meleeRange * 0.72);
    }
  }

  function startBossSlam(m, now) {
    const zones = [];
    if (isMazeMap()) {
      const clampZone = (point) => ({
        x: clamp(point.x, -(game.maze.half - CFG.BOSS.slamRadius - 0.5), game.maze.half - CFG.BOSS.slamRadius - 0.5),
        y: clamp(point.y, -(game.maze.half - CFG.BOSS.slamRadius - 0.5), game.maze.half - CFG.BOSS.slamRadius - 0.5),
        r: CFG.BOSS.slamRadius
      });
      zones.push(clampZone(mazeRandomOpenPoint()));
      for (const target of [game.player, game.enemy]) {
        if (!target || target.dead) continue;
        zones.push(clampZone(mazeSlamPointNear(target)));
        if (zones.length >= 3) break;
      }
      while (zones.length < 3) zones.push(clampZone(mazeRandomOpenPoint()));
    } else {
      const randomZone = () => {
        const a = rand(0, TAU);
        const r = Math.sqrt(Math.random()) * (CFG.ARENA_R - 6.5);
        return { x: Math.cos(a) * r, y: Math.sin(a) * r, r: CFG.BOSS.slamRadius };
      };
      zones.push(randomZone());
      for (const target of [game.player, game.enemy]) {
        if (!target || target.dead) continue;
        const a = rand(0, TAU);
        const r = rand(0, 2.2);
        const x = clamp(target.x + Math.cos(a) * r, -(CFG.ARENA_R - 5), CFG.ARENA_R - 5);
        const y = clamp(target.y + Math.sin(a) * r, -(CFG.ARENA_R - 5), CFG.ARENA_R - 5);
        zones.push({ x, y, r: CFG.BOSS.slamRadius });
        if (zones.length >= 3) break;
      }
      while (zones.length < 3) zones.push(randomZone());

      // 按圆形边界收束圆心，保证半径 4U 的预警圈完整落在地图内。
      const maxCenter = CFG.ARENA_R - CFG.BOSS.slamRadius - 0.5;
      for (const z of zones) {
        const length = Math.hypot(z.x, z.y);
        if (length > maxCenter) {
          const k = maxCenter / length;
          z.x *= k;
          z.y *= k;
        }
      }
    }

    const landing = zones[Math.floor(Math.random() * zones.length)];
    m.airborne = true;
    m.action = 'jump';
    m.landAt = now + CFG.BOSS.slamAirTime;
    m.landing = landing;
    m.skill1ReadyAt = now + CFG.BOSS.skillCooldown;
    m.stunUntil = 0;

    for (const z of zones) {
      game.warnings.push({
        x: z.x,
        y: z.y,
        r: z.r,
        start: now,
        end: now + CFG.BOSS.slamAirTime,
        owner: m,
        selected: z === landing
      });
    }
    announce('BOSS 跳跃砸地', '3 秒预警 · 离开橙色范围或瞬移躲避', 'danger', 1600);
    showToast('范围砸地 · 单次 30 伤害 · 护盾可抵挡一次', 'danger');
    Sound.tone(90, 0.4, 'sawtooth', 0.12, 55);
  }

  function landBoss(m, now) {
    const landing = m.landing;
    m.airborne = false;
    m.action = 'idle';
    m.landAt = 0;
    m.attackReadyAt = now + 0.8;
    game.warnings = game.warnings.filter((w) => w.owner !== m);
    if (!landing) return;

    m.x = landing.x;
    m.y = landing.y;
    clampEntityToMap(m);
    m.landing = null;

    addEffect({ type: 'slam', x: m.x, y: m.y, r: CFG.BOSS.slamRadius, dur: 0.65, color: '#ff6e5e' });
    addBurst(m.x, m.y, '#ff8a6c', 28, 8);
    game.shake = 1.15;
    game.flash = 0.42;
    Sound.slam();

    for (const target of [game.player, game.enemy]) {
      if (!target || target.dead) continue;
      if (distXY(target.x, target.y, m.x, m.y) <= CFG.BOSS.slamRadius + 0.001
        && (!isMazeMap() || mazeLineClear(m.x, m.y, target.x, target.y))) {
        applyDamage(target, CFG.BOSS.slamDamage, m, {
          stun: CFG.BOSS.slamStun,
          blockable: false,
          sourcePos: { x: m.x, y: m.y }
        }, now);
      }
    }
    checkMatchEnd(now);
  }

  function startBossSpin(m, now) {
    m.action = 'spin';
    m.spinEnd = now + CFG.BOSS.spinDuration;
    m.spinTicks = 0;
    m.nextSpinTick = now;
    m.skill2ReadyAt = now + CFG.BOSS.skillCooldown;
    m.stunUntil = 0;
    announce('BOSS 旋 转 攻 击', '持续 3 秒 · 追击最近玩家 · 护盾可抵挡一次', 'danger', 1500);
    showToast('旋转攻击：每 0.5 秒 10 伤害，共 6 次', 'danger');
    Sound.tone(140, 0.5, 'sawtooth', 0.14, 90);
  }

  function applySoftSeparation(dt) {
    const entities = [];
    if (game.player && !game.player.dead) entities.push(game.player);
    if (game.enemy && !game.enemy.dead) entities.push(game.enemy);
    for (const m of game.monsters) {
      if (!m.dead && !m.airborne) entities.push(m);
    }

    // 怪物之间以及与玩家之间的软碰撞，避免完全重叠
    for (let i = 0; i < game.monsters.length; i++) {
      const a = game.monsters[i];
      if (a.dead || a.airborne) continue;
      for (let j = i + 1; j < game.monsters.length; j++) {
        const b = game.monsters[j];
        if (b.dead || b.airborne) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const min = (a.radius + b.radius) * 0.8;
        if (d > 0.0001 && d < min) {
          const push = (min - d) * 0.25;
          const nx = dx / d;
          const ny = dy / d;
          if (a.kind !== 'boss') {
            a.x -= nx * push;
            a.y -= ny * push;
          }
          if (b.kind !== 'boss') {
            b.x += nx * push;
            b.y += ny * push;
          }
          clampEntityToMap(a);
          clampEntityToMap(b);
        }
      }
    }

    for (const m of game.monsters) {
      if (m.dead || m.airborne || m.kind === 'boss') continue;
      for (const p of [game.player, game.enemy]) {
        if (!p || p.dead) continue;
        const dx = m.x - p.x;
        const dy = m.y - p.y;
        const d = Math.hypot(dx, dy);
        const min = (m.radius + p.radius) * 0.86;
        if (d > 0.0001 && d < min) {
          const push = (min - d) * 0.6;
          m.x += (dx / d) * push;
          m.y += (dy / d) * push;
          clampEntityToMap(m);
        }
      }
    }

    if (game.player && game.enemy && !game.player.dead && !game.enemy.dead) {
      const dx = game.enemy.x - game.player.x;
      const dy = game.enemy.y - game.player.y;
      const d = Math.hypot(dx, dy);
      const min = game.player.radius + game.enemy.radius;
      if (d > 0.0001 && d < min) {
        const push = (min - d) * 0.5;
        game.player.x -= (dx / d) * push;
        game.player.y -= (dy / d) * push;
        game.enemy.x += (dx / d) * push;
        game.enemy.y += (dy / d) * push;
        clampEntityToMap(game.player);
        clampEntityToMap(game.enemy);
      }
    }
  }

  // =========================================================================
  // 10. 主更新
  // =========================================================================
  function update(dt, now) {
    game.now = now;
    if (game.paused) return;
    if (usesFollowCamera()) updateCamera(dt);
    else {
      view.camX = 0;
      view.camY = 0;
    }

    if (game.state === 'countdown') {
      game.countdown -= dt;
      const n = Math.max(1, Math.ceil(game.countdown));
      updateCountdownLabel(n);
      if (game.countdown <= 0) startBattle();
      updateEffects(dt, now);
      updateHud();
      return;
    }

    if (game.state === 'playing') {
      game.time += dt;

      updatePlayer(dt, now);
      if (game.state === 'playing') updateEnemy(dt, now);
      if (game.state === 'playing') updateMonsters(dt, now);
      if (game.state === 'playing') updateArrows(dt, now);
      if (game.state === 'playing') updateOrbs(dt, now);
      if (game.state === 'playing') updateOrbShots(dt, now);
      if (game.state === 'playing') updateLaserBeams(dt, now);
      if (game.state === 'playing') updateSpawns(dt, now);
      if (game.state === 'playing') applySoftSeparation(dt);

      if (game.state === 'playing' && game.time >= CFG.MATCH_LIMIT - 30 && !game.lastThirtyAnnounced) {
        game.lastThirtyAnnounced = true;
        announce('最后 30 秒', '超时将按生命值百分比判定胜负', 'warn', 1700);
      }
      if (game.state === 'playing' && game.time >= CFG.MATCH_LIMIT) {
        game.time = CFG.MATCH_LIMIT;
        endByTimeout(now);
      }
    }

    if (game.state === 'ending') {
      game.resultDelay -= dt;
      if (game.resultDelay <= 0) {
        game.state = 'result';
        showResultScreen();
      }
    }

    updateEffects(dt, now);
    updateHud();
  }

  function updateEffects(dt, now) {
    for (const e of game.effects) {
      if (e.type === 'spark') {
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.vx *= 0.92;
        e.vy *= 0.92;
      }
    }
    game.effects = game.effects.filter((e) => now - e.start < (e.dur || 0.5));
    game.floaters = game.floaters.filter((f) => now - f.start < f.dur);
    game.shake = Math.max(0, game.shake - dt * 3.3);
    game.flash = Math.max(0, game.flash - dt * 1.8);
    game.arrows = game.arrows.filter((a) => !a.dead);

    if (game.state === 'playing') {
      game.warnings = game.warnings.filter((w) => now < w.end + 0.05 || game.state !== 'playing');
    }
  }

  // =========================================================================
  // 11. 结果界面 / 排行榜 / 开始界面
  // =========================================================================
  function showResultScreen() {
    if (!game.result) return;
    dom.screenResult.hidden = false;
    dom.cursorAim.hidden = true;
    const r = game.result;
    const card = dom.resultCard;
    card.classList.remove('is-win', 'is-lose', 'is-draw');
    card.classList.add(r.outcome === 'win' ? 'is-win' : r.outcome === 'lose' ? 'is-lose' : 'is-draw');
    dom.resultKicker.textContent = r.replay
      ? `STAGE ${r.stage} · REPLAY · 重玩关卡`
      : r.completed
        ? `STAGE ${r.stage} CLEARED · 闯关完成`
        : r.advanced
          ? `STAGE ${r.stage} CLEARED · 第 ${r.stage + 1} 关解锁`
          : r.outcome === 'win'
            ? 'NO KILL · 本关未通过'
            : r.outcome === 'lose'
              ? 'STAGE FAILED · 本关未通过'
              : 'STAGE DRAW · 本关未通过';
    dom.resultEmblem.textContent = r.outcome === 'win' ? '胜' : r.outcome === 'lose' ? '败' : '和';
    dom.resultTitle.textContent = r.outcome === 'win' ? '胜利' : r.outcome === 'lose' ? '失败' : '平局';
    dom.resultReason.textContent = r.reason;
    dom.btnAgain.textContent = r.replay
      ? `重玩第 ${r.stage} 关`
      : r.advanced
        ? `进入第 ${r.stage + 1} 关`
        : r.completed
          ? '重新开始闯关'
          : `重新挑战第 ${r.stage} 关`;
    dom.resultDuration.textContent = fmtTime(r.duration);
    const deltaText = r.delta > 0 ? `+${r.delta}` : String(r.delta);
    dom.resultDelta.textContent = deltaText;
    dom.resultDelta.classList.remove('is-plus', 'is-minus', 'is-zero');
    dom.resultDelta.classList.add(r.delta > 0 ? 'is-plus' : r.delta < 0 ? 'is-minus' : 'is-zero');
    dom.resultRating.textContent = String(r.after);
    dom.resultRank.textContent = r.tierAfter.name;
    dom.resultRank.className = `rank-badge tier-${r.tierAfter.key}`;
    dom.resultRatingFlow.textContent = `${r.before} → ${r.after}`;
    dom.resultRecord.textContent = `${profile.wins} 胜 · ${profile.losses} 负 · ${profile.draws} 平`;
    renderStart();
    updateHud();
  }

  function renderStart() {
    const tier = tierFor(profile.rating);
    dom.startRank.textContent = tier.name;
    dom.startRank.style.color = TIER_COLORS[tier.key];
    dom.startRank.style.borderColor = TIER_COLORS[tier.key];
    dom.startRank.style.boxShadow = `0 0 32px ${TIER_COLORS[tier.key]}22`;
    dom.startRating.textContent = String(profile.rating);
    dom.startRecord.textContent = `${profile.wins} 胜 · ${profile.losses} 负 · ${profile.draws} 平`;
    const next = nextTierFor(profile.rating);
    if (next) {
      const span = next.min - tier.min;
      const prog = span > 0 ? (profile.rating - tier.min) / span : 0;
      dom.startNextTier.textContent = `距离${next.name}还差 ${Math.max(0, next.min - profile.rating)} 分`;
      dom.startProgressFill.style.width = `${clamp(prog * 100, 0, 100)}%`;
    } else {
      dom.startNextTier.textContent = '已抵达最高段位 · 彩金';
      dom.startProgressFill.style.width = '100%';
    }

    const stage = stageInfo(profile.stage);
    const stage1Done = profile.stage > 1 || profile.cleared;
    const stage2Done = profile.stage > 2 || profile.cleared;
    const stage3Done = profile.stage > 3 || profile.cleared;
    const unlocked = campaignUnlockedStage();
    const selected = campaignSelection != null && campaignSelection >= 1 && campaignSelection <= unlocked
      ? campaignSelection
      : null;
    const selectionStage = selected != null && (profile.cleared || selected !== profile.stage) ? selected : null;
    [dom.stageNode1, dom.stageNode2, dom.stageNode3, dom.stageNode4].forEach((node, idx) => {
      const n = idx + 1;
      const selectable = n <= unlocked;
      node.classList.toggle('is-selectable', selectable);
      node.classList.toggle('is-selected', selectable && campaignSelection === n);
    });
    dom.stageNode1.classList.toggle('is-active', !stage1Done && !profile.cleared);
    dom.stageNode1.classList.toggle('is-cleared', stage1Done);
    dom.stageNode1.classList.remove('is-locked');
    dom.stageNode2.classList.toggle('is-active', profile.stage === 2 && !profile.cleared);
    dom.stageNode2.classList.toggle('is-cleared', stage2Done);
    dom.stageNode2.classList.toggle('is-locked', profile.stage < 2 && !profile.cleared);
    dom.stageLink.classList.toggle('is-open', stage1Done);
    dom.stageNode3.classList.toggle('is-active', profile.stage === 3 && !profile.cleared);
    dom.stageNode3.classList.toggle('is-cleared', stage3Done);
    dom.stageNode3.classList.toggle('is-locked', profile.stage < 3 && !profile.cleared);
    dom.stageLink2.classList.toggle('is-open', stage2Done);
    dom.stageNode4.classList.toggle('is-active', profile.stage === 4 && !profile.cleared);
    dom.stageNode4.classList.toggle('is-cleared', !!profile.cleared);
    dom.stageNode4.classList.toggle('is-locked', profile.stage < 4 && !profile.cleared);
    dom.stageLink3.classList.toggle('is-open', stage3Done);
    if (selectionStage != null) {
      dom.stageCaption.innerHTML = `重玩第 ${selectionStage} 关 · <strong>不会改变闯关进度</strong>`;
      dom.matchButtonMain.textContent = `重玩第 ${selectionStage} 关`;
      dom.matchButtonSub.textContent = `STAGE ${selectionStage} · REPLAY`;
    } else if (profile.cleared) {
      dom.stageCaption.innerHTML = '<strong>闯关完成</strong> · 点击关卡节点可重玩，或重新开始闯关';
      dom.matchButtonMain.textContent = '重新开始闯关';
      dom.matchButtonSub.textContent = 'CAMPAIGN CLEARED';
    } else if (profile.stage === 4) {
      dom.stageCaption.innerHTML = '第 4 关已解锁 · <strong>击败 AI 角色即可完成闯关</strong>';
      dom.matchButtonMain.textContent = '继续闯关';
      dom.matchButtonSub.textContent = stage.tag;
    } else if (profile.stage === 3) {
      dom.stageCaption.innerHTML = '第 3 关已解锁 · <strong>击败 AI 角色才能解锁第 4 关</strong>';
      dom.matchButtonMain.textContent = '继续闯关';
      dom.matchButtonSub.textContent = stage.tag;
    } else if (profile.stage === 2) {
      dom.stageCaption.innerHTML = '第 2 关已解锁 · <strong>击败 AI 角色才能解锁第 3 关</strong>';
      dom.matchButtonMain.textContent = '继续闯关';
      dom.matchButtonSub.textContent = stage.tag;
    } else {
      dom.stageCaption.innerHTML = '第 1 关 · <strong>击败 AI 角色才能解锁第 2 关</strong>';
      dom.matchButtonMain.textContent = '开始闯关';
      dom.matchButtonSub.textContent = stage.tag;
    }
    if (unlocked > 1 && selectionStage == null && !profile.cleared) {
      dom.stageCaption.insertAdjacentHTML('beforeend', ' · <span class="campaign-hint">点击已通关关卡可重玩</span>');
    }
    const diffMeta = DIFFICULTY_META[SETTINGS.difficulty] || DIFFICULTY_META.hell;
    dom.stageCaption.insertAdjacentHTML('beforeend', ` <span class="stage-difficulty">难度「${diffMeta.name}」</span>`);
  }

  function renderRanking() {
    const entries = BOT_LEADERBOARD.map((b) => ({ name: b.name, rating: b.rating, self: false }));
    entries.push({ name: profile.name, rating: profile.rating, self: true });
    entries.sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name, 'zh-Hans-CN'));
    const selfIndex = entries.findIndex((e) => e.self);
    const selfRank = selfIndex + 1;
    const selfTier = tierFor(profile.rating);
    const top = entries.slice(0, 10);

    dom.rankList.innerHTML = top.map((entry, i) => {
      const rank = i + 1;
      const tier = tierFor(entry.rating);
      const noClass = rank === 1 ? 'top1' : rank === 2 ? 'top2' : rank === 3 ? 'top3' : '';
      return `
        <div class="rank-row ${entry.self ? 'is-self' : ''} ${rank <= 3 ? 'is-podium' : ''}">
          <div class="rank-no ${noClass}">${rank}</div>
          <div class="rank-player">
            <span class="mini-avatar">${escapeHtml(entry.name.slice(0, 1))}</span>
            <span>${escapeHtml(entry.name)}${entry.self && entry.name !== '你' ? '（你）' : ''}</span>
          </div>
          <div>${tierBadge(tier)}</div>
          <div class="rank-points">${entry.rating}</div>
        </div>
      `;
    }).join('');

    const next = nextTierFor(profile.rating);
    let progressLabel = '已抵达最高段位';
    let progress = 100;
    if (next) {
      progressLabel = `距离${next.name} ${Math.max(0, next.min - profile.rating)} 分`;
      const span = next.min - selfTier.min;
      progress = span > 0 ? (profile.rating - selfTier.min) / span * 100 : 0;
    }

    dom.myRankPanel.innerHTML = `
      <div class="my-rank-head">
        <span class="my-rank-no">#${selfRank}</span>
        <h3>${escapeHtml(profile.name)}</h3>
        ${tierBadge(selfTier)}
        <div class="my-rank-bar">
          <div class="my-rank-bar-label"><span>段位进度</span><span>${progressLabel}</span></div>
          <div class="mini-progress"><span style="width:${clamp(progress, 0, 100)}%"></span></div>
        </div>
      </div>
      <div class="my-rank-stats">
        <div>当前积分<strong>${profile.rating}</strong></div>
        <div>本赛季胜场<strong>${profile.wins}</strong></div>
        <div>本赛季负场<strong>${profile.losses}</strong></div>
        <div>平局<strong>${profile.draws}</strong></div>
      </div>
    `;
  }

  // =========================================================================
  // 12. HUD
  // =========================================================================
  let badgeCache = { player: '', enemy: '' };

  function setHudBadge(el, tier, cacheKey) {
    const key = `${tier.key}:${tier.name}`;
    if (badgeCache[cacheKey] !== key) {
      badgeCache[cacheKey] = key;
      el.textContent = tier.name;
      el.className = `rank-badge tier-${tier.key}`;
    }
  }

  function statusHtml(f, now) {
    if (!f) return '';
    if (f.dead) return '<span class="status-chip is-bad">阵亡</span>';
    const chips = [];
    if (now < f.stunUntil) chips.push(`<span class="status-chip is-bad">僵直 ${Math.max(0, f.stunUntil - now).toFixed(1)}s</span>`);
    if (f.shieldActive) chips.push('<span class="status-chip is-good">护盾</span>');
    if (f.healActive) chips.push('<span class="status-chip is-good">回血</span>');
    if (now < f.invulnUntil) chips.push('<span class="status-chip is-good">无敌</span>');
    if (f.stamina <= 0.01 && !f.dead) chips.push('<span class="status-chip is-warn">力竭</span>');
    if (f.attackChain > 0 || now < f.comboLockUntil) chips.push('<span class="status-chip is-warn">连斩</span>');
    return chips.join('');
  }

  function updateNames() {
    if (!game.player || !game.enemy) return;
    dom.playerName.textContent = game.player.name;
    dom.enemyName.textContent = game.enemy.name;
    const pTier = tierFor(profile.rating);
    const eTier = tierFor(game.enemyRating);
    setHudBadge(dom.playerRankBadge, pTier, 'player');
    setHudBadge(dom.enemyRankBadge, eTier, 'enemy');
    dom.playerRatingHud.textContent = String(profile.rating);
    dom.enemyRatingHud.textContent = String(game.enemyRating);
    badgeCache.player = `${pTier.key}:${pTier.name}`;
    badgeCache.enemy = `${eTier.key}:${eTier.name}`;
  }

  function updateHud() {
    if (!game.player || !game.enemy || dom.hud.hidden) return;
    const now = game.now;
    const p = game.player;
    const e = game.enemy;

    const pHpPct = clamp(p.hp / p.maxHp, 0, 1) * 100;
    const eHpPct = clamp(e.hp / e.maxHp, 0, 1) * 100;
    const pStPct = clamp(p.stamina / p.maxStamina, 0, 1) * 100;
    const eStPct = clamp(e.stamina / e.maxStamina, 0, 1) * 100;
    dom.playerHpFill.style.width = `${pHpPct}%`;
    dom.enemyHpFill.style.width = `${eHpPct}%`;
    dom.playerStaminaFill.style.width = `${pStPct}%`;
    dom.enemyStaminaFill.style.width = `${eStPct}%`;
    dom.playerHpText.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
    dom.enemyHpText.textContent = `${Math.ceil(e.hp)} / ${e.maxHp}`;
    dom.playerStaminaText.textContent = `${Math.ceil(p.stamina)} / ${p.maxStamina}`;
    dom.enemyStaminaText.textContent = `${Math.ceil(e.stamina)} / ${e.maxStamina}`;
    dom.playerStatus.innerHTML = statusHtml(p, now);
    dom.enemyStatus.innerHTML = statusHtml(e, now);

    dom.playerRatingHud.textContent = String(profile.rating);
    dom.enemyRatingHud.textContent = String(game.enemyRating);
    setHudBadge(dom.playerRankBadge, tierFor(profile.rating), 'player');
    setHudBadge(dom.enemyRankBadge, tierFor(game.enemyRating), 'enemy');

    const elapsed = Math.min(CFG.MATCH_LIMIT, game.time);
    dom.matchTimer.textContent = fmtTime(elapsed);
    dom.matchTimer.classList.toggle('is-danger', game.state === 'playing' && elapsed >= CFG.MATCH_LIMIT - 30);
    const mapTag = game.map === 'maze'
      ? (isOrbStage() ? '迷雾迷宫 · 小球激光 · 视野 4.5U' : '迷雾迷宫 · 视野 4.5U')
      : (isOrbStage() ? '远攻竞技场' : '竞技场');
    const stageTag = `第 ${game.stage || profile.stage} 关`;
    if (game.state === 'countdown') {
      dom.matchSub.textContent = `${stageTag} · ${mapTag} · 准备阶段 · 倒计时结束后计时`;
    } else if (game.state === 'playing' && elapsed >= CFG.MATCH_LIMIT - 30) {
      dom.matchSub.textContent = `${stageTag} · ${mapTag} · 剩余 ${fmtTime(Math.max(0, CFG.MATCH_LIMIT - elapsed))} · 超时结算`;
    } else {
      dom.matchSub.textContent = `${stageTag} · ${mapTag} · 1V1 · 上限 4 分钟`;
    }

    dom.countNormal.textContent = String(aliveMonsterCount('normal'));
    dom.countArcher.textContent = String(aliveMonsterCount('archer'));
    dom.countBoss.textContent = String(aliveMonsterCount('boss'));
    if (dom.archerCountWrap) dom.archerCountWrap.style.display = game.map === 'maze' ? 'none' : '';

    const pips = dom.comboPips.querySelectorAll('i');
    let comboShown = 0;
    if (p.comboDisplayUntil > now) {
      comboShown = p.attackChain > 0 ? p.attackChain : (now < p.comboLockUntil ? 3 : 0);
      if (p.attackAnimStep === 2 && now < p.comboDisplayUntil) comboShown = 3;
    }
    pips.forEach((pip, i) => pip.classList.toggle('on', i < comboShown));

    const healRemaining = Math.max(0, p.healCdUntil - now);
    if (p.healActive) {
      dom.healChip.classList.add('is-active');
      dom.healChip.classList.remove('is-cooling');
      dom.healCd.textContent = '回血中';
    } else if (healRemaining > 0) {
      dom.healChip.classList.remove('is-active');
      dom.healChip.classList.add('is-cooling');
      dom.healCd.textContent = `${Math.ceil(healRemaining)}s`;
    } else {
      dom.healChip.classList.remove('is-active', 'is-cooling');
      dom.healCd.textContent = '就绪';
    }

    if (p.stamina >= CFG.PLAYER.dashCost) {
      dom.dashChip.classList.remove('is-cooling');
      dom.dashCd.textContent = `${CFG.PLAYER.dashCost} 体力`;
    } else {
      dom.dashChip.classList.add('is-cooling');
      dom.dashCd.textContent = '体力不足';
    }

    const shieldLeft = p.shieldActive ? Math.max(0, p.shieldUntil - now) : 0;
    const shieldCd = Math.max(0, p.shieldReadyAt - now);
    if (p.shieldActive) {
      dom.shieldChip.classList.add('is-active');
      dom.shieldChip.classList.remove('is-cooling');
      dom.shieldState.textContent = `${shieldLeft.toFixed(1)}s`;
    } else if (shieldCd > 0) {
      dom.shieldChip.classList.remove('is-active');
      dom.shieldChip.classList.add('is-cooling');
      dom.shieldState.textContent = `${shieldCd.toFixed(1)}s`;
    } else {
      dom.shieldChip.classList.remove('is-active', 'is-cooling');
      dom.shieldState.textContent = now < p.stunUntil ? '僵直中' : '就绪';
    }

    const orbStage = isOrbStage();
    if (dom.laserChip) dom.laserChip.hidden = !orbStage;
    if (dom.playerOrbStrip) dom.playerOrbStrip.hidden = !orbStage;
    if (dom.enemyOrbStrip) dom.enemyOrbStrip.hidden = !orbStage;
    if (orbStage) {
      const fillOrb = (orb, fill, hpText, modeEl, laserEl) => {
        if (!orb || orb.dead) {
          if (fill) fill.style.width = '0%';
          if (hpText) {
            hpText.textContent = orb && Number.isFinite(orb.reviveAt) && orb.reviveAt > 0
              ? `复活 ${Math.max(0, Math.ceil(orb.reviveAt - now))}s`
              : '已损毁';
          }
          if (modeEl) modeEl.textContent = orb && Number.isFinite(orb.reviveAt) ? '等待复活' : '--';
          if (laserEl) laserEl.textContent = '激光 0/3';
          return;
        }
        if (fill) fill.style.width = `${clamp(orb.hp / orb.maxHp, 0, 1) * 100}%`;
        if (hpText) hpText.textContent = `${Math.ceil(orb.hp)}/50`;
        if (modeEl) modeEl.textContent = orb.mode === 1 ? '模式1 充能' : '模式2 攻击';
      };
      fillOrb(p.orb, dom.playerOrbHpFill, dom.playerOrbHpText, dom.playerOrbMode, dom.playerLaserState);
      fillOrb(e.orb, dom.enemyOrbHpFill, dom.enemyOrbHpText, dom.enemyOrbMode, dom.enemyLaserState);
      const pLaser = p.laserCharges >= CFG.LASER.maxCharges
        ? '激光 3/3 · 满'
        : `激光 ${p.laserCharges}/3${p.laserCharge > 0 ? ` · ${Math.round(p.laserCharge)}%` : ''}`;
      const eLaser = e.laserCharges >= CFG.LASER.maxCharges
        ? '激光 3/3 · 满'
        : `激光 ${e.laserCharges}/3${e.laserCharge > 0 ? ` · ${Math.round(e.laserCharge)}%` : ''}`;
      dom.playerLaserState.textContent = pLaser;
      dom.enemyLaserState.textContent = eLaser;
      dom.laserState.textContent = p.laserCharges > 0 ? `${p.laserCharges}/3` : (p.laserCharge > 0 ? `${Math.round(p.laserCharge)}%` : '未充能');
      dom.laserChip.classList.toggle('is-active', p.laserCharges > 0);
      dom.laserChip.classList.toggle('is-cooling', p.laserCharges <= 0);
    }
    syncTouchHud(p);
  }

  // =========================================================================
  // 13. 渲染
  // =========================================================================
  const ambient = Array.from({ length: 84 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: rand(0.5, 1.8),
    a: rand(0.08, 0.45),
    s: rand(0.3, 1.2),
    phase: rand(0, TAU)
  }));

  function drawScreenBackdrop(t) {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);

    const bg = ctx.createRadialGradient(view.w * 0.5, view.h * 0.44, 10, view.w * 0.5, view.h * 0.5, Math.max(view.w, view.h) * 0.78);
    bg.addColorStop(0, '#0a1a2a');
    bg.addColorStop(0.42, '#060c16');
    bg.addColorStop(1, '#020409');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, view.w, view.h);

    // 缓慢漂浮的尘埃
    for (const p of ambient) {
      const x = ((p.x + t * 0.004 * p.s) % 1) * view.w;
      const y = ((p.y + Math.sin(t * 0.2 + p.phase) * 0.006) % 1) * view.h;
      ctx.beginPath();
      ctx.arc(x, y, p.r, 0, TAU);
      ctx.fillStyle = `rgba(142, 213, 255, ${p.a * 0.55})`;
      ctx.fill();
    }

    // 背景大环
    ctx.save();
    ctx.strokeStyle = 'rgba(97, 183, 223, 0.035)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {
      ctx.beginPath();
      ctx.arc(view.w * 0.5, view.h * 0.5, 180 + i * 95 + Math.sin(t * 0.08 + i) * 4, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawArena(t) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, CFG.ARENA_R, 0, TAU);
    const ground = ctx.createRadialGradient(0, 0, 2, 0, 0, CFG.ARENA_R);
    ground.addColorStop(0, '#102334');
    ground.addColorStop(0.55, '#0b1827');
    ground.addColorStop(1, '#07111d');
    ctx.fillStyle = ground;
    ctx.fill();

    ctx.save();
    ctx.clip();

    // 地面网格
    ctx.strokeStyle = 'rgba(92, 186, 225, 0.055)';
    ctx.lineWidth = 0.035;
    for (let r = 5; r < CFG.ARENA_R; r += 5) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.stroke();
    }
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * TAU;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 2, Math.sin(a) * 2);
      ctx.lineTo(Math.cos(a) * CFG.ARENA_R, Math.sin(a) * CFG.ARENA_R);
      ctx.stroke();
    }

    // 中心十字与刷新点
    ctx.strokeStyle = 'rgba(102, 239, 255, 0.11)';
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.moveTo(-CFG.ARENA_R, 0);
    ctx.lineTo(CFG.ARENA_R, 0);
    ctx.moveTo(0, -CFG.ARENA_R);
    ctx.lineTo(0, CFG.ARENA_R);
    ctx.stroke();

    // 微弱的地面纹理
    ctx.fillStyle = 'rgba(132, 219, 255, 0.022)';
    for (let i = 0; i < 40; i++) {
      const a = i * 2.399;
      const r = 3 + (i * 2.71) % 25;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 0.12, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // 边界外发光
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, CFG.ARENA_R, 0, TAU);
    ctx.strokeStyle = 'rgba(88, 228, 255, 0.72)';
    ctx.lineWidth = 0.2;
    ctx.shadowColor = '#4fe8ff';
    ctx.shadowBlur = 18;
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(0, 0, CFG.ARENA_R - 0.55, 0, TAU);
    ctx.strokeStyle = 'rgba(130, 236, 255, 0.18)';
    ctx.lineWidth = 0.06;
    ctx.stroke();

    // 中心刷新符文
    const pulse = 0.5 + Math.sin(t * 2.4) * 0.5;
    ctx.save();
    ctx.translate(0, 0);
    ctx.rotate(t * 0.28);
    ctx.strokeStyle = `rgba(255, 180, 84, ${0.18 + pulse * 0.12})`;
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.arc(0, 0, 2.1, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * TAU;
      ctx.moveTo(Math.cos(a) * 1.4, Math.sin(a) * 1.4);
      ctx.lineTo(Math.cos(a + 0.45) * 2.5, Math.sin(a + 0.45) * 2.5);
    }
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.rotate(-t * 0.16);
    ctx.strokeStyle = 'rgba(255, 180, 84, 0.12)';
    ctx.lineWidth = 0.05;
    ctx.setLineDash([0.5, 0.55]);
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, TAU);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = 'rgba(255, 206, 138, 0.45)';
    ctx.font = `600 0.62px "Microsoft YaHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('怪物刷新点', 0, 3.8);

    // 出生点标记
    if (game.state === 'countdown') {
      drawSpawnPoint(-20, 0, '#66efff', '你');
      drawSpawnPoint(20, 0, '#ff8a96', '对手');
    }

    // 场地边界内侧刻度
    ctx.save();
    for (let i = 0; i < 72; i++) {
      const a = i / 72 * TAU;
      const r1 = CFG.ARENA_R - 0.9;
      const r2 = CFG.ARENA_R - (i % 6 === 0 ? 1.45 : 1.15);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
      ctx.strokeStyle = i % 6 === 0 ? 'rgba(102, 239, 255, 0.26)' : 'rgba(102, 239, 255, 0.1)';
      ctx.lineWidth = 0.05;
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();
  }

  function drawMaze(t) {
    const m = game.maze;
    if (!m) return;
    const half = m.half;
    const size = m.size;
    const cell = m.cell;

    ctx.save();
    ctx.beginPath();
    ctx.rect(-half, -half, size, size);
    const ground = ctx.createRadialGradient(0, 0, 4, 0, 0, half * 1.25);
    ground.addColorStop(0, '#102a35');
    ground.addColorStop(0.58, '#0a1d28');
    ground.addColorStop(1, '#050d16');
    ctx.fillStyle = ground;
    ctx.fill();
    ctx.clip();

    // 地砖纹理：交错明暗，增强迷宫方向感。
    for (let r = 0; r < m.cells; r++) {
      for (let c = 0; c < m.cells; c++) {
        if ((r + c) % 2 === 0) continue;
        ctx.fillStyle = 'rgba(101, 218, 240, 0.018)';
        ctx.fillRect(-half + c * cell, -half + r * cell, cell, cell);
      }
    }

    ctx.strokeStyle = 'rgba(104, 212, 238, 0.055)';
    ctx.lineWidth = 0.045;
    for (let i = 0; i <= m.cells; i++) {
      const p = -half + i * cell;
      ctx.beginPath();
      ctx.moveTo(p, -half);
      ctx.lineTo(p, half);
      ctx.moveTo(-half, p);
      ctx.lineTo(half, p);
      ctx.stroke();
    }
    ctx.restore();

    // 墙体：深色石墙 + 青色边缘，在迷雾中仍有轮廓。
    for (const w of m.walls) {
      ctx.fillStyle = '#163747';
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = 'rgba(102, 222, 245, 0.36)';
      ctx.lineWidth = 0.075;
      ctx.strokeRect(w.x, w.y, w.w, w.h);
      if (w.w > w.h) {
        ctx.fillStyle = 'rgba(162, 244, 255, 0.12)';
        ctx.fillRect(w.x, w.y, w.w, Math.min(0.12, w.h));
      } else {
        ctx.fillStyle = 'rgba(162, 244, 255, 0.12)';
        ctx.fillRect(w.x, w.y, Math.min(0.12, w.w), w.h);
      }
    }

    // 外墙边框
    ctx.strokeStyle = 'rgba(93, 224, 255, 0.7)';
    ctx.lineWidth = 0.22;
    ctx.shadowColor = '#4fe8ff';
    ctx.shadowBlur = 14;
    ctx.strokeRect(-half, -half, size, size);
    ctx.shadowBlur = 0;

    // 迷宫刷怪点：三个固定符文，只有进入视野才看得见（迷雾在之后覆盖）。
    for (const s of m.spawns) {
      const pulse = 0.5 + Math.sin(t * 2.6 + s.x * 0.2 + s.y * 0.17) * 0.5;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(t * 0.35);
      ctx.strokeStyle = `rgba(255, 185, 96, ${0.38 + pulse * 0.25})`;
      ctx.lineWidth = 0.09;
      ctx.beginPath();
      ctx.arc(0, 0, 1.85, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * TAU;
        ctx.moveTo(Math.cos(a) * 1.25, Math.sin(a) * 1.25);
        ctx.lineTo(Math.cos(a + 0.45) * 2.2, Math.sin(a + 0.45) * 2.2);
      }
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = 'rgba(255, 208, 148, 0.5)';
      ctx.font = `600 0.5px "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('刷怪点', s.x, s.y + 2.8);
    }

    if (game.state === 'countdown') {
      drawSpawnPoint(m.playerStart.x, m.playerStart.y, '#66efff', '你');
      drawSpawnPoint(m.enemyStart.x, m.enemyStart.y, '#ff8a96', '对手');
    }
  }

  function mazeEnemyIndicatorState() {
    if (!usesFollowCamera() || game.state !== 'playing' || !game.player || !game.enemy) return null;
    if (game.player.dead || game.enemy.dead) return null;
    const d = dist(game.player, game.enemy);
    let visible;
    if (isMazeMap()) {
      visible = d <= CFG.MAZE.visionRadius
        && mazeLineClear(game.player.x, game.player.y, game.enemy.x, game.enemy.y);
    } else {
      // 竞技场近景镜头下，对手离开屏幕时用同样的方向提示补位。
      const s = worldToScreen(game.enemy.x, game.enemy.y);
      visible = s.x > 36 && s.x < view.w - 36 && s.y > 36 && s.y < view.h - 36;
    }
    if (visible) return null;
    return {
      active: true,
      angle: Math.atan2(game.enemy.y - game.player.y, game.enemy.x - game.player.x),
      distance: d
    };
  }

  function drawMazeEnemyIndicator(t) {
    const info = mazeEnemyIndicatorState();
    if (!info) return;
    const p = worldToScreen(game.player.x, game.player.y);
    const pulse = 0.5 + Math.sin(t * 4.2) * 0.5;
    ctx.save();
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    const ax = p.x + Math.cos(info.angle) * 58;
    const ay = p.y + Math.sin(info.angle) * 58;
    ctx.translate(ax, ay);
    ctx.rotate(info.angle);
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-5, -5.5);
    ctx.lineTo(-2.2, 0);
    ctx.lineTo(-5, 5.5);
    ctx.closePath();
    ctx.fillStyle = `rgba(255, 126, 148, ${0.72 + pulse * 0.22})`;
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 14, 20, 0.8)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  function drawMazeVision(t) {
    if (!usesMazeView() || !game.player) return;
    const p = worldToScreen(game.player.x, game.player.y);
    const r = Math.max(52, CFG.MAZE.visionRadius * view.scale);
    ctx.save();
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    const g = ctx.createRadialGradient(p.x, p.y, r * 0.62, p.x, p.y, r);
    g.addColorStop(0, 'rgba(2, 7, 12, 0)');
    g.addColorStop(0.76, 'rgba(2, 7, 12, 0.08)');
    g.addColorStop(0.92, 'rgba(2, 7, 12, 0.78)');
    g.addColorStop(1, 'rgba(2, 7, 12, 0.97)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.strokeStyle = 'rgba(128, 225, 245, 0.11)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  function drawSpawnPoint(x, y, color, text) {
    const t = game.now;
    const pulse = 0.5 + Math.sin(t * 3 + x) * 0.5;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.35 + pulse * 0.3;
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.arc(x, y, 1.8 + pulse * 0.15, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 1.8, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = color;
    ctx.font = `600 0.58px "Microsoft YaHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y - 2.5);
    ctx.restore();
  }

  function drawWarnings(t) {
    for (const w of game.warnings) {
      if (t > w.end) continue;
      const p = clamp((t - w.start) / (w.end - w.start), 0, 1);
      const remain = w.end - t;
      const pulse = 0.65 + Math.sin(t * 14) * 0.35;
      ctx.save();
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, TAU);
      ctx.fillStyle = `rgba(255, 92, 68, ${0.10 + 0.09 * pulse})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 120, 82, ${0.55 + 0.35 * pulse})`;
      ctx.lineWidth = 0.12;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w.x, w.y, Math.max(0.3, w.r * (1 - p)), 0, TAU);
      ctx.strokeStyle = `rgba(255, 201, 132, ${0.2 + 0.25 * pulse})`;
      ctx.lineWidth = 0.08;
      ctx.stroke();
      // 中心十字
      ctx.strokeStyle = 'rgba(255, 150, 105, 0.4)';
      ctx.lineWidth = 0.06;
      ctx.beginPath();
      ctx.moveTo(w.x - 0.55, w.y);
      ctx.lineTo(w.x + 0.55, w.y);
      ctx.moveTo(w.x, w.y - 0.55);
      ctx.lineTo(w.x, w.y + 0.55);
      ctx.stroke();
      if (remain > 0) {
        ctx.fillStyle = 'rgba(255, 188, 138, 0.8)';
        ctx.font = `700 0.56px "Cascadia Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(remain.toFixed(1), w.x, w.y + w.r * 0.55);
      }
      ctx.restore();
    }
  }

  function drawHealthBar(x, y, w, h, pct, color, border = 'rgba(255,255,255,0.18)') {
    ctx.save();
    ctx.fillStyle = 'rgba(3, 7, 12, 0.72)';
    ctx.fillRect(x - w / 2, y - h / 2, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x - w / 2, y - h / 2, w * clamp(pct, 0, 1), h);
    ctx.strokeStyle = border;
    ctx.lineWidth = Math.max(0.03, 1 / view.scale);
    ctx.strokeRect(x - w / 2, y - h / 2, w, h);
    ctx.restore();
  }

  function drawFighter(f, t) {
    if (!f) return;
    const dead = f.dead;
    const deathP = dead ? clamp((t - f.deathAt) / 1.1, 0, 1) : 0;
    const isPlayer = f.isPlayer;
    const main = isPlayer ? '#70efff' : '#ff7d8d';
    const dark = isPlayer ? '#0d5b70' : '#7a2432';
    const light = isPlayer ? '#e2ffff' : '#ffdfe3';

    ctx.save();
    ctx.globalAlpha = dead ? (1 - deathP * 0.65) : 1;

    // 影
    ctx.save();
    ctx.scale(1, 0.55);
    ctx.beginPath();
    ctx.arc(f.x, f.y / 0.55 + 0.45, f.radius * 1.15, 0, TAU);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fill();
    ctx.restore();

    // 回血光环
    if (f.healActive && !dead) {
      const pulse = 0.5 + Math.sin(t * 7) * 0.5;
      ctx.beginPath();
      ctx.arc(f.x, f.y, 1.25 + pulse * 0.15, 0, TAU);
      ctx.strokeStyle = `rgba(101, 242, 176, ${0.4 + pulse * 0.25})`;
      ctx.lineWidth = 0.09;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(f.x, f.y, 0.95, t * 2, t * 2 + Math.PI * 1.3);
      ctx.strokeStyle = 'rgba(101, 242, 176, 0.55)';
      ctx.lineWidth = 0.05;
      ctx.stroke();
    }

    // 护盾晶罩：一层，抵挡一次攻击后碎裂
    if (f.shieldActive && !dead) {
      const pulse = 0.5 + Math.sin(t * 8) * 0.5;
      const radius = 1.03 + pulse * 0.08;
      ctx.save();
      ctx.beginPath();
      ctx.arc(f.x, f.y, radius, 0, TAU);
      ctx.fillStyle = `rgba(91, 225, 255, ${0.07 + pulse * 0.04})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(112, 239, 255, ${0.62 + pulse * 0.16})`;
      ctx.lineWidth = 0.075;
      ctx.shadowColor = '#66efff';
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(f.x, f.y, 0.86, -Math.PI * 0.5, -Math.PI * 0.5 + TAU * 0.72);
      ctx.strokeStyle = 'rgba(180, 250, 255, 0.44)';
      ctx.lineWidth = 0.035;
      ctx.stroke();
      ctx.restore();
    }

    // 无敌闪烁
    if (t < f.invulnUntil && !dead) {
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.radius + 0.35 + Math.sin(t * 18) * 0.06, 0, TAU);
      ctx.strokeStyle = 'rgba(180, 245, 255, 0.55)';
      ctx.lineWidth = 0.06;
      ctx.setLineDash([0.18, 0.18]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.translate(f.x, f.y);
    if (dead) {
      ctx.rotate(Math.PI * 0.5);
      ctx.scale(1, 0.5);
    } else {
      ctx.rotate(f.facing);
    }

    // 武器
    if (!dead) {
      const swing = t < f.attackAnimUntil ? 1 - (f.attackAnimUntil - t) / 0.22 : 0;
      let bladeAngle = -0.35;
      if (swing > 0) {
        const step = f.attackAnimStep;
        if (step === 2) {
          bladeAngle = -1.2 + swing * 4.4;
        } else if (step === 0) {
          bladeAngle = -0.9 + swing * 1.5;
        } else {
          bladeAngle = 0.6 - swing * 1.5;
        }
      }
      ctx.save();
      ctx.rotate(bladeAngle);
      ctx.strokeStyle = light;
      ctx.lineWidth = 0.1;
      ctx.shadowColor = main;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(0.55, 0);
      ctx.lineTo(1.75, 0);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.moveTo(0.72, -0.15);
      ctx.lineTo(0.72, 0.15);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 0.08;
      ctx.stroke();
      ctx.restore();
    }

    // 身体
    const bodyGrad = ctx.createRadialGradient(-0.2, -0.25, 0.05, 0, 0, 0.85);
    bodyGrad.addColorStop(0, light);
    bodyGrad.addColorStop(0.35, main);
    bodyGrad.addColorStop(1, dark);
    ctx.beginPath();
    ctx.arc(0, 0, f.radius, 0, TAU);
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.strokeStyle = t < f.hitFlashUntil ? '#ffffff' : 'rgba(235, 253, 255, 0.9)';
    ctx.lineWidth = 0.08;
    ctx.stroke();

    // 面朝方向楔形
    ctx.beginPath();
    ctx.moveTo(f.radius * 0.55, 0);
    ctx.lineTo(f.radius * 1.2, -0.28);
    ctx.lineTo(f.radius * 1.2, 0.28);
    ctx.closePath();
    ctx.fillStyle = light;
    ctx.fill();

    // 中央符文
    ctx.beginPath();
    ctx.arc(0, 0, 0.22, 0, TAU);
    ctx.fillStyle = 'rgba(3, 12, 20, 0.5)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 0.04;
    ctx.stroke();

    ctx.restore();

    // 名字与血条
    if (!dead) {
      const barW = 2.15;
      ctx.save();
      ctx.fillStyle = isPlayer ? 'rgba(186, 253, 255, 0.9)' : 'rgba(255, 196, 202, 0.9)';
      ctx.font = `600 0.58px "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(f.name + (isPlayer && f.name !== '你' ? '（你）' : ''), f.x, f.y - 1.68);
      drawHealthBar(f.x, f.y - 1.45, barW, 0.16, f.hp / f.maxHp, isPlayer ? '#67ecff' : '#ff6679');
      // 体力细条
      drawHealthBar(f.x, f.y - 1.25, barW * 0.72, 0.07, f.stamina / f.maxStamina, '#ffc35f', 'rgba(255,255,255,0.08)');
      ctx.restore();
    }

    // 僵直星星
    if (t < f.stunUntil && !dead) {
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const a = t * 4 + i / 3 * TAU;
        const x = f.x + Math.cos(a) * 0.7;
        const y = f.y - 1.1 + Math.sin(a) * 0.18;
        ctx.fillStyle = '#ffe08a';
        ctx.beginPath();
        ctx.arc(x, y, 0.07, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawOrb(orb, t) {
    if (!orb || orb.dead) return;
    const isPlayer = orb.isPlayer;
    const main = isPlayer ? '#8af4ff' : '#ff9aa6';
    const dark = isPlayer ? '#0b5066' : '#6d1d2a';
    const boss = orb.owner && !orb.owner.dead ? orb.owner : null;
    if (boss) {
      ctx.save();
      ctx.strokeStyle = isPlayer ? 'rgba(108, 238, 255, 0.16)' : 'rgba(255, 131, 145, 0.14)';
      ctx.lineWidth = 0.025;
      ctx.setLineDash([0.17, 0.23]);
      ctx.beginPath();
      ctx.moveTo(boss.x, boss.y);
      ctx.lineTo(orb.x, orb.y);
      ctx.stroke();
      ctx.restore();
    }
    const pulse = 0.5 + Math.sin(t * 6 + orb.x * 0.2) * 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.arc(orb.x, orb.y, orb.radius * 1.35 + pulse * 0.07, 0, TAU);
    ctx.fillStyle = isPlayer ? 'rgba(87, 231, 255, 0.08)' : 'rgba(255, 121, 141, 0.08)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(orb.x, orb.y, orb.radius, 0, TAU);
    ctx.fillStyle = dark;
    ctx.fill();
    ctx.strokeStyle = main;
    ctx.lineWidth = 0.06;
    ctx.shadowColor = main;
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(orb.x - 0.08, orb.y - 0.09, orb.radius * 0.42, 0, TAU);
    ctx.fillStyle = '#f2ffff';
    ctx.fill();
    ctx.fillStyle = main;
    ctx.font = '700 0.32px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(orb.mode), orb.x, orb.y + 0.01);
    drawHealthBar(orb.x, orb.y - 0.78, 0.8, 0.1, orb.hp / orb.maxHp, main, 'rgba(255,255,255,0.1)');
    ctx.restore();
  }

  function drawOrbShots(t) {
    for (const s of game.orbShots) {
      if (s.dead) continue;
      ctx.save();
      ctx.shadowColor = s.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 0.16, 0, TAU);
      ctx.fillStyle = s.color;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(s.x, s.y, 0.32, 0, TAU);
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 0.035;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawLaserBeams(t) {
    for (const f of [game.player, game.enemy]) {
      if (!f || f.dead || f.laserBeamUntil <= t) continue;
      const color = f.isPlayer ? '#7cecff' : '#ff8294';
      const sx = f.x + Math.cos(f.laserBeamAngle) * 0.45;
      const sy = f.y + Math.sin(f.laserBeamAngle) * 0.45;
      const ex = f.x + Math.cos(f.laserBeamAngle) * CFG.LASER.length;
      const ey = f.y + Math.sin(f.laserBeamAngle) * CFG.LASER.length;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.18;
      ctx.lineWidth = CFG.LASER.width * 3.2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.globalAlpha = 0.96;
      ctx.lineWidth = CFG.LASER.width;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#f2ffff';
      ctx.lineWidth = CFG.LASER.width * 0.28;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawMonster(m, t) {
    if (!m) return;
    const dead = m.dead;
    const deathP = dead ? clamp((t - m.deathAt) / 1.1, 0, 1) : 0;
    const flash = t < m.hitFlashUntil;
    ctx.save();
    ctx.globalAlpha = dead ? (1 - deathP) : 1;

    if (m.airborne) {
      const airP = clamp((t - (m.landAt - CFG.BOSS.slamAirTime)) / CFG.BOSS.slamAirTime, 0, 1);
      const lift = Math.sin(airP * Math.PI) * 3.2;
      // 地面阴影
      ctx.beginPath();
      ctx.ellipse(m.x, m.y + 0.6, 1.7, 0.55, 0, 0, TAU);
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fill();
      ctx.translate(m.x, m.y - lift);
      ctx.scale(1 + lift * 0.04, 1 + lift * 0.04);
    } else {
      ctx.beginPath();
      ctx.ellipse(m.x, m.y + 0.45, m.radius * 1.1, m.radius * 0.42, 0, 0, TAU);
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fill();
      ctx.translate(m.x, m.y);
    }
    if (dead) ctx.scale(1, 0.55);
    ctx.rotate(m.facing);

    if (m.kind === 'normal') {
      const grad = ctx.createRadialGradient(-0.2, -0.2, 0.05, 0, 0, 0.8);
      grad.addColorStop(0, flash ? '#ffffff' : '#ffb49d');
      grad.addColorStop(0.45, flash ? '#ffffff' : '#c74743');
      grad.addColorStop(1, '#5b171d');
      ctx.beginPath();
      ctx.arc(0, 0, m.radius, 0, TAU);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = flash ? '#ffffff' : 'rgba(255, 180, 153, 0.7)';
      ctx.lineWidth = 0.05;
      ctx.stroke();
      // 尖角
      ctx.fillStyle = '#ff9a83';
      for (let i = 0; i < 3; i++) {
        const a = -0.8 + i * 0.8;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 0.45, Math.sin(a) * 0.45);
        ctx.lineTo(Math.cos(a) * 0.98, Math.sin(a) * 0.98);
        ctx.lineTo(Math.cos(a + 0.18) * 0.42, Math.sin(a + 0.18) * 0.42);
        ctx.closePath();
        ctx.fill();
      }
      // 眼睛
      ctx.fillStyle = '#ffe6a8';
      ctx.beginPath();
      ctx.arc(0.38, -0.18, 0.08, 0, TAU);
      ctx.arc(0.38, 0.18, 0.08, 0, TAU);
      ctx.fill();
    } else if (m.kind === 'archer') {
      const grad = ctx.createRadialGradient(-0.2, -0.2, 0.05, 0, 0, 0.85);
      grad.addColorStop(0, flash ? '#ffffff' : '#dcffd6');
      grad.addColorStop(0.4, flash ? '#ffffff' : '#4fbb83');
      grad.addColorStop(1, '#174b38');
      ctx.beginPath();
      ctx.moveTo(m.radius, 0);
      ctx.lineTo(0, m.radius);
      ctx.lineTo(-m.radius, 0);
      ctx.lineTo(0, -m.radius);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = flash ? '#ffffff' : 'rgba(158, 255, 202, 0.75)';
      ctx.lineWidth = 0.06;
      ctx.stroke();
      // 弓
      ctx.beginPath();
      ctx.arc(0.2, 0, 0.7, -1.15, 1.15);
      ctx.strokeStyle = '#d2ffd9';
      ctx.lineWidth = 0.07;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0.49, -0.63);
      ctx.lineTo(0.49, 0.63);
      ctx.strokeStyle = 'rgba(210,255,217,0.55)';
      ctx.lineWidth = 0.03;
      ctx.stroke();
      ctx.fillStyle = '#d8ffb5';
      ctx.beginPath();
      ctx.arc(0.42, -0.13, 0.07, 0, TAU);
      ctx.arc(0.42, 0.13, 0.07, 0, TAU);
      ctx.fill();
    } else {
      // BOSS
      const aura = 0.5 + Math.sin(t * 4 + m.seed) * 0.5;
      ctx.save();
      ctx.rotate(-m.facing + t * 0.3);
      ctx.beginPath();
      ctx.arc(0, 0, m.radius * (1.12 + aura * 0.08), 0, TAU);
      ctx.strokeStyle = `rgba(192, 140, 255, ${0.22 + aura * 0.18})`;
      ctx.lineWidth = 0.12;
      ctx.stroke();
      ctx.restore();

      const grad = ctx.createRadialGradient(-0.4, -0.45, 0.1, 0, 0, 1.8);
      grad.addColorStop(0, flash ? '#ffffff' : '#e2c4ff');
      grad.addColorStop(0.35, flash ? '#ffffff' : '#7e4fc4');
      grad.addColorStop(1, '#251438');
      ctx.beginPath();
      ctx.arc(0, 0, m.radius, 0, TAU);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = flash ? '#ffffff' : 'rgba(216, 181, 255, 0.85)';
      ctx.lineWidth = 0.12;
      ctx.stroke();

      // 王冠尖角
      ctx.save();
      ctx.rotate(t * 0.25);
      ctx.fillStyle = '#c08cff';
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * TAU;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 1.2, Math.sin(a) * 1.2);
        ctx.lineTo(Math.cos(a + 0.18) * 1.85, Math.sin(a + 0.18) * 1.85);
        ctx.lineTo(Math.cos(a + 0.36) * 1.15, Math.sin(a + 0.36) * 1.15);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 双眼
      ctx.fillStyle = '#ffb35c';
      ctx.shadowColor = '#ff9a3d';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(0.72, -0.32, 0.13, 0, TAU);
      ctx.arc(0.72, 0.32, 0.13, 0, TAU);
      ctx.fill();
      ctx.shadowBlur = 0;

      // 符文
      ctx.rotate(-m.facing + t * 0.5);
      ctx.strokeStyle = 'rgba(255, 195, 108, 0.45)';
      ctx.lineWidth = 0.04;
      ctx.beginPath();
      ctx.arc(0, 0, 0.72, 0, TAU);
      ctx.stroke();
    }

    ctx.restore();

    if (!dead) {
      const barW = m.kind === 'boss' ? 3.2 : m.kind === 'archer' ? 1.5 : 1.25;
      const barY = m.airborne ? m.y - 4.8 : m.y - (m.kind === 'boss' ? 2.2 : 1.05);
      const color = m.kind === 'boss' ? '#c08cff' : m.kind === 'archer' ? '#86e7ab' : '#ff8b74';
      drawHealthBar(m.x, barY, barW, m.kind === 'boss' ? 0.22 : 0.12, m.hp / m.maxHp, color);
      if (m.kind === 'boss') {
        ctx.save();
        ctx.fillStyle = '#d8b6ff';
        ctx.font = `700 0.55px "Cascadia Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('BOSS', m.x, barY - 0.18);
        ctx.restore();
      }
      if (t < m.invulnUntil) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.radius + 0.32, 0, TAU);
        ctx.strokeStyle = 'rgba(180, 245, 255, 0.5)';
        ctx.lineWidth = 0.07;
        ctx.setLineDash([0.16, 0.16]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }
  }

  function drawMonsterTelegraphs(t) {
    for (const m of game.monsters) {
      if (m.dead || m.airborne) continue;
      if (m.kind === 'normal' && (m.action === 'windup' || m.action === 'active')) {
        const p = m.action === 'active' ? 1 : clamp(1 - (m.actionEnd - t) / CFG.NORMAL.windup, 0, 1);
        ctx.save();
        ctx.beginPath();
        ctx.arc(m.x, m.y, CFG.NORMAL.attackRange, m.facing - 0.9, m.facing + 0.9);
        ctx.strokeStyle = `rgba(255, 110, 90, ${0.3 + p * 0.4})`;
        ctx.lineWidth = 0.08;
        ctx.stroke();
        ctx.restore();
      } else if (m.kind === 'archer' && m.action === 'windup') {
        const target = m.target;
        if (target) {
          ctx.save();
          ctx.strokeStyle = 'rgba(255, 190, 90, 0.35)';
          ctx.lineWidth = 0.04;
          ctx.setLineDash([0.25, 0.25]);
          ctx.beginPath();
          ctx.moveTo(m.x, m.y);
          ctx.lineTo(target.x, target.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      } else if (m.kind === 'boss' && m.action === 'windup') {
        ctx.save();
        ctx.beginPath();
        ctx.arc(m.x, m.y, CFG.BOSS.attackRange, m.facing - 0.8, m.facing + 0.8);
        ctx.strokeStyle = 'rgba(255, 100, 110, 0.55)';
        ctx.lineWidth = 0.12;
        ctx.stroke();
        ctx.restore();
      }

      if (m.kind === 'boss' && m.action === 'spin') {
        const pulse = 0.5 + Math.sin(t * 18) * 0.5;
        ctx.save();
        ctx.beginPath();
        ctx.arc(m.x, m.y, CFG.BOSS.spinRadius, 0, TAU);
        ctx.fillStyle = `rgba(255, 80, 80, ${0.06 + pulse * 0.06})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(255, 105, 94, ${0.45 + pulse * 0.3})`;
        ctx.lineWidth = 0.12;
        ctx.stroke();
        ctx.rotate(t * 12);
        ctx.strokeStyle = 'rgba(255, 191, 120, 0.75)';
        ctx.lineWidth = 0.08;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(m.x, m.y, CFG.BOSS.spinRadius * 0.72, i / 3 * TAU, i / 3 * TAU + 0.8);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  function drawArrow(a, t) {
    if (a.dead) return;
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.angle);
    ctx.strokeStyle = '#ffd88d';
    ctx.lineWidth = 0.07;
    ctx.shadowColor = '#ffb44f';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(-0.55, 0);
    ctx.lineTo(0.28, 0);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffe7a8';
    ctx.beginPath();
    ctx.moveTo(0.35, 0);
    ctx.lineTo(0.08, -0.13);
    ctx.lineTo(0.08, 0.13);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 220, 150, 0.45)';
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.moveTo(-0.55, -0.12);
    ctx.lineTo(-0.3, 0);
    ctx.lineTo(-0.55, 0.12);
    ctx.stroke();
    ctx.restore();
  }

  function drawEffects(t) {
    for (const e of game.effects) {
      const p = clamp((t - e.start) / e.dur, 0, 1);
      if (e.type === 'spark') {
        ctx.save();
        ctx.globalAlpha = 1 - p;
        ctx.fillStyle = e.color;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.size * (1 - p * 0.5), 0, TAU);
        ctx.fill();
        ctx.restore();
      } else if (e.type === 'slash') {
        const opacity = 1 - p;
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(e.facing);
        if (e.step === 2) {
          ctx.beginPath();
          ctx.arc(0, 0, e.range * (0.7 + p * 0.35), 0, TAU);
          ctx.strokeStyle = e.color;
          ctx.globalAlpha = opacity * 0.8;
          ctx.lineWidth = 0.14;
          ctx.shadowColor = e.color;
          ctx.shadowBlur = 14;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, 0, e.range * 0.55, 0, TAU);
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          ctx.globalAlpha = opacity * 0.65;
          ctx.lineWidth = 0.08;
          ctx.stroke();
        } else {
          const half = e.arc / 2;
          const start = e.step === 0 ? -half : half;
          const end = e.step === 0 ? half : -half;
          const sweep = end - start;
          const tip = start + sweep * clamp(p * 1.85, 0, 1);
          ctx.beginPath();
          ctx.arc(0, 0, e.range * (0.8 + p * 0.2), start, tip);
          ctx.strokeStyle = e.color;
          ctx.globalAlpha = opacity * 0.8;
          ctx.lineWidth = 0.16;
          ctx.shadowColor = e.color;
          ctx.shadowBlur = 14;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, 0, e.range * (0.58 + p * 0.3), start, tip);
          ctx.strokeStyle = 'rgba(255,255,255,0.85)';
          ctx.globalAlpha = opacity * 0.65;
          ctx.lineWidth = 0.08;
          ctx.stroke();
        }
        ctx.restore();
      } else if (e.type === 'deathRing') {
        ctx.save();
        ctx.globalAlpha = 1 - p;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (0.4 + p * 1.4), 0, TAU);
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 0.1;
        ctx.stroke();
        ctx.restore();
      } else if (e.type === 'slam') {
        ctx.save();
        ctx.globalAlpha = (1 - p) * 0.9;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (0.6 + p * 1.2), 0, TAU);
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 0.3;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * 0.8, 0, TAU);
        ctx.fillStyle = 'rgba(255, 92, 68, 0.12)';
        ctx.fill();
        ctx.restore();
      } else if (e.type === 'shieldCast') {
        ctx.save();
        ctx.globalAlpha = (1 - p) * 0.9;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 1.15 + p * 0.55, 0, TAU);
        ctx.strokeStyle = '#7cf2ff';
        ctx.lineWidth = 0.12;
        ctx.stroke();
        ctx.restore();
      } else if (e.type === 'shieldBreak') {
        ctx.save();
        ctx.globalAlpha = 1 - p;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 1.08 + p * 0.65, 0, TAU);
        ctx.strokeStyle = '#b9fbff';
        ctx.lineWidth = 0.16 - p * 0.08;
        ctx.setLineDash([0.22, 0.14]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      } else if (e.type === 'dash') {
        ctx.save();
        ctx.globalAlpha = (1 - p) * 0.7;
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 0.25;
        ctx.beginPath();
        ctx.moveTo(e.fromX, e.fromY);
        ctx.lineTo(e.x, e.y);
        ctx.stroke();
        ctx.restore();
      } else if (e.type === 'spawn') {
        ctx.save();
        ctx.globalAlpha = 1 - p;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (0.3 + p), 0, TAU);
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 0.12;
        ctx.stroke();
        ctx.restore();
      } else if (e.type === 'healStart') {
        ctx.save();
        ctx.globalAlpha = 1 - p;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 0.4 + p * 1.4, 0, TAU);
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 0.1;
        ctx.stroke();
        ctx.restore();
      } else if (e.type === 'muzzle') {
        ctx.save();
        ctx.globalAlpha = 1 - p;
        ctx.translate(e.x, e.y);
        ctx.rotate(e.angle);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0.8, -0.25);
        ctx.lineTo(0.8, 0.25);
        ctx.closePath();
        ctx.fillStyle = e.color;
        ctx.fill();
        ctx.restore();
      } else if (e.type === 'spinTick') {
        ctx.save();
        ctx.globalAlpha = (1 - p) * 0.35;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (0.8 + p * 0.2), 0, TAU);
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 0.1;
        ctx.stroke();
        ctx.restore();
      } else if (e.type === 'orbHit' || e.type === 'orbMuzzle' || e.type === 'orbDash' || e.type === 'orbCharge' || e.type === 'laserHit' || e.type === 'laserCast') {
        ctx.save();
        ctx.globalAlpha = (1 - p) * 0.9;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 0.22 + p * (e.type === 'laserCast' ? 1.2 : 0.68), 0, TAU);
        ctx.strokeStyle = e.color || (e.type === 'orbHit' ? '#ffb0b8' : '#8af4ff');
        ctx.lineWidth = 0.09;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function drawFloaters(t) {
    for (const f of game.floaters) {
      const p = clamp((t - f.start) / f.dur, 0, 1);
      ctx.save();
      ctx.globalAlpha = 1 - p * p;
      ctx.fillStyle = f.color;
      ctx.font = `700 ${Math.max(0.55, f.size / view.scale)}px "Cascadia Mono", "Microsoft YaHei", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = Math.max(0.5, 2 / view.scale);
      ctx.strokeText(f.text, f.x + f.drift * p, f.y - p * 1.4);
      ctx.fillText(f.text, f.x + f.drift * p, f.y - p * 1.4);
      ctx.restore();
    }
  }

  function render(t) {
    drawScreenBackdrop(t);

    const shakePower = SETTINGS.shake ? game.shake : 0;
    const shakeX = shakePower > 0 ? rand(-1, 1) * shakePower * 6 : 0;
    const shakeY = shakePower > 0 ? rand(-1, 1) * shakePower * 6 : 0;

    const mazeView = usesMazeView();
    const followView = usesFollowCamera();
    ctx.save();
    ctx.translate(view.cx + shakeX, view.cy + shakeY);
    ctx.scale(view.scale, view.scale);
    if (followView) ctx.translate(-view.camX, -view.camY);

    if (mazeView) drawMaze(t);
    else drawArena(t);
    drawWarnings(t);
    drawMonsterTelegraphs(t);

    if (game.state === 'menu' || game.state === 'matching') {
      // 开始界面背景中的装饰性擂台气息
      const pulse = 0.5 + Math.sin(t * 1.5) * 0.5;
      ctx.save();
      ctx.globalAlpha = 0.35;
      drawSpawnPoint(-20, 0, '#66efff', '');
      drawSpawnPoint(20, 0, '#ff8a96', '');
      ctx.beginPath();
      ctx.arc(0, 0, 2.4 + pulse * 0.2, 0, TAU);
      ctx.strokeStyle = 'rgba(255, 180, 84, 0.18)';
      ctx.lineWidth = 0.1;
      ctx.stroke();
      ctx.restore();
    }

    if (game.player || game.enemy) {
      const entities = [];
      for (const m of game.monsters) {
        if (m.dead) entities.push({ y: m.y, draw: () => drawMonster(m, t) });
      }
      if (game.player) entities.push({ y: game.player.y, draw: () => drawFighter(game.player, t) });
      if (game.enemy) entities.push({ y: game.enemy.y, draw: () => drawFighter(game.enemy, t) });
      if (isOrbStage()) {
        for (const orb of game.orbs) {
          if (orb && !orb.dead) entities.push({ y: orb.y, draw: () => drawOrb(orb, t) });
        }
      }
      for (const m of game.monsters) {
        if (!m.dead) entities.push({ y: m.y, draw: () => drawMonster(m, t) });
      }
      entities.sort((a, b) => a.y - b.y);
      for (const e of entities) e.draw();
    }

    for (const a of game.arrows) drawArrow(a, t);
    if (isOrbStage()) {
      drawOrbShots(t);
      drawLaserBeams(t);
    }
    drawEffects(t);
    drawFloaters(t);
    ctx.restore();

    drawMazeVision(t);
    drawMazeEnemyIndicator(t);

    // 受击闪光
    if (game.flash > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 122, 96, ${game.flash * 0.22})`;
      ctx.fillRect(0, 0, view.w, view.h);
      ctx.restore();
    }

    // 暗角
    const vignette = ctx.createRadialGradient(view.w / 2, view.h / 2, Math.min(view.w, view.h) * 0.28, view.w / 2, view.h / 2, Math.max(view.w, view.h) * 0.72);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, view.w, view.h);

    // 倒计时场景额外压暗
    if (game.state === 'countdown') {
      ctx.fillStyle = 'rgba(2, 6, 12, 0.14)';
      ctx.fillRect(0, 0, view.w, view.h);
    }
  }

  // =========================================================================
  // 14. 事件绑定
  // =========================================================================
  function bindEvents() {
    window.addEventListener('resize', () => {
      updateBattleLandscape();
      resizeCanvas();
    });
    window.addEventListener('orientationchange', () => setTimeout(() => {
      updateBattleLandscape();
      resizeCanvas();
    }, 80));

    window.addEventListener('keydown', (e) => {
      if (keyCaptureAction) {
        e.preventDefault();
        return;
      }
      if (e.code === 'Escape') {
        if (touchState.editing) {
          e.preventDefault();
          exitLayoutEdit();
          return;
        }
        if (!dom.screenSettings.hidden) {
          e.preventDefault();
          closeSettings();
          return;
        }
        if (!dom.screenRank.hidden) {
          e.preventDefault();
          closeRanking();
          return;
        }
      }
      const action = actionOfCode(e.code);
      if (!action) return;
      if (e.repeat) {
        if (action !== 'run') e.preventDefault();
        return;
      }
      switch (action) {
        case 'attack':
          e.preventDefault();
          input.attackHeld = true;
          input.attackQueued = true;
          Sound.init();
          break;
        case 'shield':
          e.preventDefault();
          Sound.init();
          if (game.player) tryActivateShield(game.player, nowSec());
          break;
        case 'dash':
          e.preventDefault();
          requestDash();
          break;
        case 'heal':
          e.preventDefault();
          requestHeal();
          break;
        case 'laser':
          e.preventDefault();
          requestLaser();
          break;
        case 'orb':
          e.preventDefault();
          toggleOrbMode();
          break;
        default:
          input.keys.add(e.code);
          if (action === 'up' || action === 'down' || action === 'left' || action === 'right') e.preventDefault();
      }
    });

    window.addEventListener('keyup', (e) => {
      const action = actionOfCode(e.code);
      if (!action) return;
      if (action === 'attack') {
        input.attackHeld = false;
      } else {
        input.keys.delete(e.code);
      }
    });

    window.addEventListener('blur', () => {
      input.keys.clear();
      input.attackHeld = false;
      input.attackQueued = false;
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        input.keys.clear();
        input.attackHeld = false;
        input.attackQueued = false;
      }
    });

    window.addEventListener('pointermove', (e) => {
      input.mouseX = e.clientX;
      input.mouseY = e.clientY;
      if (game.state === 'playing') updateCursor();
    }, { passive: true });

    canvas.addEventListener('pointerdown', (e) => {
      if (game.state !== 'playing' || game.paused) return;
      if (e.button === 0) {
        e.preventDefault();
        input.attackHeld = true;
        input.attackQueued = true;
        Sound.init();
      } else if (e.button === 2) {
        e.preventDefault();
        Sound.init();
        const p = game.player;
        if (!p || p.dead) return;
        tryActivateShield(p, nowSec());
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) input.attackHeld = false;
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());

    $('btnMatch').addEventListener('click', handleStartButton);
    $('btnAgain').addEventListener('click', handleResultPrimary);
    $('btnHome').addEventListener('click', goHome);
    $('btnRankings').addEventListener('click', openRanking);
    $('btnResultRank').addEventListener('click', openRanking);
    $('btnRankClose').addEventListener('click', closeRanking);

    dom.screenRank.addEventListener('click', (e) => {
      if (e.target === dom.screenRank) closeRanking();
    });

    bindSettingsEvents();
    bindTouchControls();
    bindCampaignNodes();
  }

  function bindCampaignNodes() {
    [dom.stageNode1, dom.stageNode2, dom.stageNode3, dom.stageNode4].forEach((node, idx) => {
      const stageNo = idx + 1;
      node.setAttribute('role', 'button');
      node.tabIndex = 0;
      const pick = () => {
        if (stageNo > campaignUnlockedStage()) {
          showToast(`击败第 ${stageNo - 1} 关的 AI 角色后才能选择第 ${stageNo} 关`, 'warn');
          return;
        }
        if (campaignSelection === stageNo) return;
        campaignSelection = stageNo;
        Sound.init();
        Sound.ui();
        renderStart();
      };
      node.addEventListener('click', pick);
      node.addEventListener('pointerup', (event) => {
        if (event.pointerType === 'touch' || event.pointerType === 'pen') pick();
      });
      node.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          pick();
        }
      });
    });
  }

  // =========================================================================
  // 15. 主循环 / 初始化
  // =========================================================================
  let lastFrame = performance.now() / 1000;

  function frame(ms) {
    const now = ms / 1000;
    const dt = clamp(now - lastFrame, 0, 0.05);
    lastFrame = now;
    game.now = now;

    update(dt, now);
    updateTouchVisibility();
    render(now);

    if (game.state === 'playing') updateCursor();
    requestAnimationFrame(frame);
  }

  function init() {
    initSettings();
    resizeCanvas();
    bindEvents();
    updateBattleLandscape();
    renderStart();
    updateNames();
    dom.hud.hidden = true;
    dom.cursorAim.hidden = true;
    requestAnimationFrame(frame);

    if (new URLSearchParams(location.search).has('autostart')) {
      setTimeout(startMatchmaking, 120);
    }

    // 便于调试观察当前状态；不参与游戏逻辑。
    window.__ringGame = game;
    window.__ringConfig = CFG;
    window.__ringView = view;
    window.__ringProfile = () => ({ ...profile });
    window.__ringSettings = () => SETTINGS;
    if (new URLSearchParams(location.search).has('debug')) {
      window.__ringTest = {
        endMatch,
        endByTimeout,
        openRanking,
        closeRanking,
        spawnMonster,
        applyDamage,
        applyStun,
        tryActivateShield,
        updateShield,
        performDash,
        tryStartAttack,
        tryHeal,
        checkMatchEnd,
        startMatchmaking,
        goHome,
        makeOrb,
        toggleOrbMode,
        tryFireLaser,
        addLaserCharge,
        openSettings,
        closeSettings,
        setDifficulty,
        aiFlags,
        enterLayoutEdit,
        exitLayoutEdit,
        enterBattleLandscape,
        exitBattleLandscape,
        updateBattleLandscape,
        drainLaserCharge,
        setTime(value) { game.time = Math.max(0, Number(value) || 0); },
        setRating(value) {
          profile.rating = Math.max(0, Number(value) || 0);
          profile.wins = 0;
          profile.losses = 0;
          profile.draws = 0;
          profile.stage = 1;
          profile.cleared = false;
          campaignSelection = null;
          game.stage = 1;
          saveProfile();
          renderStart();
          updateNames();
          updateHud();
        },
        setStage(value, cleared = false) {
          profile.stage = clamp(Math.floor(Number(value) || 1), 1, LAST_STAGE);
          profile.cleared = !!cleared;
          campaignSelection = null;
          game.stage = profile.stage;
          saveProfile();
          renderStart();
          updateHud();
        },
        selectStage(value) {
          campaignSelection = value == null ? null : clamp(Math.floor(Number(value) || 1), 1, LAST_STAGE);
          renderStart();
        },
        mazeEnemyIndicator: mazeEnemyIndicatorState,
        now: nowSec
      };
    }
  }

  init();
})();
