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
  const fromMap = (x, y) => ({ x: (x - 110) / 1.03, y: y - 126 });
  const worldAt = (distance, lane = 0) => window.pointAtDistance(distance, lane);
  const seeded = (seed) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const terrainMarks = [];
  {
    const rng = seeded(72);
    for (let i = 0; i < 210; i++) {
      const x = 55 + rng() * 1580;
      const y = 105 + rng() * 735;
      const near = window.nearestTrack(x, y);
      if (Math.abs(near.offset) < 102) continue;
      terrainMarks.push({ x, y, size: 2 + rng() * 6, pebble: i % 4 === 0, angle: rng() * 1.5 });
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
  let scriptedShot = false;
  let staticScene = null;
  let statusText = '';
  let toastTimer = 0;
  let toastText = '';
  let buttons = {};
  let pointer = { x: 0, y: 0, left: false, right: false, inside: false };
  let keys = new Set();
  let particles = [];
  let lapSplits = [];
  let player;
  let rivals;

  const layout = {
    start: { x: 816, y: 602, w: 288, h: 68 },
    resume: { x: 816, y: 570, w: 288, h: 64 },
    restart: { x: 816, y: 650, w: 288, h: 56 },
    titleRestart: { x: 816, y: 650, w: 288, h: 56 }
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
      drift: 0, offroad: false, collisionFlash: 0, lap: 1, lastLapTime: 0,
      bestLapTime: null, previousLapStart: 0, lastSteer: 0
    };
  }

  function cleanRivals() {
    return [
      { name: 'M. SATO', number: '08', pace: 252, distance: -210, color: C.coral, phase: 0.2 },
      { name: 'L. MORENO', number: '31', pace: 239, distance: -360, color: C.yellow, phase: 1.4 },
      { name: 'A. KIM', number: '16', pace: 226, distance: -510, color: C.mint, phase: 2.8 }
    ].map((r) => {
      const p = worldAt(r.distance, 0);
      return { ...r, x: p.x, y: p.y, angle: p.angle, speed: r.pace, lane: 0 };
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
    lapSplits = [];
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
    else if (hit === 'restart') resetGame(true);
    else if (hit === 'racePause') togglePause();
    else if (stage === 'title') startRace();
    else if (stage === 'finished') resetGame(true);
    else if (e.button === 0) pointer.left = true;
    else if (e.button === 2) pointer.right = true;
    if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
  });
  const releasePointer = (e) => {
    if (e.button === 0) pointer.left = false;
    if (e.button === 2) pointer.right = false;
  };
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);

  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
    keys.add(key);
    if ((key === 'p' || key === 'escape') && !e.repeat) togglePause();
    if (key === 'r' && !e.repeat) resetGame(true);
    if ((key === 'enter' || key === ' ') && stage === 'title' && !e.repeat) startRace();
    if (key === 'enter' && stage === 'paused' && !e.repeat) togglePause();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => { keys.clear(); pointer.left = false; pointer.right = false; });

  function closestOnTrack(x, y) {
    return window.nearestTrack(x, y);
  }

  function updateRivals(dt) {
    for (const rival of rivals) {
      const wave = Math.sin(raceTime * 0.13 + rival.phase) * 5;
      const target = rival.pace + wave;
      rival.speed = mix(rival.speed, target, 1 - Math.exp(-dt * 1.7));
      rival.distance += rival.speed * dt;
      const p = worldAt(rival.distance, rival.lane);
      rival.x = p.x; rival.y = p.y; rival.angle = p.angle;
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
    const acceleration = forward ? 250 : 0;
    const brake = braking ? 410 : 0;
    let vx = player.vx + forwardX * (acceleration - brake) * dt;
    let vy = player.vy + forwardY * (acceleration - brake) * dt;
    const rawSpeed = Math.hypot(vx, vy);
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
        player.speed *= 0.92;
        player.collisionFlash = 0.7;
        cameraShake = 2.3;
      }
    }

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
    player.completed = Math.max(0, Math.floor(player.distance / LENGTH));
    player.lap = Math.min(window.TOTAL_LAPS, player.completed + 1);

    if (player.drift > 0.28 && Math.abs(steer) > 0.3 && player.speed > 140) {
      if (Math.random() < dt * 20) {
        particles.push({ x: player.x - forwardX * 13, y: player.y - forwardY * 13, life: 0.35, size: 2 + Math.random() * 3 });
      }
    }
  }

  function updateCheckpoints(oldDistance, newDistance) {
    for (;;) {
      const lapBase = Math.floor(oldDistance / LENGTH) * LENGTH;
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
            stage = 'finished';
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
    const water = ctx.createLinearGradient(0, 0, 1850, 1000);
    water.addColorStop(0, '#1c4352'); water.addColorStop(0.54, '#183947'); water.addColorStop(1, '#162f3b');
    ctx.fillStyle = water; ctx.fillRect(0, 0, W, H);
    for (let row = 0; row < 7; row++) {
      ctx.beginPath();
      const y = 44 + row * 31;
      for (let x = 0; x <= W; x += 24) {
        const wy = y + Math.sin(x * 0.007 + row * 0.8) * (4 + row * 0.45);
        if (x === 0) ctx.moveTo(x, wy); else ctx.lineTo(x, wy);
      }
      ctx.strokeStyle = `rgba(137, 191, 185, ${0.09 - row * 0.006})`;
      ctx.lineWidth = 1.2; ctx.stroke();
    }

    ctx.save();
    ctx.beginPath();
    const coast = [
      {x:-150,y:235},{x:30,y:36},{x:220,y:-92},{x:440,y:-128},{x:680,y:-101},{x:900,y:-162},
      {x:1110,y:-112},{x:1290,y:-75},{x:1445,y:7},{x:1555,y:104},{x:1622,y:225},{x:1654,y:395},
      {x:1690,y:520},{x:1650,y:656},{x:1570,y:764},{x:1450,y:842},{x:1280,y:885},{x:1080,y:900},
      {x:820,y:891},{x:580,y:872},{x:360,y:848},{x:170,y:810},{x:-80,y:760}
    ];
    coast.forEach((p, i) => i ? ctx.lineTo(mapX(p.x), mapY(p.y)) : ctx.moveTo(mapX(p.x), mapY(p.y)));
    ctx.closePath();
    const ground = ctx.createLinearGradient(250, 180, 1500, 950);
    ground.addColorStop(0, '#637369'); ground.addColorStop(0.5, '#52655c'); ground.addColorStop(1, '#3e554f');
    ctx.fillStyle = ground; ctx.fill();
    ctx.strokeStyle = 'rgba(239, 204, 154, .62)'; ctx.lineWidth = 10; ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 239, 204, .24)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();

    for (const mark of terrainMarks) {
      const sx = mapX(mark.x), sy = mapY(mark.y);
      if (sx < 90 || sx > 1810 || sy < 150 || sy > 1030) continue;
      const size = mark.size;
      ctx.fillStyle = mark.pebble ? 'rgba(35, 55, 51, .38)' : 'rgba(192, 178, 140, .18)';
      ctx.beginPath(); ctx.ellipse(sx, sy, size * 1.3, size * 0.7, mark.angle, 0, TAU); ctx.fill();
    }

    drawLighthouse(1580, 315);

    ctx.save();
    ctx.font = '700 15px Arial, sans-serif'; ctx.letterSpacing = '3px';
    ctx.fillStyle = 'rgba(246, 240, 227, .52)';
    ctx.fillText('NORTH BREAKWATER', 720, 364);
    ctx.font = '11px Arial, sans-serif'; ctx.letterSpacing = '2px';
    ctx.fillStyle = 'rgba(246, 240, 227, .34)';
    ctx.fillText('OPEN WATER', 1305, 263);
    ctx.fillText('SALT FLATS', 594, 632);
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
    trackPath(); ctx.strokeStyle = C.edge; ctx.lineWidth = 126; ctx.stroke();
    trackPath(); ctx.strokeStyle = C.orange; ctx.lineWidth = 113; ctx.setLineDash([25, 25]); ctx.stroke();
    trackPath(); ctx.strokeStyle = C.white; ctx.lineWidth = 113; ctx.lineDashOffset = 25; ctx.stroke();
    ctx.setLineDash([]); ctx.lineDashOffset = 0;
    trackPath(); ctx.strokeStyle = C.asphalt; ctx.lineWidth = roadWidth; ctx.stroke();
    trackPath(); ctx.strokeStyle = 'rgba(255,255,255,.20)'; ctx.lineWidth = 2; ctx.stroke();
    trackPath(); ctx.strokeStyle = 'rgba(247,240,223,.33)'; ctx.lineWidth = 3; ctx.setLineDash([34, 32]); ctx.stroke();
    ctx.setLineDash([]); ctx.restore();
    drawFinishLine();
    drawRoadFurniture();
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
      ctx.fillStyle = '#21333a'; ctx.fillRect(-48, -8, 96, 16);
      ctx.fillStyle = C.white; ctx.font = '700 8px Arial, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(label, 0, 3); ctx.restore();
    }
    for (let i = 0; i < 29; i++) {
      const p = window.pointAtDistance((i / 29) * LENGTH, roadWidth * 0.84);
      const sx = mapX(p.x), sy = mapY(p.y);
      ctx.fillStyle = 'rgba(17, 28, 33, .5)';
      ctx.beginPath(); ctx.ellipse(sx, sy + 3, 5, 2.4, p.angle, 0, TAU); ctx.fill();
      ctx.fillStyle = i % 3 === 0 ? C.gold : '#d2d5c6';
      ctx.beginPath(); ctx.arc(sx, sy, 2.2, 0, TAU); ctx.fill();
    }
    drawGrandstand(1115, 642, -0.12);
    drawGrandstand(550, 347, -0.18);
    drawTireWall(1308, 326, 0.18);
  }

  function drawGrandstand(x, y, angle) {
    const sx = mapX(x), sy = mapY(y);
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(angle);
    ctx.fillStyle = 'rgba(20, 31, 35, .66)'; ctx.fillRect(-60, -14, 120, 28);
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = [C.coral, C.yellow, C.mint, C.white][i % 4];
      ctx.fillRect(-53 + i * 11, -9 + (i % 2) * 5, 6, 4);
    }
    ctx.strokeStyle = 'rgba(243, 224, 192, .62)'; ctx.lineWidth = 2; ctx.strokeRect(-60, -14, 120, 28);
    ctx.restore();
  }

  function drawTireWall(x, y, angle) {
    ctx.save(); ctx.translate(mapX(x), mapY(y)); ctx.rotate(angle);
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = i % 2 ? '#303638' : '#252c30';
      ctx.beginPath(); ctx.arc(-27 + i * 9, 0, 6, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.restore();
  }

  function drawCar(car, options = {}) {
    const sx = mapX(car.x), sy = mapY(car.y);
    const color = car.color || C.teal;
    const isPlayer = !!options.player;
    ctx.save(); ctx.translate(sx, sy);
    if (car.drift > 0.3 && isPlayer) {
      ctx.fillStyle = `rgba(238, 230, 207, ${0.12 + car.drift * 0.12})`;
      ctx.beginPath(); ctx.ellipse(-17, 8, 19 + car.drift * 9, 6, car.angle + 0.3, 0, TAU); ctx.fill();
      ctx.fillStyle = `rgba(240, 235, 219, ${0.08 + car.drift * 0.09})`;
      ctx.beginPath(); ctx.ellipse(-24, -11, 8 + car.drift * 8, 4, 0.2, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-31, 11, 10 + car.drift * 9, 5, -0.3, 0, TAU); ctx.fill();
    }
    ctx.rotate(car.angle);
    ctx.fillStyle = 'rgba(8, 15, 20, .52)';
    roundRect(ctx, -21, -11, 46, 26, 8); ctx.fill();
    ctx.fillStyle = '#141b1e';
    ctx.fillRect(-12, -14, 10, 4); ctx.fillRect(7, -14, 10, 4);
    ctx.fillRect(-12, 11, 10, 4); ctx.fillRect(7, 11, 10, 4);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-20, -9); ctx.quadraticCurveTo(-14, -13, -5, -12);
    ctx.lineTo(12, -10); ctx.quadraticCurveTo(21, -8, 23, 0);
    ctx.quadraticCurveTo(21, 8, 12, 10); ctx.lineTo(-6, 12);
    ctx.quadraticCurveTo(-17, 12, -20, 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(13, 31, 39, .88)';
    ctx.beginPath(); ctx.moveTo(-7, -8); ctx.lineTo(8, -7); ctx.lineTo(13, -3); ctx.lineTo(13, 3);
    ctx.lineTo(8, 7); ctx.lineTo(-7, 8); ctx.lineTo(-11, 4); ctx.lineTo(-11, -4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(240, 247, 235, .52)'; ctx.fillRect(-7, -6, 12, 2);
    ctx.fillStyle = isPlayer ? C.orange : 'rgba(255,255,255,.88)';
    ctx.fillRect(-1, -9, 3, 18);
    ctx.fillStyle = '#f7f0df'; ctx.fillRect(18, -5, 3, 3); ctx.fillRect(18, 2, 3, 3);
    ctx.fillStyle = '#f25b51'; ctx.fillRect(-19, -7, 3, 4); ctx.fillRect(-19, 3, 3, 4);
    if (options.number) {
      ctx.fillStyle = isPlayer ? '#10252b' : '#15242a'; ctx.font = '700 7px Arial'; ctx.textAlign = 'center';
      ctx.fillText(options.number, 0, 2.5);
    }
    if (isPlayer) {
      ctx.strokeStyle = 'rgba(242,234,215,.9)'; ctx.lineWidth = 1.5;
      roundRect(ctx, -21, -12, 44, 24, 9); ctx.stroke();
    }
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      const alpha = clamp(p.life / 0.35, 0, 1);
      ctx.fillStyle = `rgba(232, 226, 210, ${alpha * 0.5})`;
      ctx.beginPath(); ctx.arc(mapX(p.x), mapY(p.y), p.size * alpha, 0, TAU); ctx.fill();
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
    text('TIDELINE', 130, 52, 28, C.text, 800);
    text('GRAND PRIX', 132, 76, 11, C.teal, 700);
    ctx.fillStyle = 'rgba(246,240,227,.2)'; ctx.fillRect(286, 27, 1, 98);
    text('BREAKWATER', 310, 54, 16, C.text, 700);
    text('CIRCUIT  /  3 LAPS', 310, 77, 11, C.muted, 600);
    text('COASTAL GP', 310, 108, 10, C.gold, 700);

    const lap = Math.min(window.TOTAL_LAPS, player.completed + 1);
    panel(535, 27, 168, 102, 'rgba(31, 48, 55, .82)');
    text('LAP', 559, 55, 11, C.muted, 700);
    text(`${String(lap).padStart(2, '0')}  /  03`, 559, 96, 31, C.text, 700, 'left', 'Arial Narrow, Arial, sans-serif');
    panel(717, 27, 168, 102, 'rgba(31, 48, 55, .82)');
    text('POSITION', 741, 55, 11, C.muted, 700);
    const place = getPosition();
    text(`P${place}`, 741, 100, 40, place === 1 ? C.teal : C.text, 800);
    text('/ 04', 799, 98, 14, C.muted, 600);

    panel(899, 18, 300, 120, 'rgba(20, 42, 47, .96)', 'rgba(117,224,201,.35)');
    text('SPEED', 924, 45, 10, C.muted, 700);
    const kmh = Math.round(player.speed * 1.06);
    text(String(kmh).padStart(3, '0'), 920, 100, 51, C.text, 800, 'left', 'Arial Narrow, Arial, sans-serif');
    text('km/h', 1064, 99, 15, C.teal, 700);
    ctx.fillStyle = 'rgba(255,255,255,.08)'; roundRect(ctx, 924, 112, 240, 5, 3); ctx.fill();
    ctx.fillStyle = C.teal; roundRect(ctx, 924, 112, 240 * clamp(kmh / 355, 0, 1), 5, 3); ctx.fill();

    panel(1211, 27, 188, 102, 'rgba(31, 48, 55, .82)');
    text('RACE TIME', 1235, 55, 11, C.muted, 700);
    text(formatTime(raceTime), 1235, 94, 23, C.text, 700, 'left', 'monospace');
    const order = standings();
    ctx.fillStyle = 'rgba(246,240,227,.2)'; ctx.fillRect(1415, 27, 1, 102);
    text('RUNNING ORDER', 1440, 46, 10, C.muted, 700);
    order.forEach((r, i) => {
      const y = 66 + i * 16;
      ctx.fillStyle = r.player ? C.teal : r.color;
      ctx.fillRect(1440, y - 8, 4, 10);
      text(`${i + 1}. ${r.name}`, 1453, y, 11, r.player ? C.teal : C.text, r.player ? 700 : 500);
      text(r.player ? 'YOU' : r.number, 1815, y, 9, C.muted, 600, 'right');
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
    const rows = [{ name: 'TIDELINE', player: true, distance: player.distance, color: C.teal, number: '27' }];
    for (const r of rivals) rows.push({ ...r, player: false, name: r.name });
    rows.sort((a, b) => b.distance - a.distance);
    return rows;
  }

  function drawBottomRail() {
    panel(50, 962, 1820, 78, 'rgba(12, 25, 32, .94)', 'rgba(235,223,197,.16)');
    ctx.fillStyle = C.orange; ctx.fillRect(50, 962, 5, 78);
    text('BREAKWATER CIRCUIT', 76, 993, 12, C.text, 700);
    text('3.48 KM  /  CLOCKWISE', 76, 1018, 9, C.muted, 600);
    ctx.fillStyle = 'rgba(246,240,227,.15)'; ctx.fillRect(315, 978, 1, 46);
    drawProgressTrack();
    ctx.fillStyle = 'rgba(246,240,227,.15)'; ctx.fillRect(662, 978, 1, 46);
    controlKey(695, 987, 'W / ↑', 'THROTTLE');
    controlKey(875, 987, 'S / ↓', 'BRAKE');
    controlKey(1031, 987, 'A D / ← →', 'STEER');
    controlKey(1247, 987, 'SPACE', 'DRIFT');
    controlKey(1408, 987, 'P / ESC', 'PAUSE');
    text('MOUSE  ·  AIM + HOLD', 1814, 1008, 10, C.teal, 700, 'right');
    text('LEFT ACCELERATE   /   RIGHT BRAKE', 1814, 1023, 8, C.muted, 600, 'right');
  }

  function drawProgressTrack() {
    ctx.save(); ctx.translate(350, 977); ctx.scale(0.085, 0.085);
    ctx.beginPath();
    ROAD.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath(); ctx.strokeStyle = 'rgba(233,222,194,.35)'; ctx.lineWidth = 16; ctx.stroke();
    ctx.strokeStyle = 'rgba(237,120,75,.65)'; ctx.lineWidth = 4; ctx.setLineDash([22, 14]); ctx.stroke(); ctx.setLineDash([]);
    const p = worldAt(player.distance);
    ctx.fillStyle = C.teal; ctx.beginPath(); ctx.arc(p.x, p.y, 24, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function controlKey(x, y, key, label) {
    ctx.font = '700 10px Arial, sans-serif';
    const w = Math.max(48, ctx.measureText(key).width + 18);
    panel(x, y, w, 22, 'rgba(246,240,227,.07)', 'rgba(246,240,227,.13)');
    text(key, x + w / 2, y + 15, 9, C.white, 700, 'center');
    text(label, x, y + 41, 8, C.muted, 700);
  }

  function drawTitle() {
    ctx.fillStyle = 'rgba(8, 17, 23, .52)'; ctx.fillRect(0, 158, W, 804);
    panel(512, 266, 896, 592, 'rgba(15, 29, 36, .96)', 'rgba(242,234,215,.24)');
    ctx.fillStyle = C.orange; ctx.fillRect(512, 266, 9, 592);
    text('TIDELINE', 600, 373, 22, C.teal, 700);
    text('GRAND PRIX', 600, 416, 12, C.muted, 700);
    text('BREAKWATER', 592, 510, 64, C.text, 800, 'left', 'Arial Narrow, Arial, sans-serif');
    text('CIRCUIT', 598, 571, 51, C.text, 800, 'left', 'Arial Narrow, Arial, sans-serif');
    ctx.fillStyle = C.orange; ctx.fillRect(600, 604, 90, 4);
    text('Salt air. Late light. Three laps to the line.', 600, 648, 18, C.muted, 500);
    text('3 LAPS', 600, 701, 12, C.white, 700);
    text('4 DRIVERS', 732, 701, 12, C.white, 700);
    text('ONE COASTLINE', 889, 701, 12, C.white, 700);
    drawButton(layout.start, 'start', 'TAKE THE GRID', C.orange);
    text('WASD / ARROWS TO DRIVE', 960, 762, 10, C.muted, 700, 'center');
    text('P / ESC PAUSE     R RESTART     SPACE DRIFT', 960, 787, 10, C.muted, 600, 'center');
    drawCourseStamp(1190, 436);
  }

  function drawCourseStamp(x, y) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.1);
    ctx.strokeStyle = 'rgba(117,224,201,.43)'; ctx.lineWidth = 2;
    roundRect(ctx, -105, -78, 210, 156, 10); ctx.stroke();
    ctx.fillStyle = 'rgba(117,224,201,.08)'; roundRect(ctx, -105, -78, 210, 156, 10); ctx.fill();
    text('TRACK MAP', 0, -48, 10, C.teal, 700, 'center');
    ctx.save(); ctx.translate(-69, -18); ctx.scale(0.09, 0.09);
    ctx.beginPath(); ROAD.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath(); ctx.strokeStyle = C.white; ctx.lineWidth = 44; ctx.stroke();
    ctx.strokeStyle = C.orange; ctx.lineWidth = 20; ctx.stroke();
    ctx.restore();
    text('3.48 KM', 0, 58, 10, C.white, 700, 'center');
    ctx.restore();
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
    panel(817, 388, 286, 230, 'rgba(13, 25, 31, .92)', 'rgba(255,210,122,.42)');
    text('LIGHTS OUT IN', 960, 433, 13, C.muted, 700, 'center');
    text(digit, 960, 555, 112, C.yellow, 800, 'center', 'Arial Narrow, Arial, sans-serif');
    text('HOLD THROTTLE', 960, 590, 11, C.white, 700, 'center');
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
    ctx.fillStyle = 'rgba(8,17,23,.43)'; ctx.fillRect(0, 158, W, 804);
    panel(635, 303, 650, 476, 'rgba(15,29,36,.97)', 'rgba(117,224,201,.38)');
    ctx.fillStyle = C.teal; ctx.fillRect(635, 303, 8, 476);
    text('CHEQUERED FLAG', 960, 374, 12, C.teal, 700, 'center');
    text('FINISHED', 960, 454, 54, C.text, 800, 'center', 'Arial Narrow, Arial, sans-serif');
    text(`P${getPosition()}  /  04`, 960, 505, 19, C.gold, 700, 'center');
    text('TOTAL TIME', 817, 554, 10, C.muted, 700);
    text(formatTime(raceTime), 817, 591, 28, C.text, 700, 'left', 'monospace');
    text('BEST LAP', 1100, 554, 10, C.muted, 700);
    text(formatTime(player.bestLapTime || player.lastLapTime), 1100, 591, 24, C.text, 700, 'left', 'monospace');
    drawButton(layout.restart, 'restart', 'RACE AGAIN', C.orange);
    text('PRESS R OR CLICK THE CIRCUIT TO RESET', 960, 741, 10, C.muted, 600, 'center');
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
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#172a36'; ctx.fillRect(0, 0, cssWidth, cssHeight);
    ctx.translate(ox, oy); ctx.scale(scale, scale);
    buttons = {};
    if (staticScene) ctx.drawImage(staticScene, 0, 0);
    ctx.save();
    if (cameraShake > 0) ctx.translate((Math.random() - 0.5) * cameraShake, (Math.random() - 0.5) * cameraShake);
    drawParticles();
    for (const rival of rivals) drawCar(rival, { number: rival.number });
    drawCar(player, { player: true, number: '27' });
    ctx.restore();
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
    surface.width = W; surface.height = H;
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
      if (!scriptedShot) update(step);
      accumulator -= step;
      steps++;
    }
    drawScene();
    if (scriptedShot) window.__shotReady = true;
    requestAnimationFrame(frame);
  }

  function setProgress(progress, lane = 0) {
    const dist = mod(progress, 1) * LENGTH;
    const p = worldAt(dist, lane);
    player.x = p.x; player.y = p.y; player.angle = p.angle;
    player.vx = Math.cos(p.angle) * 258; player.vy = Math.sin(p.angle) * 258; player.speed = 258;
    player.distance = Math.max(0, dist); player.lastDistance = dist;
    player.drift = 0; player.offroad = false;
  }

  function setShot(kind) {
    scriptedShot = true;
    player = cleanPlayer(); rivals = cleanRivals(); raceTime = 42.18;
    stage = 'race'; countdown = 0; particles = [];
    if (kind === 'start') {
      raceTime = 3.48; setProgress(0.032, -12); player.speed = 286;
      player.vx = Math.cos(player.angle) * 286; player.vy = Math.sin(player.angle) * 286;
      player.nextCheckpoint = 0;
      rivals.forEach((r, i) => { r.distance = player.distance - 190 - i * 160; });
    } else if (kind === 'play') {
      const hairpin = window.nearestTrack(1390, 390).progress;
      setProgress(hairpin, -16);
      player.completed = 1; player.distance = LENGTH + hairpin * LENGTH; player.lastDistance = hairpin * LENGTH;
      player.nextCheckpoint = cpMarks.filter((c) => c < hairpin).length;
      player.angle = normAngle(player.angle + 0.24);
      player.drift = 0.81; player.lastSteer = -0.82; player.speed = 247;
      player.vx = Math.cos(player.angle - 0.24) * 247; player.vy = Math.sin(player.angle - 0.24) * 247;
      raceTime = 38.62;
      rivals.forEach((r, i) => { r.distance = player.distance - (0.035 + i * 0.038) * LENGTH; });
    } else if (kind === 'end') {
      const p = worldAt(LENGTH * 0.018, -12);
      player.x = p.x; player.y = p.y; player.angle = p.angle;
      player.distance = LENGTH * 3 + 6; player.lastDistance = 6; player.completed = 3;
      player.nextCheckpoint = 4; player.speed = 195; player.vx = Math.cos(p.angle) * 195; player.vy = Math.sin(p.angle) * 195;
      player.bestLapTime = 42.18; player.lastLapTime = 43.07;
      stage = 'finished'; raceTime = 128.42;
      rivals.forEach((r, i) => { r.distance = LENGTH * 2.72 - i * 260; });
    }
    for (const r of rivals) { const p = worldAt(r.distance, r.lane); r.x = p.x; r.y = p.y; r.angle = p.angle; }
    announce(kind === 'end' ? 'Finished. Breakwater Circuit.' : 'Race on.');
  }

  function inspect() {
    return {
      stage, countdown: Number(countdown.toFixed(2)), raceTime: Number(raceTime.toFixed(2)),
      lap: Math.min(3, player.completed + 1), completedLaps: player.completed,
      position: getPosition(), speed: Number((player.speed * 1.06).toFixed(1)),
      checkpoint: player.nextCheckpoint, offroad: player.offroad,
      player: { x: Number(player.x.toFixed(1)), y: Number(player.y.toFixed(1)), angle: Number(player.angle.toFixed(3)), distance: Number(player.distance.toFixed(1)), drift: Number(player.drift.toFixed(2)) },
      rivals: rivals.map((r) => ({ name: r.name, distance: Number(r.distance.toFixed(1)) }))
    };
  }
  window.__tideline = { inspect };

  cacheStaticScene();
  resetGame(true);
  const shot = new URLSearchParams(window.location.search).get('shot');
  if (['start', 'play', 'end'].includes(shot)) setShot(shot);
  requestAnimationFrame(frame);
})();
