// Species catalogue for Dawnline Lake: rarity, weight range, coin value,
// fight strength and the colours/pattern the renderer paints each fish with.
export const SPECIES = [
  { id:'minnow',  name:'Puddle Minnow',    rarity:'Common',    weight:34, kg:[0.1,0.5],  value:6,   strength:0.35, size:0.55, body:'#9fc6d8', belly:'#e8f4f8', fin:'#5e93ad', pattern:'plain' },
  { id:'perch',   name:'Ember Perch',      rarity:'Common',    weight:26, kg:[0.4,1.4],  value:14,  strength:0.55, size:0.8,  body:'#e88a3c', belly:'#ffe3b3', fin:'#b85a1e', pattern:'stripes' },
  { id:'trout',   name:'Mist Trout',       rarity:'Uncommon',  weight:16, kg:[0.8,2.6],  value:28,  strength:0.8,  size:1.0,  body:'#7fae9b', belly:'#f2e8d5', fin:'#4c7a66', pattern:'spots' },
  { id:'carp',    name:'Honey Carp',       rarity:'Uncommon',  weight:11, kg:[1.5,4.5],  value:42,  strength:0.95, size:1.2,  body:'#d9a441', belly:'#fff0c4', fin:'#a8761f', pattern:'scales' },
  { id:'pike',    name:'Reed Pike',        rarity:'Rare',      weight:6,  kg:[2.0,6.0],  value:75,  strength:1.25, size:1.35, body:'#5d8a4a', belly:'#e6efc8', fin:'#3c5c2e', pattern:'spots' },
  { id:'koi',     name:'Lantern Koi',      rarity:'Rare',      weight:3.5,kg:[1.0,3.0],  value:120, strength:1.05, size:1.1,  body:'#f4f1e6', belly:'#ffffff', fin:'#e4572e', pattern:'koi' },
  { id:'catfish', name:'Old Mossback',     rarity:'Epic',      weight:2,  kg:[4.0,11.0], value:180, strength:1.55, size:1.6,  body:'#5a6b7a', belly:'#c9d4d8', fin:'#3d4c59', pattern:'plain' },
  { id:'sturgeon',name:'Silver Sturgeon',  rarity:'Epic',      weight:1.2,kg:[6.0,16.0], value:300, strength:1.8,  size:1.85, body:'#b9c9d4', belly:'#f4f8fa', fin:'#7d97a8', pattern:'scales' },
  { id:'golden',  name:'Sunscale Legend',  rarity:'Legendary', weight:0.3,kg:[2.5,5.0],  value:650, strength:2.1,  size:1.3,  body:'#ffd23c', belly:'#fff6c9', fin:'#f08c00', pattern:'scales' },
];
export const RARITY_COLOR = { Common:'#bfe3f2', Uncommon:'#9fe8b1', Rare:'#7cc7ff', Epic:'#d3a6ff', Legendary:'#ffd23c' };

// Weighted pick; better bait shifts the table toward rarer fish.
export function rollSpecies(rand, baitLevel) {
  let total = 0;
  const weights = SPECIES.map((s, i) => {
    const w = s.weight * (1 + baitLevel * 0.55 * (i / SPECIES.length));
    total += w; return w;
  });
  let pick = rand() * total;
  for (let i = 0; i < SPECIES.length; i++) { pick -= weights[i]; if (pick <= 0) return SPECIES[i]; }
  return SPECIES[0];
}
export const speciesById = (id) => SPECIES.find((s) => s.id === id);
