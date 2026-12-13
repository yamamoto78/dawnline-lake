// Ambient lake life for Dawnline Lake: gliding fish shadows, birds, clouds
// and lily pads. Positions are seeded so screenshots are reproducible.
export function createAmbientWorld(rr, rand, width) {
  const shadows = [];
  for (let i = 0; i < 14; i++) shadows.push({ x: rr(430, 1220), y: rr(390, 720), vx: rr(-26, 26) || 14, size: rr(0.6, 1.5), phase: rr(0, 6.28) });
  const birds = [];
  for (let i = 0; i < 5; i++) birds.push({ x: rr(0, width), y: rr(60, 170), vx: rr(18, 38), phase: rr(0, 6.28) });
  const clouds = [];
  for (let i = 0; i < 7; i++) clouds.push({ x: rr(0, width), y: rr(30, 190), s: rr(0.7, 1.6), vx: rr(4, 11) });
  const lilies = [];
  for (let i = 0; i < 16; i++) lilies.push({ x: rr(430, 1240), y: rr(600, 770), r: rr(14, 30), flower: rand() < 0.3 });
  return { shadows, birds, clouds, lilies };
}
