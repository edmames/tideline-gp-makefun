(function () {
window.VIEW = { width: 1920, height: 1080 };
window.PALETTE = {
  sky: '#172a36', sea: '#193c4a', seaLight: '#285564', land: '#53645b', landLight: '#718070',
  rock: '#283b3c', asphalt: '#343b40', asphaltLight: '#41494c', edge: '#181f24',
  white: '#f2ead7', orange: '#ed784b', ink: '#10191e', text: '#f6f0e3', muted: '#aab5b0',
  teal: '#75e0c9', yellow: '#ffd27a', coral: '#ff806a', mint: '#c0e5bd', gold: '#e8b875'
};
window.ROAD_WIDTH = 94;
window.TOTAL_LAPS = 3;
window.CHECKPOINTS = [0.18, 0.37, 0.57, 0.79];
window.MAX_SPEED = 335;
window.RIVAL_COLORS = [window.PALETTE.coral, window.PALETTE.yellow, window.PALETTE.mint];
window.TRACK_POINTS = [
  { x: 180, y: 740 }, { x: 450, y: 740 }, { x: 760, y: 740 }, { x: 1080, y: 740 },
  { x: 1280, y: 730 }, { x: 1410, y: 710 }, { x: 1510, y: 650 }, { x: 1565, y: 560 },
  { x: 1550, y: 480 }, { x: 1490, y: 420 }, { x: 1400, y: 390 }, { x: 1310, y: 390 },
  { x: 1240, y: 430 }, { x: 1200, y: 500 }, { x: 1140, y: 550 }, { x: 1060, y: 545 },
  { x: 1000, y: 500 }, { x: 985, y: 425 }, { x: 1015, y: 350 }, { x: 1080, y: 300 },
  { x: 1180, y: 270 }, { x: 1260, y: 235 }, { x: 1280, y: 170 }, { x: 1240, y: 120 },
  { x: 1140, y: 100 }, { x: 1000, y: 110 }, { x: 850, y: 155 }, { x: 730, y: 220 },
  { x: 635, y: 280 }, { x: 555, y: 300 }, { x: 485, y: 275 }, { x: 430, y: 220 },
  { x: 350, y: 200 }, { x: 270, y: 230 }, { x: 205, y: 290 }, { x: 160, y: 380 },
  { x: 145, y: 500 }, { x: 150, y: 620 }, { x: 180, y: 740 }
];
})();
