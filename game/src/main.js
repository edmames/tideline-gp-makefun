(() => {
  'use strict';

  const C = window.PALETTE;
  const canvas = document.getElementById('game');
  let ctx = canvas.getContext('2d', { alpha: false });
  const live = document.getElementById('status');
  const W = 1920;
  const H = 1080;
  const ROAD = window.TRACK;
  const LENGTH = ROAD.length;
  const roadWidth = window.ROAD_WIDTH;
  const cpMarks = window.CHECKPOINTS;
  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const mod = (v, n) => ((v % n) + n) % n;
  const normAngle = (a) => mod(a + Math.PI, TAU) - Math.PI;
  const roundRect = (c, x, y, w, h, r = 12) => {
    c.beginPath(); c.roundRect(x, y, w, h, r);
  };
  const mapX = (x) => 110 + x * 1.03;
  const mapY = (y) => 126 + y * 1.0;
  const fromMap = (x, y) => ({
    x: ((x - W / 2) / camera.zoom + camera.x - 110) / 1.03,
    y: (y - H / 2) / camera.zoom + camera.y - 126
  });
  const worldAt = (distance, lane = 0) => window.pointAtDistance(distance, lane);
  const seeded = (seed) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const COAST = [
    {x:-150,y:235},{x:30,y:36},{x:220,y:-92},{x:440,y:-128},{x:680,y:-101},{x:900,y:-162},
    {x:1110,y:-112},{x:1290,y:-75},{x:1445,y:7},{x:1555,y:104},{x:1622,y:225},{x:1654,y:395},
    {x:1690,y:520},{x:1650,y:656},{x:1570,y:764},{x:1450,y:842},{x:1280,y:885},{x:1080,y:900},
    {x:820,y:891},{x:580,y:872},{x:360,y:848},{x:170,y:810},{x:-80,y:760}
  ];
  const insideCoast = (x, y) => {
    let inside = false;
    for (let i = 0, j = COAST.length - 1; i < COAST.length; j = i++) {
      const a = COAST[i], b = COAST[j];
      if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  };
  const terrainMarks = [], trees = [], seaMarks = [], roadGrain = [];
  {
    const rng = seeded(72);
    let attempts = 0;
    while (terrainMarks.length < 530 && attempts++ < 9000) {
      const x = 30 + rng() * 1640, y = 45 + rng() * 820;
      const near = window.nearestTrack(x, y);
      if (!insideCoast(x, y) || Math.abs(near.offset) < 108) continue;
      terrainMarks.push({ x, y, size: 2 + rng() * 8, kind: Math.floor(rng() * 4), angle: rng() * TAU });
    }
    attempts = 0;
    while (trees.length < 76 && attempts++ < 6000) {
      const x = 22 + rng() * 1640, y = 35 + rng() * 850;
      const near = window.nearestTrack(x, y);
      if (!insideCoast(x, y) || Math.abs(near.offset) < 142) continue;
      trees.push({ x, y, size: 8 + rng() * 12, tone: Math.floor(rng() * 3), lean: (rng() - 0.5) * 0.35 });
    }
    attempts = 0;
    while (seaMarks.length < 1500 && attempts++ < 8000) {
      const sx = rng() * 3200, sy = rng() * 1500;
      const wx = (sx - 110) / 1.03, wy = sy - 126;
      if (insideCoast(wx, wy)) continue;
      seaMarks.push({ x: sx, y: sy, length: 8 + rng() * 36, angle: (rng() - 0.5) * 0.18, tone: rng(), width: 0.6 + rng() * 1.2 });
    }
    for (let i = 0; i < 820; i++) {
      const p = worldAt(rng() * LENGTH, (rng() - .5) * 74);
      roadGrain.push({ x: p.x, y: p.y, size: .45 + rng() * 1.7, tone: rng(), angle: rng() * TAU });
    }
  }

  let dpr = 1;
  let scale = 1;
  let ox = 0;
  let oy = 0;
  let cssWidth = 0;
  let cssHeight = 0;
  let stage = 'title';
  let countdown = 3;
  let raceTime = 0;
  let lastTime = 0;
  let accumulator = 0;
  let cameraShake = 0;
  let staticScene = null;
  let camera = { zoom: 1, x: W / 2, y: H / 2 };
  let cameraMode = 0;
  let finishCameraTransition = null;
  let finishConfetti = [];
  let statusText = '';
  let toastTimer = 0;
  let toastText = '';
  let buttons = {};
  let pointer = { x: 0, y: 0, left: false, right: false, inside: false };
  let keys = new Set();
  let particles = [];
  let skidMarks = [];
  let skidTimer = 0;
  let lastSkidWheels = [];
  let lapSplits = [];
  let player;
  let rivals;

  const layout = {
    start: { x: 443, y: 712, w: 286, h: 56 },
    resume: { x: 816, y: 570, w: 288, h: 64 },
    restart: { x: 816, y: 650, w: 288, h: 56 },
    titleRestart: { x: 458, y: 713, w: 278, h: 52 }
  };

  function resize() {
    const r = canvas.getBoundingClientRect();
    cssWidth = Math.max(1, r.width);
    cssHeight = Math.max(1, r.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    scale = Math.min(cssWidth / W, cssHeight / H);
    ox = (cssWidth - W * scale) / 2;
    oy = (cssHeight - H * scale) / 2;
  }
  window.addEventListener('resize', resize);
  resize();

  function cleanPlayer() {
    const p = worldAt(46, -10);
    return {
      x: p.x, y: p.y, angle: p.angle, vx: 0, vy: 0, speed: 0,
      distance: 46, lastDistance: 46, completed: 0, nextCheckpoint: 0,
      drift: 0, offroad: false, braking: false, collisionFlash: 0, lap: 1, lastLapTime: 0,
      bestLapTime: null, previousLapStart: 0, lastSteer: 0, finishedAt: null
    };
  }

  function cleanRivals() {
    return [
      { name: 'M. SATO', number: '08', pace: 250, cornerLoss: 0.14, distance: 8, lane: 22, color: C.coral, phase: 0.2 },
      { name: 'L. MORENO', number: '31', pace: 270, cornerLoss: 0.18, distance: -54, lane: -22, color: C.yellow, phase: 1.4 },
      { name: 'A. KIM', number: '16', pace: 285, cornerLoss: 0.22, distance: -116, lane: 22, color: C.mint, phase: 2.8 }
    ].map((r) => {
      const p = worldAt(r.distance, r.lane);
      return { ...r, baseLane: r.lane, targetLane: r.lane, x: p.x, y: p.y, angle: p.angle,
        speed: 0, braking: false, finishedAt: null, coastDistance: 0, passUntil: -1 };
    });
  }

  function resetGame(toTitle = true) {
    player = cleanPlayer();
    rivals = cleanRivals();
    stage = toTitle ? 'title' : 'countdown';
    countdown = 3;
    raceTime = 0;
    accumulator = 0;
    cameraShake = 0;
    particles = [];
    skidMarks = [];
    skidTimer = 0;
    lastSkidWheels = [];
    pointer.left = false;
    pointer.right = false;
    keys.clear();
    finishConfetti = [];
    camera = { zoom: 1, x: W / 2, y: H / 2 };
    cameraMode = toTitle ? 0 : 1;
    finishCameraTransition = null;
    lapSplits = [];
    toastText = ''; toastTimer = 0;
    if (!toTitle) announce('Formation lap. Three seconds to green.');
  }

  function announce(message) {
    if (message !== statusText) {
      statusText = message;
      live.textContent = message;
    }
  }

  function startRace() {
    if (stage === 'title' || stage === 'finished') resetGame(false);
  }

  function restartRace() {
    resetGame(false);
  }

  function togglePause() {
    if (stage === 'race') {
      stage = 'paused';
      pointer.left = false;
      pointer.right = false;
      announce('Race paused. Press P or Escape to resume.');
    } else if (stage === 'paused') {
      stage = 'race';
      announce(`Back on track. Lap ${Math.min(window.TOTAL_LAPS, player.completed + 1)} of ${window.TOTAL_LAPS}.`);
    }
  }

  function activeButton(x, y) {
    for (const [name, b] of Object.entries(buttons)) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return name;
    }
    return '';
  }

  function screenPoint(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale };
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointermove', (e) => {
    const p = screenPoint(e); pointer.x = p.x; pointer.y = p.y; pointer.inside = true;
  });
  canvas.addEventListener('pointerleave', () => { pointer.inside = false; });
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const p = screenPoint(e); pointer.x = p.x; pointer.y = p.y;
    const hit = activeButton(p.x, p.y);
    if (hit === 'start') startRace();
    else if (hit === 'resume') togglePause();
    else if (hit === 'restart' || hit === 'titleRestart') restartRace();
    else if (hit === 'racePause') togglePause();
    else if (stage === 'title') startRace();
    else if (stage === 'finished') restartRace();
    else if (e.button === 0) pointer.left = true;
    else if (e.button === 2) pointer.right = true;
    if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
  });
  const releasePointer = (e) => {
    if (e.button === 0) pointer.left = false;
    if (e.button === 2) pointer.right = false;
  };
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', () => { pointer.left = false; pointer.right = false; });
  canvas.addEventListener('lostpointercapture', () => { pointer.left = false; pointer.right = false; });

  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
    keys.add(key);
    if ((key === 'p' || key === 'escape') && !e.repeat) togglePause();
    if (key === 'r' && !e.repeat) restartRace();
    if (key === 'c' && !e.repeat) cameraMode = (cameraMode + 1) % 3;
    if ((key === 'enter' || key === ' ') && stage === 'title' && !e.repeat) startRace();
    if (key === 'enter' && stage === 'paused' && !e.repeat) togglePause();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  function suspendInput() {
    keys.clear(); pointer.left = false; pointer.right = false;
    if (stage === 'race') togglePause();
  }
  window.addEventListener('blur', suspendInput);
  document.addEventListener('visibilitychange', () => { if (document.hidden) suspendInput(); });

  function closestOnTrack(x, y) {
    return window.nearestTrack(x, y);
  }

  function aiCornerMultiplier(distance, cornerLoss) {
    const position = mod(distance, LENGTH);
    let strongestCorner = 0;
    for (let i = 0; i < ROAD.segments.length; i++) {
      const segment = ROAD.segments[i];
      const previous = ROAD.segments[(i + ROAD.segments.length - 1) % ROAD.segments.length];
      const turn = Math.abs(normAngle(Math.atan2(segment.dy, segment.dx) - Math.atan2(previous.dy, previous.dx)));
      const severity = clamp((turn - 0.24) / 1.08, 0, 1);
      if (!severity) continue;
      const offset = mod(position - segment.start + LENGTH / 2, LENGTH) - LENGTH / 2;
      if (offset < -86 || offset > 65) continue;
      const influence = Math.sin(((offset + 86) / 151) * Math.PI) ** 2;
      strongestCorner = Math.max(strongestCorner, severity * influence);
    }
    return 1 - strongestCorner * cornerLoss;
  }

  function updateRivals(dt) {
    const raceDistance = LENGTH * window.TOTAL_LAPS;
    // Sample traffic before advancing anyone: array order cannot decide an overtake.
    const traffic = rivals.filter((r) => r.finishedAt === null)
      .map((r) => ({ number: r.number, distance: r.distance, lane: r.lane, speed: r.speed }));
    const nearPlayer = closestOnTrack(player.x, player.y);
    if (Math.abs(nearPlayer.offset) < roadWidth * .48) {
      traffic.push({ number: '27', distance: player.distance, lane: nearPlayer.offset, speed: player.speed });
    }
    for (const rival of rivals) {
      if (rival.distance >= raceDistance) {
        rival.distance = raceDistance;
        if (rival.finishedAt === null) rival.finishedAt = raceTime;
        // Keep the scoring distance capped, but coast clear of the finish stripe.
        const before = rival.speed;
        rival.speed = Math.max(0, rival.speed - 230 * dt);
        rival.coastDistance += rival.speed * dt;
        rival.braking = rival.speed < before - .1;
        const p = worldAt(rival.distance + rival.coastDistance, rival.lane);
        rival.x = p.x; rival.y = p.y; rival.angle = p.angle;
        continue;
      }
      const wave = Math.sin(raceTime * 0.13 + rival.phase) * 5;
      let target = rival.pace * aiCornerMultiplier(rival.distance, rival.cornerLoss) + wave;
      let leader = null;
      let nearestGap = 140;
      for (const other of traffic) {
        if (other.number === rival.number) continue;
        const gap = mod(other.distance - rival.distance + LENGTH / 2, LENGTH) - LENGTH / 2;
        if (gap > 0 && gap < nearestGap && Math.abs(other.lane - rival.lane) < 32) {
          leader = other; nearestGap = gap;
        }
      }
      const committed = rival.distance < rival.passUntil;
      let lane = committed ? rival.targetLane : rival.baseLane;
      if (!committed && leader && (leader.speed < target + 8 || nearestGap < 70)) {
        const passingLane = leader.lane >= 0 ? -32 : 32;
        const laneClear = traffic.every((other) => {
          const gap = mod(other.distance - rival.distance + LENGTH / 2, LENGTH) - LENGTH / 2;
          return other.number === rival.number || Math.abs(gap) > 66 || Math.abs(other.lane - passingLane) > 29;
        });
        lane = laneClear ? passingLane : rival.lane;
        if (laneClear) rival.passUntil = rival.distance + nearestGap + 80;
      }
      // Lift while changing lanes too, until there is real lateral clearance.
      if (leader && Math.abs(leader.lane - rival.lane) < 31 && nearestGap < 62) {
        target = Math.min(target, Math.max(0, leader.speed + (nearestGap - 46) * 3));
      }
      rival.targetLane = lane;
      rival.lane += clamp(lane - rival.lane, -34 * dt, 34 * dt);
      const before = rival.speed;
      rival.speed += clamp(target - rival.speed, -370 * dt, 245 * dt);
      rival.braking = rival.speed < before - .1;
      rival.distance = Math.min(raceDistance, rival.distance + rival.speed * dt);
      if (rival.distance >= raceDistance) {
        rival.finishedAt = raceTime;
      }
      const p = worldAt(rival.distance, rival.lane);
      const ahead = worldAt(rival.distance + 23, rival.lane);
      const heading = Math.atan2(ahead.y - p.y, ahead.x - p.x);
      rival.x = p.x; rival.y = p.y;
      rival.angle = normAngle(rival.angle + normAngle(heading - rival.angle) * (1 - Math.exp(-dt * 12)));
    }
  }

  function updatePlayer(dt) {
    const forward = keys.has('w') || keys.has('arrowup') || pointer.left;
    const braking = keys.has('s') || keys.has('arrowdown') || pointer.right;
    const drifting = keys.has(' ') || (pointer.left && keys.has('shift'));
    const left = keys.has('a') || keys.has('arrowleft');
    const right = keys.has('d') || keys.has('arrowright');
    let steer = (right ? 1 : 0) - (left ? 1 : 0);
    if (pointer.inside && stage === 'race' && (pointer.left || pointer.right)) {
      const target = fromMap(pointer.x, pointer.y);
      steer = clamp(normAngle(Math.atan2(target.y - player.y, target.x - player.x) - player.angle) / 0.82, -1, 1);
    }
    player.lastSteer = steer;

    const forwardX = Math.cos(player.angle);
    const forwardY = Math.sin(player.angle);
    const velocity = Math.hypot(player.vx, player.vy);
    const longitudinal = player.vx * forwardX + player.vy * forwardY;
    const reversing = braking && !forward && (velocity < 1 || longitudinal < -velocity * 0.7);
    player.braking = braking && !reversing && velocity > 1;
    // Brake wins over throttle and dissipates actual motion, including a slide.
    const acceleration = braking ? (reversing ? -410 : 0) : (forward ? 250 : 0);
    const brakeScale = player.braking ? Math.max(0, 1 - 410 * dt / velocity) : 1;
    let vx = player.vx * brakeScale + forwardX * acceleration * dt;
    let vy = player.vy * brakeScale + forwardY * acceleration * dt;
    const near = closestOnTrack(player.x, player.y);
    const edge = Math.abs(near.offset);
    player.offroad = edge > roadWidth * 0.47;
    if (player.offroad) {
      const normalX = -Math.sin(near.angle);
      const normalY = Math.cos(near.angle);
      vx -= normalX * Math.sign(near.offset) * 48 * dt;
      vy -= normalY * Math.sign(near.offset) * 48 * dt;
      vx *= Math.pow(0.996, dt * 60);
      vy *= Math.pow(0.996, dt * 60);
      toastText = 'GRAVEL'; toastTimer = Math.max(toastTimer, 0.22);
    }
    const speedNow = Math.hypot(vx, vy);
    const friction = forward || braking ? 0.996 : 0.985;
    const damp = Math.pow(player.offroad ? friction * 0.989 : friction, dt * 60);
    vx *= damp; vy *= damp;
    const max = player.offroad ? 164 : window.MAX_SPEED;
    const limited = Math.hypot(vx, vy);
    if (limited > max) { vx *= max / limited; vy *= max / limited; }

    const speedFraction = clamp(speedNow / window.MAX_SPEED, 0, 1);
    const driftFactor = drifting ? 1.2 : 1;
    const turnRate = (0.4 + speedFraction * 2.3) * driftFactor;
    const yaw = steer * turnRate * dt;
    player.angle = normAngle(player.angle + yaw);
    const velocityYaw = yaw * (drifting ? 0.46 : 1);
    const cosYaw = Math.cos(velocityYaw), sinYaw = Math.sin(velocityYaw);
    const turnedVx = vx * cosYaw - vy * sinYaw;
    const turnedVy = vx * sinYaw + vy * cosYaw;
    vx = turnedVx; vy = turnedVy;
    if (drifting && Math.abs(steer) > 0.08 && speedNow > 65) {
      const side = steer * (drifting ? 0.48 : 0.18) * speedFraction;
      vx += -Math.sin(player.angle) * side * 110 * dt;
      vy += Math.cos(player.angle) * side * 110 * dt;
      player.drift = mix(player.drift, clamp(Math.abs(steer) * speedFraction, 0, 1), 1 - Math.exp(-dt * 7));
    } else player.drift = mix(player.drift, 0, 1 - Math.exp(-dt * 4));

    // Tire scrub rises with steering load and speed, not track position.
    // Gentle bends stay fast; drifting cannot bypass the cornering cost.
    const cornerLoad = clamp((Math.abs(steer) - 0.22) / 0.78, 0, 1);
    const scrub = Math.exp(-2.2 * cornerLoad * cornerLoad * speedFraction * speedFraction * (drifting ? 1.25 : 1) * dt);
    vx *= scrub; vy *= scrub;
    const finalSpeed = Math.hypot(vx, vy);
    if (finalSpeed > max) { vx *= max / finalSpeed; vy *= max / finalSpeed; }

    player.vx = vx; player.vy = vy;
    player.speed = Math.hypot(vx, vy);
    player.x += vx * dt;
    player.y += vy * dt;
    player.collisionFlash = Math.max(0, player.collisionFlash - dt * 3);
    cameraShake = Math.max(0, cameraShake - dt * 20);

    for (const rival of rivals) {
      const dx = player.x - rival.x;
      const dy = player.y - rival.y;
      const d = Math.hypot(dx, dy);
      if (d > 0 && d < 28) {
        const push = (28 - d) * 0.56;
        player.x += dx / d * push;
        player.y += dy / d * push;
        player.vx += dx / d * 16;
        player.vy += dy / d * 16;
        player.vx *= 0.92; player.vy *= 0.92;
        player.collisionFlash = 0.7;
        cameraShake = 2.3;
      }
    }
    player.speed = Math.hypot(player.vx, player.vy);

    const now = closestOnTrack(player.x, player.y);
    let delta = now.distance - player.lastDistance;
    if (delta > LENGTH / 2) delta -= LENGTH;
    if (delta < -LENGTH / 2) delta += LENGTH;
    player.lastDistance = now.distance;
    if (delta > 0 && stage === 'race') {
      const old = player.distance;
      player.distance += delta;
      updateCheckpoints(old, player.distance);
    } else if (delta < 0) {
      player.distance += delta;
      player.distance = Math.max(0, player.distance);
    }
    // Only ordered checkpoint crossings may award a lap, never distance alone.
    if (delta > 0 && now.distance < near.distance && stage === 'race' &&
        player.distance >= (player.completed + 1) * LENGTH) {
      player.distance = player.completed * LENGTH + now.distance;
      player.nextCheckpoint = 0;
    }
    player.lap = Math.min(window.TOTAL_LAPS, player.completed + 1);

    if (player.drift > 0.28 && Math.abs(steer) > 0.3 && player.speed > 140) {
      if (Math.random() < dt * 20) {
        particles.push({ x: player.x - forwardX * 16, y: player.y - forwardY * 16, life: 0.52, total: 0.52, size: 4 + Math.random() * 4 });
      }
      skidTimer -= dt;
      if (skidTimer <= 0) {
        const rearX = player.x - forwardX * 18;
        const rearY = player.y - forwardY * 18;
        for (let wheel = 0; wheel < 2; wheel++) {
          const side = wheel === 0 ? -9 : 9;
          const point = { x: rearX - Math.sin(player.angle) * side, y: rearY + Math.cos(player.angle) * side };
          const previous = lastSkidWheels[wheel];
          if (previous && Math.hypot(point.x - previous.x, point.y - previous.y) < 45) {
            skidMarks.push({ x1: previous.x, y1: previous.y, x2: point.x, y2: point.y, life: 3.2 });
          }
          lastSkidWheels[wheel] = point;
        }
        if (skidMarks.length > 700) skidMarks.splice(0, skidMarks.length - 700);
        skidTimer = 0.07;
      }
    } else {
      skidTimer = 0;
      lastSkidWheels = [];
    }
    if (player.offroad && player.speed > 35 && Math.random() < dt * 25) {
      particles.push({ x: player.x - forwardX * 18, y: player.y - forwardY * 18,
        life: .65, total: .65, dust: true, size: 5 + Math.random() * 8 });
    }
  }

  function updateCheckpoints(oldDistance, newDistance) {
    for (;;) {
      const lapBase = player.completed * LENGTH;
      const target = player.nextCheckpoint < cpMarks.length
        ? lapBase + cpMarks[player.nextCheckpoint] * LENGTH
        : (lapBase + LENGTH);
      if (newDistance < target || oldDistance > target) break;
      if (player.nextCheckpoint < cpMarks.length) {
        player.nextCheckpoint += 1;
        toastText = `SECTOR ${player.nextCheckpoint} CLEAR`;
        toastTimer = 1.1;
      } else {
        if (newDistance - oldDistance > 0) {
          const lapTime = raceTime - player.previousLapStart;
          player.lastLapTime = lapTime;
          lapSplits.push(lapTime);
          if (player.bestLapTime === null || lapTime < player.bestLapTime) player.bestLapTime = lapTime;
          if (player.completed < window.TOTAL_LAPS - 1) {
            player.completed += 1;
            player.nextCheckpoint = 0;
            player.previousLapStart = raceTime;
            toastText = `LAP ${player.completed + 1} / ${window.TOTAL_LAPS}`;
            toastTimer = 1.6;
            announce(`Lap ${player.completed + 1} of ${window.TOTAL_LAPS}.`);
          } else {
            player.completed = window.TOTAL_LAPS;
            player.finishedAt = raceTime;
            stage = 'finished';
            finishConfetti = makeFinishConfetti(player.x, player.y, 56);
            announce(`Finished. ${formatTime(raceTime)}. Press R to race again.`);
            break;
          }
        }
        break;
      }
    }
  }

  function update(dt) {
    if (toastTimer > 0) toastTimer -= dt;
    if (stage === 'countdown') {
      countdown -= dt;
      if (countdown <= 0) { stage = 'race'; raceTime = 0; announce('Green flag. Race on.'); }
      return;
    }
    if (stage !== 'race') return;
    raceTime += dt;
    updateRivals(dt);
    updatePlayer(dt);
    particles = particles.filter((p) => (p.life -= dt) > 0);
    skidMarks = skidMarks.filter((mark) => (mark.life -= dt) > 0);
  }

  function formatTime(t) {
    const safe = Math.max(0, t || 0);
    const min = Math.floor(safe / 60);
    const sec = Math.floor(safe % 60);
    const cent = Math.floor((safe % 1) * 100);
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cent).padStart(2, '0')}`;
  }

  function path(points, close = false) {
    ctx.beginPath();
    points.forEach((p, i) => i === 0 ? ctx.moveTo(mapX(p.x), mapY(p.y)) : ctx.lineTo(mapX(p.x), mapY(p.y)));
    if (close) ctx.closePath();
  }

  function trackPath() {
    path(ROAD.points, true);
  }

  function drawCoast() {
    const water = ctx.createLinearGradient(150, 30, 1650, 980);
    water.addColorStop(0, '#244f5a'); water.addColorStop(0.38, '#1b414c'); water.addColorStop(0.76, '#183843'); water.addColorStop(1, '#152f39');
    ctx.fillStyle = water; ctx.fillRect(0, 0, 3200, 1500);
    const sunset = ctx.createRadialGradient(2010, 276, 10, 2010, 276, 520);
    sunset.addColorStop(0, 'rgba(244,166,104,.23)'); sunset.addColorStop(.28, 'rgba(214,129,90,.11)'); sunset.addColorStop(1, 'rgba(214,129,90,0)');
    ctx.fillStyle = sunset; ctx.fillRect(1490, 0, 1040, 900);
    for (const mark of seaMarks) {
      ctx.save(); ctx.translate(mark.x, mark.y); ctx.rotate(mark.angle);
      ctx.strokeStyle = mark.tone > .83 ? 'rgba(250,192,131,.34)' : `rgba(170,211,203,${.07 + mark.tone * .11})`;
      ctx.lineWidth = mark.width; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-mark.length / 2, 0); ctx.quadraticCurveTo(0, -2.2, mark.length / 2, 0); ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.fillStyle = 'rgba(250,205,148,.10)'; ctx.beginPath(); ctx.arc(2010, 276, 56, 0, TAU); ctx.fill();
    ctx.fillStyle = '#edbe8b'; ctx.beginPath(); ctx.arc(2010, 276, 24, 0, TAU); ctx.fill();
    for (let i = 0; i < 38; i++) {
      const y = 316 + i * 12, half = 17 + i * 2.4 + Math.sin(i * 3.2) * 13;
      ctx.strokeStyle = `rgba(242,192,132,${.22 - i * .004})`; ctx.lineWidth = i % 4 === 0 ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(2010 - half, y); ctx.lineTo(2010 + half, y); ctx.stroke();
    }
    ctx.restore();
    drawSailboat(1955, 701, .7, -.16);
    drawSailboat(2150, 560, .46, .22);

    ctx.save();
    ctx.beginPath();
    COAST.forEach((p, i) => i ? ctx.lineTo(mapX(p.x), mapY(p.y)) : ctx.moveTo(mapX(p.x), mapY(p.y)));
    ctx.closePath();
    ctx.fillStyle = 'rgba(12,27,32,.26)'; ctx.lineWidth = 27; ctx.strokeStyle = 'rgba(12,27,32,.26)'; ctx.stroke();
    const ground = ctx.createLinearGradient(250, 180, 1500, 950);
    ground.addColorStop(0, '#75806b'); ground.addColorStop(.38, '#657563'); ground.addColorStop(.72, '#596e5f'); ground.addColorStop(1, '#4d6257');
    ctx.fillStyle = ground; ctx.fill();
    ctx.strokeStyle = '#b98e64'; ctx.lineWidth = 34; ctx.stroke();
    ctx.strokeStyle = '#d6b07b'; ctx.lineWidth = 20; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,230,182,.56)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.restore();

    for (const mark of terrainMarks) {
      const sx = mapX(mark.x), sy = mapY(mark.y);
      const size = mark.size;
      if (mark.kind === 0) {
        ctx.fillStyle = 'rgba(37,55,46,.13)'; ctx.beginPath(); ctx.ellipse(sx, sy, size * 2.4, size * 1.3, mark.angle, 0, TAU); ctx.fill();
      } else if (mark.kind < 3) {
        ctx.strokeStyle = mark.kind === 1 ? 'rgba(177,183,132,.32)' : 'rgba(48,73,54,.25)';
        ctx.lineWidth = .8 + size * .08; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(sx - Math.cos(mark.angle) * size, sy - Math.sin(mark.angle) * size);
        ctx.lineTo(sx + Math.cos(mark.angle) * size, sy + Math.sin(mark.angle) * size); ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(199,178,135,.26)'; ctx.beginPath(); ctx.ellipse(sx, sy, size * 1.25, size * .72, mark.angle, 0, TAU); ctx.fill();
      }
    }

    for (const tree of trees) drawTree(tree);

    drawLighthouse(1580, 315);
    drawDuneGrass(210, 530, 230, 125, 0.19);
    drawDuneGrass(960, 835, 260, 56, 0.17);

    ctx.save();
    ctx.font = '700 15px Arial, sans-serif'; ctx.letterSpacing = '3px';
    ctx.fillStyle = 'rgba(247, 238, 211, .64)';
    ctx.fillText('NORTH BREAKWATER', 738, 358);
    ctx.font = '11px Arial, sans-serif'; ctx.letterSpacing = '2px';
    ctx.fillStyle = 'rgba(246, 235, 209, .48)';
    ctx.fillText('PACIFIC  /  19:42', 1510, 300);
    ctx.fillStyle = 'rgba(24,48,52,.42)';
    ctx.fillText('SALT MARSH', 610, 630);
    ctx.restore();
  }

  function drawTree(tree) {
    const sx = mapX(tree.x), sy = mapY(tree.y), size = tree.size;
    const crowns = [['#334c3b','#496344','#82906a'], ['#3c4e39','#5c6945','#a08b5d'], ['#314b45','#476a57','#77907a']][tree.tone];
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(tree.lean);
    ctx.fillStyle = 'rgba(20,34,31,.24)'; ctx.beginPath(); ctx.ellipse(4, size * .55, size * 1.25, size * .62, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#5a5140'; ctx.fillRect(-size * .12, -size * .05, size * .25, size * .83);
    ctx.fillStyle = crowns[0]; ctx.beginPath(); ctx.arc(-size * .28, -size * .12, size * .72, 0, TAU); ctx.fill();
    ctx.fillStyle = crowns[1]; ctx.beginPath(); ctx.arc(size * .27, -size * .19, size * .67, 0, TAU); ctx.fill();
    ctx.fillStyle = crowns[2]; ctx.beginPath(); ctx.ellipse(-size * .12, -size * .62, size * .48, size * .28, -.35, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawDuneGrass(x, y, w, h, alpha) {
    const sx = mapX(x), sy = mapY(y);
    ctx.save(); ctx.globalAlpha = alpha;
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, w * .58);
    glow.addColorStop(0, '#d4b878'); glow.addColorStop(1, 'rgba(212,184,120,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.ellipse(sx, sy, w * .55, h * .55, -.2, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawSailboat(x, y, size, angle) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(size, size);
    ctx.strokeStyle = 'rgba(190,221,210,.17)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-2, 28); ctx.quadraticCurveTo(-3, 54, -16, 79);
    ctx.moveTo(4, 29); ctx.quadraticCurveTo(16, 56, 20, 72); ctx.stroke();
    ctx.fillStyle = 'rgba(9,24,30,.4)'; ctx.beginPath(); ctx.ellipse(4, 8, 12, 35, .1, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e9d8b8'; ctx.beginPath(); ctx.moveTo(0, -31); ctx.quadraticCurveTo(-16, 3, 0, 33);
    ctx.quadraticCurveTo(14, 8, 0, -31); ctx.fill();
    ctx.fillStyle = '#42575b'; ctx.fillRect(-4, 3, 7, 17);
    ctx.strokeStyle = '#b4b2a1'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(0, 23); ctx.stroke();
    ctx.fillStyle = '#f6e8c9'; ctx.beginPath(); ctx.moveTo(0, -23); ctx.lineTo(-23, 12); ctx.lineTo(-2, 18); ctx.fill();
    ctx.fillStyle = '#d1875f'; ctx.beginPath(); ctx.moveTo(2, -15); ctx.lineTo(15, 17); ctx.lineTo(2, 16); ctx.fill();
    ctx.restore();
  }

  function drawLighthouse(x, y) {
    const sx = mapX(x), sy = mapY(y);
    ctx.save(); ctx.translate(sx, sy);
    ctx.fillStyle = 'rgba(18, 30, 33, .35)';
    ctx.beginPath(); ctx.ellipse(0, 18, 23, 8, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ddd5bf';
    ctx.beginPath(); ctx.moveTo(-12, 17); ctx.lineTo(-8, -23); ctx.lineTo(8, -23); ctx.lineTo(12, 17); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#bd604b'; ctx.fillRect(-10, -12, 20, 5);
    ctx.fillStyle = '#23353b'; ctx.fillRect(-12, -28, 24, 8);
    ctx.fillStyle = C.yellow; ctx.fillRect(-5, -25, 10, 4);
    ctx.fillStyle = C.orange; ctx.beginPath(); ctx.moveTo(-14, -31); ctx.lineTo(0, -40); ctx.lineTo(14, -31); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255, 210, 122, .42)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -23); ctx.lineTo(-72, -66); ctx.moveTo(0, -23); ctx.lineTo(78, -62); ctx.stroke();
    ctx.restore();
  }

  function drawRoad() {
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const [from, to] of [[.27, .33], [.45, .51], [.63, .68]]) {
      ctx.beginPath();
      for (let i = 0; i <= 25; i++) {
        const p = worldAt(mix(from, to, i / 25) * LENGTH);
        if (!i) ctx.moveTo(mapX(p.x), mapY(p.y)); else ctx.lineTo(mapX(p.x), mapY(p.y));
      }
      ctx.strokeStyle = '#436f66'; ctx.lineWidth = 171; ctx.stroke();
      ctx.strokeStyle = 'rgba(220,219,179,.28)'; ctx.lineWidth = 158; ctx.setLineDash([2, 10]); ctx.stroke(); ctx.setLineDash([]);
    }
    trackPath(); ctx.strokeStyle = 'rgba(18,27,29,.72)'; ctx.lineWidth = 137; ctx.stroke();
    trackPath(); ctx.strokeStyle = '#a9825e'; ctx.lineWidth = 120; ctx.stroke();
    trackPath(); ctx.strokeStyle = C.white; ctx.lineWidth = 112; ctx.stroke();
    ctx.lineCap = 'butt';
    trackPath(); ctx.strokeStyle = C.orange; ctx.lineWidth = 112; ctx.setLineDash([20, 20]); ctx.stroke();
    ctx.setLineDash([]); ctx.lineCap = 'round';
    trackPath(); ctx.strokeStyle = C.asphalt; ctx.lineWidth = roadWidth; ctx.stroke();
    trackPath(); ctx.strokeStyle = 'rgba(9,17,20,.14)'; ctx.lineWidth = 37; ctx.stroke();
    for (const mark of roadGrain) {
      const sx = mapX(mark.x), sy = mapY(mark.y);
      ctx.fillStyle = mark.tone > .58 ? 'rgba(197,193,170,.12)' : 'rgba(12,19,22,.14)';
      ctx.beginPath(); ctx.ellipse(sx, sy, mark.size * 1.55, mark.size * .62, mark.angle, 0, TAU); ctx.fill();
    }
    drawSkidMarks();
    trackPath(); ctx.strokeStyle = 'rgba(247,240,223,.18)'; ctx.lineWidth = 1.5; ctx.setLineDash([24, 48]); ctx.stroke();
    ctx.setLineDash([]); ctx.restore();
    drawFinishLine();
    drawRoadFurniture();
  }

  function drawSkidMarks() {
    const corners = [.105, .175, .285, .405, .535, .67, .795, .88];
    ctx.save(); ctx.lineCap = 'round';
    for (const progress of corners) {
      const start = progress * LENGTH - 48;
      for (const lane of [-23, -15, 15, 23]) {
        ctx.beginPath();
        for (let i = 0; i <= 9; i++) {
          const p = worldAt(start + i * 10, lane + Math.sin(i * .68 + lane) * 2.1);
          if (!i) ctx.moveTo(mapX(p.x), mapY(p.y)); else ctx.lineTo(mapX(p.x), mapY(p.y));
        }
        ctx.strokeStyle = lane < 0 ? 'rgba(10,16,18,.30)' : 'rgba(10,16,18,.20)';
        ctx.lineWidth = lane % 2 ? 2.4 : 1.6; ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawFinishLine() {
    const p = window.pointAtDistance(0);
    const x = mapX(p.x), y = mapY(p.y);
    ctx.save(); ctx.translate(x, y); ctx.rotate(p.angle);
    const cell = 14, along = 22, rows = 8;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < 2; col++) {
        ctx.fillStyle = (row + col) % 2 ? '#f4ead2' : '#182027';
        ctx.fillRect(col * along - along, -roadWidth * 0.48 + row * cell, along, cell);
      }
    }
    ctx.restore();
    ctx.save();
    ctx.translate(x + 24, y - 68);
    ctx.rotate(-0.04);
    ctx.font = '700 12px Arial, sans-serif'; ctx.letterSpacing = '2px';
    ctx.fillStyle = 'rgba(247,240,223,.84)'; ctx.fillText('START / FINISH', 0, 0);
    ctx.restore();
  }

  function drawRoadFurniture() {
    const boards = [
      [0.055, 'BREAKWATER GP'], [0.285, 'TIDE TURN'], [0.46, 'THE CUT'], [0.72, 'COASTAL RUN']
    ];
    for (const [progress, label] of boards) {
      const p = window.pointAtDistance(progress * LENGTH, -68);
      const sx = mapX(p.x), sy = mapY(p.y);
    ctx.save(); ctx.translate(sx, sy);
    let boardAngle = p.angle;
    if (Math.cos(boardAngle) < 0) boardAngle += Math.PI;
    ctx.rotate(boardAngle);
      ctx.fillStyle = 'rgba(14,24,27,.35)'; ctx.fillRect(-48, -4, 96, 16);
      ctx.fillStyle = '#293c40'; ctx.fillRect(-48, -10, 96, 16);
      ctx.fillStyle = C.orange; ctx.fillRect(-48, -10, 3, 16);
      ctx.fillStyle = 'rgba(247,240,223,.09)'; ctx.fillRect(-44, -7, 88, 1);
      ctx.fillStyle = C.white; ctx.font = '700 8px Arial, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(label, 0, 1); ctx.restore();
    }
    for (let i = 0; i < 55; i++) {
      const p = window.pointAtDistance((i / 55) * LENGTH, i % 2 ? roadWidth * .82 : -roadWidth * .82);
      const sx = mapX(p.x), sy = mapY(p.y);
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(p.angle);
      ctx.fillStyle = 'rgba(16,25,27,.36)'; ctx.fillRect(-8, 2, 16, 7);
      ctx.fillStyle = i % 4 === 0 ? '#d96d4d' : '#ddd0ac'; ctx.fillRect(-8, -4, 15, 5);
      ctx.fillStyle = 'rgba(255,243,218,.45)'; ctx.fillRect(-6, -3, 5, 1);
      ctx.restore();
    }
    drawGrandstand(1115, 642, -0.12, 1.12);
    drawGrandstand(550, 347, -0.18, .88);
    drawGrandstand(1450, 270, .36, .7);
    drawTireWall(1308, 326, 0.18);
    drawPitBuildings(640, 805);
    drawGantry(356, 740);
    drawFlag(1105, 346, '#e77a58');
    drawFlag(1490, 652, '#ebc879');
  }

  function drawGrandstand(x, y, angle, scale = 1) {
    const sx = mapX(x), sy = mapY(y);
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(angle); ctx.scale(scale, scale);
    ctx.fillStyle = 'rgba(20,31,35,.32)'; ctx.fillRect(-66, -14, 132, 35);
    ctx.fillStyle = '#293b3d'; ctx.fillRect(-63, -18, 126, 29);
    ctx.fillStyle = '#8f785b'; ctx.fillRect(-63, -20, 126, 5);
    ctx.fillStyle = '#bb9670'; ctx.fillRect(-61, -15, 122, 2);
    for (let i = 0; i < 38; i++) {
      const x = -56 + (i % 19) * 6;
      const row = Math.floor(i / 19);
      ctx.fillStyle = [C.coral, C.yellow, C.mint, C.white, '#c5a6d0', '#80bad0'][i % 6];
      ctx.beginPath(); ctx.arc(x, -8 + row * 9 + ((i * 7) % 3), 1.8, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = '#34474a'; ctx.fillRect(-67, -22, 134, 4);
    ctx.fillStyle = 'rgba(243,224,192,.52)'; ctx.fillRect(-64, 12, 3, 15); ctx.fillRect(61, 12, 3, 15);
    ctx.strokeStyle = 'rgba(243,224,192,.56)'; ctx.lineWidth = 1.5; ctx.strokeRect(-63, -18, 126, 29);
    ctx.restore();
  }

  function drawTireWall(x, y, angle) {
    ctx.save(); ctx.translate(mapX(x), mapY(y)); ctx.rotate(angle);
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = 'rgba(12,20,22,.35)'; ctx.beginPath(); ctx.ellipse(-27 + i * 9, 3, 7, 5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = i % 2 ? '#303638' : '#252c30';
      ctx.beginPath(); ctx.arc(-27 + i * 9, 0, 6, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(240,226,195,.28)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,.38)'; ctx.beginPath(); ctx.arc(-27 + i * 9, 0, 2.1, 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }

  function drawPitBuildings(x, y) {
    const sx = mapX(x), sy = mapY(y);
    ctx.save(); ctx.translate(sx, sy);
    ctx.fillStyle = 'rgba(14,25,26,.26)'; ctx.fillRect(-116, 18, 238, 14);
    ctx.fillStyle = '#b4936e'; ctx.fillRect(-112, -18, 224, 34);
    ctx.fillStyle = '#ded0ae'; ctx.fillRect(-106, -25, 212, 13);
    ctx.fillStyle = '#415353'; ctx.fillRect(-99, -12, 198, 28);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i === 3 ? '#df7755' : '#d3c39e'; ctx.fillRect(-91 + i * 24, -7, 19, 19);
      ctx.fillStyle = 'rgba(23,43,47,.75)'; ctx.fillRect(-88 + i * 24, -3, 13, 9);
      ctx.fillStyle = 'rgba(250,222,171,.55)'; ctx.fillRect(-86 + i * 24, -1, 7, 2);
    }
    ctx.fillStyle = '#344448'; ctx.fillRect(-111, 11, 222, 5);
    ctx.fillStyle = '#e2c38b'; ctx.font = '700 8px Arial, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('BREAKWATER   /   TEAM PITS', 0, 28);
    ctx.restore();
  }

  function drawGantry(x, y) {
    const p = worldAt(window.nearestTrack(x, y).distance);
    const sx = mapX(p.x), sy = mapY(p.y);
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(p.angle);
    ctx.fillStyle = 'rgba(15,24,26,.35)'; ctx.fillRect(-4, -84, 8, 168);
    ctx.fillStyle = '#263a3d'; ctx.fillRect(-7, -83, 14, 166);
    ctx.fillStyle = '#e1d4b4'; ctx.fillRect(-7, -82, 3, 164);
    ctx.fillStyle = '#263a3d'; ctx.fillRect(-16, -52, 32, 104);
    ctx.fillStyle = C.orange; ctx.fillRect(-16, -52, 32, 5);
    ctx.fillStyle = 'rgba(248,240,218,.88)'; ctx.font = '700 7px Arial, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('TIDELINE', 0, -31); ctx.fillText('GP', 0, -20);
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i < 2 ? '#ed7155' : '#ffd27a';
      ctx.beginPath(); ctx.arc(-9 + i * 4.5, 17, 1.4, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = '#c7b58e'; ctx.fillRect(-19, -86, 38, 5);
    ctx.restore();
  }

  function drawFlag(x, y, color) {
    const sx = mapX(x), sy = mapY(y);
    ctx.save(); ctx.translate(sx, sy);
    ctx.fillStyle = 'rgba(14,22,24,.28)'; ctx.beginPath(); ctx.ellipse(3, 6, 10, 4, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#d5c9a8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 5); ctx.lineTo(0, -27); ctx.stroke();
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(1, -26); ctx.lineTo(17, -21); ctx.lineTo(1, -15); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,243,218,.48)'; ctx.beginPath(); ctx.moveTo(2, -25); ctx.lineTo(11, -22); ctx.lineTo(2, -20); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawCar(car, options = {}) {
    const sx = mapX(car.x), sy = mapY(car.y);
    const color = car.color || C.teal;
    const isPlayer = !!options.player;
    ctx.save(); ctx.translate(sx, sy);
    if (car.speed > 220) {
      const streak = clamp((car.speed - 220) / 155, 0, 1);
      ctx.save(); ctx.rotate(car.angle);
      ctx.strokeStyle = `rgba(246,230,195,${.08 + streak * .13})`; ctx.lineWidth = 1.4;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.moveTo(-25 - i * 5, -6 + i * 6); ctx.lineTo(-42 - i * 9, -7 + i * 7); ctx.stroke();
      }
      ctx.restore();
    }
    if (car.drift > 0.3 && isPlayer) {
      ctx.save(); ctx.rotate(car.angle);
      ctx.fillStyle = `rgba(238,230,207,${.16 + car.drift * .17})`;
      ctx.beginPath(); ctx.ellipse(-26, 0, 22 + car.drift * 11, 8, car.angle + .3, 0, TAU); ctx.fill();
      ctx.fillStyle = `rgba(240,235,219,${.11 + car.drift * .13})`;
      ctx.beginPath(); ctx.ellipse(-33, -13, 11 + car.drift * 9, 5, car.angle + .2, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-36, 13, 12 + car.drift * 10, 5, car.angle - .3, 0, TAU); ctx.fill();
      ctx.restore();
    }
    ctx.rotate(car.angle);
    ctx.scale(1.17, 1.17);
    ctx.fillStyle = 'rgba(8,15,20,.43)'; ctx.beginPath(); ctx.ellipse(3, 5, 30, 18, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#11191c';
    ctx.fillRect(-14, -17, 12, 5); ctx.fillRect(8, -17, 12, 5);
    ctx.fillRect(-14, 12, 12, 5); ctx.fillRect(8, 12, 12, 5);
    ctx.fillStyle = 'rgba(208,201,180,.28)';
    ctx.fillRect(-11, -16, 7, 1); ctx.fillRect(11, -16, 7, 1);
    ctx.fillRect(-11, 14, 7, 1); ctx.fillRect(11, 14, 7, 1);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-24, -11); ctx.quadraticCurveTo(-16, -16, -5, -15);
    ctx.lineTo(15, -12); ctx.quadraticCurveTo(25, -9, 27, 0);
    ctx.quadraticCurveTo(25, 9, 15, 12); ctx.lineTo(-6, 15);
    ctx.quadraticCurveTo(-19, 15, -24, 9); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(245,238,217,.46)'; ctx.fillRect(-13, -12, 21, 2);
    ctx.fillStyle = 'rgba(13,31,39,.91)';
    ctx.beginPath(); ctx.moveTo(-8, -10); ctx.lineTo(10, -9); ctx.lineTo(17, -4); ctx.lineTo(17, 4);
    ctx.lineTo(10, 9); ctx.lineTo(-8, 10); ctx.lineTo(-14, 5); ctx.lineTo(-14, -5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(210,228,220,.54)'; ctx.fillRect(-8, -8, 15, 2);
    ctx.fillStyle = 'rgba(233,242,228,.17)'; ctx.fillRect(-10, 5, 22, 2);
    ctx.fillStyle = isPlayer ? C.orange : 'rgba(255,255,255,.91)';
    ctx.fillRect(0, -12, 4, 24);
    ctx.fillStyle = isPlayer ? '#f1d89d' : color; ctx.fillRect(19, -10, 4, 20);
    ctx.fillStyle = '#fff2ce'; ctx.fillRect(22, -6, 3, 4); ctx.fillRect(22, 3, 3, 4);
    ctx.fillStyle = car.braking ? '#ff6b56' : '#c34f48';
    ctx.fillRect(-23, -8, 3, 5); ctx.fillRect(-23, 4, 3, 5);
    ctx.fillStyle = 'rgba(255,107,86,.34)';
    if (car.braking) { ctx.beginPath(); ctx.ellipse(-27, 0, 8, 9, 0, 0, TAU); ctx.fill(); }
    if (options.number) {
      ctx.fillStyle = 'rgba(248,238,205,.90)'; ctx.fillRect(-6, -6, 16, 12);
      if (options.number === '31') {
        ctx.fillStyle = '#283438'; ctx.fillRect(17, -10, 4, 20);
      } else if (options.number === '16') {
        ctx.fillStyle = '#356657'; ctx.fillRect(-20, -8, 7, 16);
      }
      ctx.fillStyle = '#15242a'; ctx.font = '800 10px Arial'; ctx.textAlign = 'center';
      ctx.fillText(options.number, 2, 3);
    }
    if (isPlayer) {
      ctx.strokeStyle = 'rgba(237,120,75,.92)'; ctx.lineWidth = 5;
      roundRect(ctx, -27, -16, 55, 32, 11); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,243,215,.98)'; ctx.lineWidth = 1.8;
      roundRect(ctx, -25, -14, 51, 28, 10); ctx.stroke();
    }
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      const alpha = clamp(p.life / (p.total || .35), 0, 1);
      ctx.fillStyle = p.dust ? `rgba(203,171,121,${alpha * .42})` : `rgba(232,226,210,${alpha * .5})`;
      ctx.beginPath(); ctx.arc(mapX(p.x), mapY(p.y), p.size * (1.3 - alpha * .4), 0, TAU); ctx.fill();
    }
  }

  function drawDynamicSkids() {
    ctx.save();
    ctx.lineCap = 'round';
    for (const mark of skidMarks) {
      ctx.strokeStyle = `rgba(12,17,19,${0.5 * clamp(mark.life / 3.2, 0, 1)})`;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(mapX(mark.x1), mapY(mark.y1));
      ctx.lineTo(mapX(mark.x2), mapY(mark.y2));
      ctx.stroke();
    }
    ctx.restore();
  }

  function makeFinishConfetti(x, y, count = 48) {
    const rng = seeded(9017 + Math.floor(x * 7 + y * 13));
    const colors = [C.orange, C.yellow, C.teal, C.white, C.coral, '#d9bd8f'];
    return Array.from({ length: count }, () => {
      const angle = rng() * TAU, radius = 22 + rng() * 152;
      return {
        x: x + Math.cos(angle) * radius,
        y: y + Math.sin(angle) * radius * .62 - 26,
        size: 3 + rng() * 5,
        rotation: rng() * TAU,
        stretch: .5 + rng() * 1.25,
        color: colors[Math.floor(rng() * colors.length)],
        alpha: .52 + rng() * .43
      };
    });
  }

  function drawFinishConfetti() {
    if (stage !== 'finished' || !finishConfetti.length) return;
    for (const flake of finishConfetti) {
      ctx.save(); ctx.translate(mapX(flake.x), mapY(flake.y)); ctx.rotate(flake.rotation);
      ctx.globalAlpha = flake.alpha; ctx.fillStyle = flake.color;
      ctx.fillRect(-flake.size * .5, -flake.size * flake.stretch * .5, flake.size, flake.size * flake.stretch);
      ctx.restore();
    }
  }

  function panel(x, y, w, h, fill = 'rgba(19, 31, 38, .94)', stroke = 'rgba(235, 223, 197, .18)') {
    roundRect(ctx, x, y, w, h, 14); ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke();
  }

  function text(str, x, y, size, color = C.text, weight = 600, align = 'left', family = 'Arial, sans-serif') {
    ctx.font = `${weight} ${size}px ${family}`; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color; ctx.fillText(str, x, y);
  }

  function drawHeader() {
    ctx.fillStyle = 'rgba(12, 25, 32, .96)'; ctx.fillRect(0, 0, W, 158);
    ctx.fillStyle = C.orange; ctx.fillRect(0, 0, W, 5);
    ctx.fillStyle = 'rgba(242,234,215,.10)'; ctx.fillRect(0, 156, W, 2);
    ctx.save();
    ctx.translate(52, 45);
    ctx.strokeStyle = C.teal; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 13); ctx.quadraticCurveTo(14, -7, 30, 13); ctx.quadraticCurveTo(44, 32, 58, 10); ctx.stroke();
    ctx.strokeStyle = C.orange; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(7, 28); ctx.quadraticCurveTo(21, 12, 34, 29); ctx.quadraticCurveTo(47, 43, 61, 25); ctx.stroke();
    ctx.restore();
    text('TIDELINE', 130, 55, 33, C.text, 800);
    text('GRAND PRIX', 132, 81, 14, C.teal, 700);
    text('BREAKWATER CIRCUIT', 54, 125, 14, C.muted, 600);
    ctx.fillStyle = 'rgba(246,240,227,.2)'; ctx.fillRect(354, 28, 1, 102);
    text('COASTAL', 389, 54, 19, C.text, 700);
    text('SPRINT', 389, 80, 19, C.text, 700);
    text('3 LAPS · 4 DRIVERS', 389, 118, 12, C.gold, 700);

    const lap = Math.min(window.TOTAL_LAPS, player.completed + 1);
    text('LAP', 573, 49, 15, C.muted, 700);
    text(`${String(lap).padStart(2, '0')}`, 570, 111, 53, C.text, 800);
    text('/ 03', 639, 109, 22, C.muted, 600);
    ctx.fillStyle = 'rgba(246,240,227,.15)'; ctx.fillRect(710, 32, 1, 94);
    text('POSITION', 743, 49, 15, C.muted, 700);
    const place = getPosition();
    text(`P${place}`, 740, 112, 53, place === 1 ? C.teal : C.text, 800);
    text('/ 4', 814, 110, 22, C.muted, 600);

    panel(899, 16, 300, 124, 'rgba(20,42,47,.96)', 'rgba(117,224,201,.28)');
    text('SPEED', 923, 44, 14, C.muted, 700);
    const kmh = Math.round(player.speed * 1.06);
    text(String(kmh).padStart(3, '0'), 919, 111, 67, C.text, 800);
    text('km/h', 1071, 108, 20, C.teal, 700);
    ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(924, 123, 240, 4);
    ctx.fillStyle = C.teal; ctx.fillRect(924, 123, 240 * clamp(kmh / 355, 0, 1), 4);

    text('RACE TIME', 1232, 49, 15, C.muted, 700);
    text(formatTime(raceTime), 1230, 107, 28, C.text, 700, 'left', 'monospace');
    text('BEST LAP', 1232, 132, 11, C.muted, 700);
    text(player.bestLapTime === null ? '--:--.--' : formatTime(player.bestLapTime), 1400, 132, 11, C.teal, 700, 'right', 'monospace');
    const order = standings();
    ctx.fillStyle = 'rgba(246,240,227,.2)'; ctx.fillRect(1415, 27, 1, 102);
    text('RUNNING ORDER', 1440, 36, 12, C.muted, 700);
    text('EST. GAP', 1808, 36, 10, C.muted, 700, 'right');
    order.forEach((r, i) => {
      const y = 58 + i * 22;
      ctx.fillStyle = r.player ? C.teal : r.color;
      ctx.fillRect(1440, y - 11, 4, 14);
      text(`${i + 1}  ${r.name}`, 1455, y, 14, r.player ? C.teal : C.text, r.player ? 700 : 500);
      const ahead = order[i - 1];
      let gapLabel = 'LEAD';
      if (ahead) {
        const distanceGap = Math.max(0, ahead.distance - r.distance);
        const timedGap = r.finishedAt !== null && ahead.finishedAt !== null
          ? Math.max(0, r.finishedAt - ahead.finishedAt)
          : distanceGap / Math.max(r.speed || r.pace || 250, 55);
        gapLabel = Number.isFinite(timedGap) ? `+${timedGap.toFixed(1)}s` : '\u2014';
      }
      text(gapLabel, 1808, y, 12, i === 0 ? C.teal : C.text, 600, 'right', 'monospace');
    });

    if (stage === 'race' || stage === 'paused') {
      buttons.racePause = { x: 1835, y: 42, w: 46, h: 72 };
      panel(1835, 42, 46, 72, 'rgba(39, 54, 59, .86)');
      text(stage === 'paused' ? '▶' : 'Ⅱ', 1858, 76, 20, C.white, 700, 'center');
      text('PAUSE', 1858, 99, 8, C.muted, 700, 'center');
    }
  }

  function getPosition() {
    const rows = standings();
    return Math.max(1, rows.findIndex((r) => r.player) + 1);
  }

  function standings() {
    const rows = [{ name: 'TIDELINE', player: true, distance: player.distance, speed: player.speed, color: C.teal, number: '27', finishedAt: player.finishedAt }];
    for (const r of rivals) rows.push({ ...r, player: false, name: r.name });
    const finishDistance = LENGTH * window.TOTAL_LAPS;
    rows.sort((a, b) => {
      const gap = Math.min(b.distance, finishDistance) - Math.min(a.distance, finishDistance);
      return Math.abs(gap) > .05 ? gap : (a.finishedAt ?? Infinity) - (b.finishedAt ?? Infinity);
    });
    return rows;
  }

  function drawBottomRail() {
    panel(50, 962, 1820, 78, 'rgba(12, 25, 32, .94)', 'rgba(235,223,197,.16)');
    ctx.fillStyle = C.orange; ctx.fillRect(50, 962, 5, 78);
    text('BREAKWATER CIRCUIT', 76, 993, 15, C.text, 700);
    text('3 LAPS  /  CLOCKWISE', 76, 1018, 12, C.muted, 600);
    ctx.fillStyle = 'rgba(246,240,227,.15)'; ctx.fillRect(315, 978, 1, 46);
    drawProgressTrack();
    ctx.fillStyle = 'rgba(246,240,227,.15)'; ctx.fillRect(662, 978, 1, 46);
    controlKey(695, 987, 'W / ↑', 'THROTTLE');
    controlKey(875, 987, 'S / ↓', 'BRAKE');
    controlKey(1031, 987, 'A D / ← →', 'STEER');
    controlKey(1247, 987, 'SPACE', 'DRIFT');
    controlKey(1408, 987, 'P / ESC', 'PAUSE');
    controlKey(1530, 987, 'C', 'CAMERA');
    text('MOUSE · AIM + HOLD', 1835, 996, 13, C.teal, 700, 'right');
    text('LEFT THROTTLE / RIGHT BRAKE', 1835, 1019, 11, C.muted, 600, 'right');
  }

  function drawProgressTrack() {
    ctx.save(); ctx.translate(332, 971); ctx.scale(0.071, 0.071);
    ctx.beginPath();
    ROAD.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath(); ctx.strokeStyle = 'rgba(233,222,194,.35)'; ctx.lineWidth = 16; ctx.stroke();
    ctx.strokeStyle = 'rgba(237,120,75,.65)'; ctx.lineWidth = 4; ctx.setLineDash([22, 14]); ctx.stroke(); ctx.setLineDash([]);
    for (const rival of rivals) {
      const p = worldAt(rival.distance);
      ctx.fillStyle = rival.color; ctx.beginPath(); ctx.arc(p.x, p.y, 23, 0, TAU); ctx.fill();
    }
    const p = worldAt(player.distance);
    ctx.strokeStyle = '#13232a'; ctx.lineWidth = 12;
    ctx.fillStyle = C.teal; ctx.beginPath(); ctx.arc(p.x, p.y, 31, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = C.white; ctx.fillRect(158, 690, 34, 86);
    ctx.restore();
    const progress = clamp(mod(player.distance, LENGTH) / LENGTH, 0, 1);
    text(stage === 'finished' ? 'RACE COMPLETE' : 'LAP PROGRESS', 490, 989, 11, C.muted, 700);
    ctx.fillStyle = 'rgba(255,255,255,.13)'; ctx.fillRect(490, 1004, 143, 5);
    ctx.fillStyle = C.orange; ctx.fillRect(490, 1004, 143 * (stage === 'finished' ? 1 : progress), 5);
    text(`${Math.round((stage === 'finished' ? 1 : progress) * 100)}%`, 633, 1029, 11, C.teal, 700, 'right');
  }

  function controlKey(x, y, key, label) {
    ctx.font = '700 13px Arial, sans-serif';
    const w = Math.max(48, ctx.measureText(key).width + 18);
    panel(x, y, w, 22, 'rgba(246,240,227,.07)', 'rgba(246,240,227,.13)');
    text(key, x + w / 2, y + 16, 12, C.white, 700, 'center');
    text(label, x, y + 41, 11, C.muted, 700);
  }

  function drawTitle() {
    panel(408, 507, 585, 287, 'rgba(15,29,34,.93)', 'rgba(242,234,215,.28)');
    ctx.fillStyle = C.orange; ctx.fillRect(408, 507, 5, 287);
    text('SALT AIR. LATE LIGHT.', 443, 544, 14, C.gold, 700);
    text('TIDELINE GP', 438, 612, 64, C.text, 800);
    text('BREAKWATER CIRCUIT', 443, 648, 20, C.teal, 700);
    text('Three laps to the line. Make them count.', 443, 682, 16, C.muted, 500);
    drawButton(layout.start, 'start', 'TAKE THE GRID', C.orange);
    text('OR PRESS ENTER', 759, 746, 13, C.muted, 700);
  }

  function drawButton(b, name, label, fill) {
    buttons[name] = b;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.3)'; roundRect(ctx, b.x, b.y + 4, b.w, b.h, 9); ctx.fill();
    ctx.fillStyle = fill; roundRect(ctx, b.x, b.y, b.w, b.h, 9); ctx.fill();
    if (pointer.x >= b.x && pointer.x <= b.x + b.w && pointer.y >= b.y && pointer.y <= b.y + b.h) {
      ctx.fillStyle = 'rgba(255,255,255,.10)'; roundRect(ctx, b.x, b.y, b.w, b.h, 9); ctx.fill();
    }
    text(label, b.x + b.w / 2, b.y + b.h / 2 + 6, 14, '#17232a', 800, 'center');
    ctx.restore();
  }

  function drawCountdown() {
    const digit = String(Math.max(1, Math.ceil(countdown)));
    panel(470, 520, 460, 243, 'rgba(13,25,31,.94)', 'rgba(255,210,122,.42)');
    text('LIGHTS OUT IN', 700, 560, 16, C.muted, 700, 'center');
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < Math.ceil(countdown) ? C.coral : '#35494b';
      ctx.beginPath(); ctx.arc(654 + i * 46, 590, 9, 0, TAU); ctx.fill();
    }
    text(digit, 700, 693, 100, C.yellow, 800, 'center');
    text('HOLD THROTTLE · W / ↑', 700, 732, 15, C.white, 700, 'center');
  }

  function drawPause() {
    ctx.fillStyle = 'rgba(8,17,23,.54)'; ctx.fillRect(0, 158, W, 804);
    panel(690, 315, 540, 446, 'rgba(15,29,36,.97)', 'rgba(242,234,215,.24)');
    text('RACE PAUSED', 960, 405, 32, C.text, 800, 'center');
    text(`LAP ${Math.min(3, player.completed + 1)} / 03     ${formatTime(raceTime)}`, 960, 444, 14, C.muted, 700, 'center');
    drawButton(layout.resume, 'resume', 'RESUME RACE', C.teal);
    drawButton(layout.restart, 'restart', 'RESTART FROM GRID', '#d6c7a4');
    text('ESC OR P TO RETURN', 960, 736, 10, C.muted, 600, 'center');
  }

  function drawFinished() {
    panel(417, 479, 600, 310, 'rgba(15,29,36,.96)', 'rgba(117,224,201,.40)');
    ctx.fillStyle = C.teal; ctx.fillRect(417, 479, 5, 310);
    text('CHEQUERED FLAG', 458, 518, 15, C.teal, 700);
    text('FINISHED', 453, 588, 64, C.text, 800);
    text(`P${getPosition()}`, 962, 587, 58, C.gold, 800, 'right');
    text('TOTAL TIME', 458, 635, 13, C.muted, 700);
    text(formatTime(raceTime), 457, 677, 34, C.text, 700, 'left', 'monospace');
    text('BEST LAP', 756, 635, 13, C.muted, 700);
    text(formatTime(player.bestLapTime || player.lastLapTime), 754, 677, 29, C.text, 700, 'left', 'monospace');
    drawButton(layout.titleRestart, 'restart', 'RACE AGAIN', C.orange);
    text('R TO RESET', 771, 745, 13, C.muted, 700);
    drawCheckeredFlag(936, 518);
  }

  function drawCheckeredFlag(x, y) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(-.16);
    ctx.strokeStyle = '#d7c6a2'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-26, 22); ctx.lineTo(-26, -20); ctx.stroke();
    for (let row = 0; row < 3; row++) for (let col = 0; col < 6; col++) {
      ctx.fillStyle = (row + col) % 2 ? '#f2ead7' : '#35474c';
      ctx.fillRect(-24 + col * 8, -20 + row * 8, 8, 8);
    }
    ctx.restore();
  }

  function drawToast() {
    if (toastTimer <= 0 || !toastText) return;
    const alpha = Math.min(1, toastTimer * 2.2);
    ctx.save(); ctx.globalAlpha = alpha;
    panel(824, 177, 272, 46, 'rgba(20, 39, 45, .93)', 'rgba(237,120,75,.43)');
    ctx.fillStyle = C.orange; ctx.fillRect(824, 177, 4, 46);
    text(toastText, 960, 206, 12, C.white, 700, 'center');
    ctx.restore();
  }

  function drawScene() {
    if (stage === 'finished' && finishCameraTransition === null) {
      finishCameraTransition = { from: { ...camera }, startedAt: lastTime };
      cameraMode = 0;
    }
    if (cameraMode === 1) {
      const lookAhead = 70;
      camera = {
        zoom: 1.64,
        x: clamp(mapX(player.x + Math.cos(player.angle) * lookAhead), 350, 2850),
        y: clamp(mapY(player.y + Math.sin(player.angle) * lookAhead), 230, 1270)
      };
    } else if (cameraMode === 2) {
      camera = { zoom: 1.30, x: 1470, y: 505 };
    } else {
      camera = { zoom: 1, x: W / 2, y: H / 2 };
    }
    if (stage === 'finished' && cameraMode === 0 && finishCameraTransition) {
      const t = clamp((lastTime - finishCameraTransition.startedAt) / 650, 0, 1);
      if (t < 1) {
        const eased = t * t * (3 - 2 * t);
        const from = finishCameraTransition.from;
        camera = { zoom: mix(from.zoom, 1, eased), x: mix(from.x, W / 2, eased), y: mix(from.y, H / 2, eased) };
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#172a36'; ctx.fillRect(0, 0, cssWidth, cssHeight);
    ctx.translate(ox, oy); ctx.scale(scale, scale);
    buttons = {};
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 158, W, 804); ctx.clip();
    ctx.translate(W / 2, H / 2); ctx.scale(camera.zoom, camera.zoom); ctx.translate(-camera.x, -camera.y);
    if (cameraShake > 0) ctx.translate((Math.random() - 0.5) * cameraShake, (Math.random() - 0.5) * cameraShake);
    if (staticScene) ctx.drawImage(staticScene, 0, 0);
    drawDynamicSkids();
    drawParticles();
    for (const rival of rivals) drawCar(rival, { number: rival.number });
    drawCar(player, { player: true, number: '27' });
    drawFinishConfetti();
    ctx.restore();
    const vignette = ctx.createRadialGradient(W * .52, H * .48, 440, W * .52, H * .48, 1100);
    vignette.addColorStop(0, 'rgba(8,19,24,0)'); vignette.addColorStop(1, 'rgba(8,19,24,.23)');
    ctx.fillStyle = vignette; ctx.fillRect(0, 158, W, 804);
    drawHeader();
    drawBottomRail();
    drawToast();
    if (stage === 'title') drawTitle();
    if (stage === 'countdown') drawCountdown();
    if (stage === 'paused') drawPause();
    if (stage === 'finished') drawFinished();
    if (pointer.inside && stage === 'race') canvas.style.cursor = activeButton(pointer.x, pointer.y) ? 'pointer' : 'crosshair';
  }

  function cacheStaticScene() {
    const surface = document.createElement('canvas');
    surface.width = 3200; surface.height = 1500;
    const screenContext = ctx;
    ctx = surface.getContext('2d', { alpha: false });
    drawCoast();
    drawRoad();
    staticScene = surface;
    ctx = screenContext;
  }

  function frame(now) {
    if (!lastTime) lastTime = now;
    const elapsed = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    accumulator += elapsed;
    const step = 1 / 60;
    let steps = 0;
    while (accumulator >= step && steps < 6) {
      update(step);
      accumulator -= step;
      steps++;
    }
    drawScene();
    requestAnimationFrame(frame);
  }

  function inspect() {
    return {
      stage, countdown: Number(countdown.toFixed(2)), raceTime: Number(raceTime.toFixed(2)),
      lap: Math.min(3, player.completed + 1), completedLaps: player.completed,
      position: getPosition(), speed: Number((player.speed * 1.06).toFixed(1)),
      checkpoint: player.nextCheckpoint, offroad: player.offroad,
      camera: { zoom: camera.zoom, x: camera.x, y: camera.y },
      bestLapTime: player.bestLapTime === null ? null : Number(player.bestLapTime.toFixed(2)),
      lapSplits: lapSplits.map((split) => Number(split.toFixed(2))),
      player: { x: Number(player.x.toFixed(1)), y: Number(player.y.toFixed(1)), angle: Number(player.angle.toFixed(3)), distance: Number(player.distance.toFixed(1)), drift: Number(player.drift.toFixed(2)), vx: player.vx, vy: player.vy, braking: player.braking, steer: player.lastSteer, finishedAt: player.finishedAt },
      rivals: rivals.map((r) => ({ name: r.name, pace: r.pace, distance: Number(r.distance.toFixed(1)), speed: Number(r.speed.toFixed(1)), lane: r.lane, finishedAt: r.finishedAt, x: Number(r.x.toFixed(1)), y: Number(r.y.toFixed(1)) }))
    };
  }
  window.__tideline = { inspect };

  cacheStaticScene();
  resetGame(true);
  requestAnimationFrame(frame);
})();
