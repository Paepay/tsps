"use strict";

/**
 * Fozzy the Drunken Dwarf (#133): an ambient regular of the Motherlode Mine, brought back from
 * the previous server. He is a separate custom NPC definition (50000, cloned from the cache's
 * Drunken Dwarf 2408 with no actions), so the random-event Drunken Dwarf is untouched and Fozzy
 * cannot be talked to or dismissed. He wanders three tiles from his spot at 3751,5671 and calls
 * out to nearby miners every 30-90 seconds, never repeating the line he just used.
 *
 * The mine's own tick loop drives him, so there is no second timer task. While nobody is inside
 * the mine he stays quiet and re-arms his first line for when someone arrives.
 */

const { World } = require("../../../src/main/typescript/elvarg/game/World");

const FOZZY_ID = 50000;
const SPAWN = Object.freeze({ x: 3751, y: 5671, z: 0 });
/** He shuffles up to three tiles from his spot (the issue's walk radius). */
const WANDER_RADIUS = 3;
/** How far his overhead chat carries, in tiles (the server's default NPC view distance). */
const HEARING_DISTANCE = 15;
/** One game tick is 600 ms. */
const MIN_TICKS = 50;
const MAX_TICKS = 150;
/** Looking for players and Fozzy every five ticks (3 s) is enough for a 30 s minimum. */
const SCAN_TICKS = 5;

const LINES = Object.freeze([
  "Ello, matey!",
  "Fancy a beer, mate?",
  "Yer a good mate, you are.",
  "Where'd me kebab go?",
  "I loves you miners, I does.",
  "There's good eatin' on a kebab!",
  "Don't suppose ye've got a beer?",
  "I ain't drunk, matey. I'm a dwarf!",
  "Lovely bit of rock, that.",
  "Whatsh yer name again?",
  "Me mum always said I'd be a miner!",
  "Any of you lot seen me brother?",
  "I had a pickaxe once...",
  "Can't mine on an empty stomach!",
  "Can't mine on a full stomach neither!",
  "Pull up a rock, matey!",
  "Cor! I could murder a kebab!",
  "Don't mind me, I'm supervisin'.",
  "Who's round is it?",
  "Good ol' King Roald. Lovely beard.",
  "Yer not from round 'ere, are ya?",
  "I used to mine, y'know. Proper good I was!",
  "Gimme a swig of that!",
  "I tells ya, there's gold in them rocks!",
  "Shhh! You'll wake the rocks!",
  "Beer before bedrock, that's what I says!",
  "Me beard's thirsty.",
  "I reckon that rock's lookin' at me.",
  "Yer a funny-lookin' dwarf, mate.",
  "Where's the bloomin' barmaid?",
  "I knows a shortcut to Keldagrim...",
  "Is this Falador?",
  "Percy! Percy, me old mate!",
  "Percy don't like me much.",
  "Don't tell Percy about the keg.",
  "I dropped me kebab down the hopper.",
  "There's nuggets in me pockets!",
  "Reckon they'll put a pub upstairs?",
  "One for me, one for me mate!",
  "Workin' hard or hardly workin', matey?",
  "That's a mighty fine rock ye got there.",
  "I've been on me lunch break since Tuesday.",
  "Me feet's gone all wobbly.",
  "Anyone fancy a sing-song?",
  "I've only had a couple... of barrels.",
  "Lovely day for a beer, innit?",
  "Bless yer little cotton pickaxe.",
  "I ain't lost. I lives 'ere!",
  "Ohhh, me poor noggin!",
  "Three cheers for beer!",
  "Beer, beer, glorious beer!",
  "*Hic*... Beg yer pardon, matey.",
  "Come 'ere, mate. Yer me best mate!",
  "I loves a good rock, I does.",
  "Right then, back to work... tomorrow.",
]);

/** Ticks until his next line: 30-90 seconds, inclusive. */
function nextDelay(random = Math.random) {
  return MIN_TICKS + Math.floor(random() * (MAX_TICKS - MIN_TICKS + 1));
}

/** A line from the pool that is never the one he said last. */
function chooseLine(random = Math.random, last = lastIndex) {
  if (LINES.length === 1) return LINES[0];
  const span = LINES.length - 1;
  const raw = Math.floor(random() * span);
  return LINES[last < 0 || raw < last ? raw : raw + 1];
}

let nextAt = -1;
let lastIndex = -1;
let pluginApi;

function init(api) {
  pluginApi = api;
}

/** Forget the timer and the last line (a server restart, or a test). */
function reset() {
  nextAt = -1;
  lastIndex = -1;
}

function fozzy() {
  return World.getNpcs().search((npc) => npc?.getId?.() === FOZZY_ID) ?? null;
}

/**
 * Puts Fozzy in the mine once per world. Plugin NPCs are retired on shutdown (and `unique`
 * refuses a second live copy), so a restart replaces him rather than duplicating him.
 */
function spawn() {
  if (!pluginApi) return null;
  const existing = fozzy();
  if (existing) return existing;
  return pluginApi.spawnNpc({
    id: FOZZY_ID,
    x: SPAWN.x,
    y: SPAWN.y,
    z: SPAWN.z,
    wanderRadius: WANDER_RADIUS,
    unique: "fozzy",
  });
}

function hasListener(npc) {
  const at = npc.getLocation();
  for (const player of World.getPlayers()) {
    if (!player) continue;
    const where = player.getLocation();
    if (where.getZ() !== at.getZ()) continue;
    if (Math.abs(where.getX() - at.getX()) <= HEARING_DISTANCE &&
        Math.abs(where.getY() - at.getY()) <= HEARING_DISTANCE) {
      return true;
    }
  }
  return false;
}

/**
 * One chance for Fozzy to speak. `nearby` is whether a player can hear him; `now` is the mine's
 * tick counter. Returns the line said, or null. Silence re-arms his first line.
 */
function announce(now, { npc, nearby, random = Math.random }) {
  if (!npc || !nearby) {
    reset();
    return null;
  }
  if (nextAt < 0) {
    nextAt = now + nextDelay(random);
    return null;
  }
  if (now < nextAt) return null;
  const line = chooseLine(random, lastIndex);
  lastIndex = LINES.indexOf(line);
  npc.forceChat?.(line);
  nextAt = now + nextDelay(random);
  return line;
}

/** The mine's tick loop calls this, with `now` counting 600 ms ticks. */
function tick(now) {
  if (now % SCAN_TICKS !== 0) return null;
  const npc = fozzy();
  return announce(now, { npc, nearby: npc ? hasListener(npc) : false });
}

module.exports = {
  FOZZY_ID,
  SPAWN,
  WANDER_RADIUS,
  HEARING_DISTANCE,
  MIN_TICKS,
  MAX_TICKS,
  LINES,
  init,
  spawn,
  fozzy,
  nextDelay,
  chooseLine,
  announce,
  reset,
  tick,
  _test: { announce, chooseLine, nextDelay, reset, tick, spawn, LINES, FOZZY_ID, SPAWN, WANDER_RADIUS },
};
