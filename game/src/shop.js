// Lakeside shop catalogue for Dawnline Lake: three upgrade tracks, each
// with rising coin costs. Level 1 is the starting gear for all three.
export const UPGRADES = [
  { key: 'rod',  name: 'Better Rod',  desc: 'Reel faster, calmer tension', costs: [60, 140, 300] },
  { key: 'bait', name: 'Glow Bait',   desc: 'Faster bites, rarer fish',    costs: [45, 110, 240] },
  { key: 'line', name: 'Strong Line', desc: 'Survive higher tension',      costs: [50, 120, 260] },
];
export function upgradeCost(upgrade, level) {
  if (level > upgrade.costs.length) return null; // maxed out
  return upgrade.costs[level - 1] ?? upgrade.costs[upgrade.costs.length - 1];
}
