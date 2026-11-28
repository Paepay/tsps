// Run after `yarn build`: node --test tests/league-soulstealer-barrage.test.cjs
//
// Issue #230: the bug report says Soul Stealer does not sustain on Barrage spells. This drives
// the real Ice Barrage PendingHit path (MagicCombatMethod, accuracy roll and damage included)
// through the relic as registered, instead of a hand-built hit: a single-target Barrage restores
// and a cast that strikes two targets at once does not, as the Wiki says.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { GameConstants } = require("../dist/game/GameConstants");
const { Skill } = require("../dist/game/model/Skill");
const { Location } = require("../dist/game/model/Location");
const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
const { MagicCombatMethod } = require("../dist/game/content/combat/method/impl/MagicCombatMethod");

let core;
const hooks = {};
const custom = {};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  GameConstants.setWorldProfile("league");
  const lists = {};
  const on = (name) => (handler) => {
    (lists[name] ??= []).push(handler);
    hooks[name] = (event) => { for (const handler of lists[name]) handler(event); };
  };
  const api = new Proxy({
    core,
    persistAttribute: (key, fallback) => PlayerSave.persistAttribute(key, fallback),
    getPluginConfig: (key, fallback) => (key === "league:type" ? 4 : fallback),
    getAreaManager: () => ({ inMulti: () => false }),
    onCustomEvent: (name, handler) => (custom[name] = (custom[name] ?? []).concat(handler)),
    emitCustomEvent: (name, payload) => { for (const handler of custom[name] ?? []) handler(payload); },
  }, { get: (target, key) => (key in target ? target[key] : on(String(key))) });
  require("../plugins/modes/Base.LeagueMode").register(api);
  require("../plugins/modes/Points.LeagueMode").register(api);
  require("../plugins/modes/Relics.LeagueMode").register(api);
});

function character(name) {
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile("league");
  player.setLocation(new Location(3200, 3200, 0));
  player.setRegistered(true);
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.sendMessage = () => {};
  player.setAttribute("league:type", 4);
  player.setAttribute("league:relics", { 6: 2 });
  hooks.onPlayerLogin({ player, username: name, isNewAccount: false, profile: "league" });
  return player;
}

function caster(name) {
  const player = character(name);
  const skills = player.getSkillManager();
  skills.setMaxLevels(Skill.HITPOINTS, 99, false);
  skills.setMaxLevels(Skill.PRAYER, 70, false);
  skills.setMaxLevels(Skill.MAGIC, 99, false);
  skills.setCurrentLevel(Skill.HITPOINTS, 50, false);
  skills.setCurrentLevel(Skill.PRAYER, 0, false);
  player.getCombat().setCastSpell(core.CombatSpells.ICE_BARRAGE.getSpell());
  return player;
}

/** One real Ice Barrage hit; the accuracy roll is forced to land. */
function barrage(attacker, target) {
  const oldRoll = AccuracyFormulasDpsCalc.rollAccuracy;
  AccuracyFormulasDpsCalc.rollAccuracy = () => true;
  try {
    return new MagicCombatMethod().hits(attacker, target);
  } finally {
    AccuracyFormulasDpsCalc.rollAccuracy = oldRoll;
  }
}

function damageHook(attacker, target, hit) {
  hooks.onCombatHitDamage({ attacker, target, combatType: core.CombatType.MAGIC, hit, damage: hit.getHits()[0], accurate: hit.isAccurate() });
}

test("Soul Stealer sustains on a single-target Ice Barrage through the real combat path (#230)", () => {
  const relic = caster("realsingle");
  const target = character("realbarrage-target");
  const [hit] = barrage(relic, target);
  assert.equal(hit.isAccurate(), true);
  assert.equal(hit.getHits().length, 1, "single-target Barrage is one hit");
  damageHook(relic, target, hit);
  assert.ok(hit.getTotalDamage() > 0);

  const oldRandom = Math.random;
  Math.random = () => 0.2; // under the relic's 50% restore chance
  try {
    hooks.onCombatHitResolved({ attacker: relic, hit });
  } finally {
    Math.random = oldRandom;
  }
  assert.equal(relic.getHitpoints(), 51, "10% of 10 damage restores 1 hitpoint");
  assert.equal(relic.getSkillManager().getCurrentLevel(Skill.PRAYER), 1, "and 1 prayer");
});

test("Soul Stealer does not sustain when the same cast strikes two targets (#230, Wiki)", () => {
  const relic = caster("realmulti");
  const first = character("realbarrage-first");
  const second = character("realbarrage-second");
  const [firstHit] = barrage(relic, first);
  const [secondHit] = barrage(relic, second);
  damageHook(relic, first, firstHit);
  damageHook(relic, second, secondHit);

  const oldRandom = Math.random;
  Math.random = () => 0.2;
  try {
    hooks.onCombatHitResolved({ attacker: relic, hit: firstHit });
  } finally {
    Math.random = oldRandom;
  }
  assert.equal(relic.getHitpoints(), 50, "a multi-target cast restores nothing");
  assert.equal(relic.getSkillManager().getCurrentLevel(Skill.PRAYER), 0);
});
