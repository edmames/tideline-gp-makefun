(() => {
  const points = window.TRACK_POINTS;
  const segments = [];
  let length = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const dx = b.x - a.x, dy = b.y - a.y;
    const segmentLength = Math.hypot(dx, dy);
    segments.push({ a, b, dx, dy, length: segmentLength, start: length });
    length += segmentLength;
  }
  function pointAtDistance(distance, lane = 0) {
    const d = ((distance % length) + length) % length;
    let segment = segments[segments.length - 1];
    for (const current of segments) {
      if (d <= current.start + current.length) { segment = current; break; }
    }
    const t = segment.length ? (d - segment.start) / segment.length : 0;
    const angle = Math.atan2(segment.dy, segment.dx);
    return {
      x: segment.a.x + segment.dx * t - Math.sin(angle) * lane,
      y: segment.a.y + segment.dy * t + Math.cos(angle) * lane,
      angle,
      distance: d,
      progress: d / length
    };
  }
  function nearestTrack(x, y) {
    let best = null;
    for (const s of segments) {
      const sq = s.dx * s.dx + s.dy * s.dy;
      const rawT = sq ? ((x - s.a.x) * s.dx + (y - s.a.y) * s.dy) / sq : 0;
      const t = Math.max(0, Math.min(1, rawT));
      const px = s.a.x + s.dx * t, py = s.a.y + s.dy * t;
      const dx = x - px, dy = y - py;
      const distanceSq = dx * dx + dy * dy;
      if (!best || distanceSq < best.distanceSq) {
        const angle = Math.atan2(s.dy, s.dx);
        const offset = dx * -Math.sin(angle) + dy * Math.cos(angle);
        const distance = s.start + s.length * t;
        best = { x: px, y: py, angle, distance, progress: distance / length, offset, distanceSq };
      }
    }
    return best;
  }
  window.TRACK = { points, segments, length };
  window.pointAtDistance = pointAtDistance;
  window.nearestTrack = nearestTrack;
})();
