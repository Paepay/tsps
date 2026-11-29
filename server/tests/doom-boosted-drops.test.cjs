// Run after `yarn build`: node --test tests/doom-boosted-drops.test.cjs
// #275: the Doom of Mokhaiotl's delve uniques are a Boosted drops row. The burrow's roll must ask
// "drops:chance" once and make a listed unique that many times as likely, while a main character
// and the ordinary table keep the rates they had.
const assert = require("node:assert/strict");
const path = require("path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameConstants } = require("../dist/game/GameConstants");
const { Location } = require("../dist/game/model/Location");

const BoostedDrops = require("../plugins/modes/league/BoostedDrops.LeagueMode");
const Loot = require("../plugins/bosses/doom/Loot.DoomOfMokhaiotl");

const SOURCE = "Doom of Mokhaiotl";
const UNIQUES = [Loot.ITEM.MOKHAIOTL_CLOTH, Loot.ITEM.EYE_OF_AYAK, Loot.ITEM.AVERNIC_TREADS];

let core;
const custom = {};
const hooks = {};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  GameConstants.setWorldProfile("league");
  const api = new Proxy({
    core,
    persistAttribute() {},
    getPluginConfig: (key, fallback) => (key === "league:type" ? 4 : fallback),
    setWorldProfile: (profile) => GameConstants.setWorldProfile(profile),
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    registerCommand() {},
    registerRunEnergyDrainModifier() {},
    onCustomEvent: (name, handler) => ((custom[name] ??= []).push(handler)),
    emitCustomEvent: (name, payload) => { for (const handler of custom[name] ?? []) handler(payload); },
    onInterfaceActionButton() {},
  }, { get: (target, key) => (key in target ? target[key] : (handler) => { (hooks[String(key)] ??= []).push(handler); }) });
  require("../plugins/modes/Base.LeagueMode").register(api);
  require("../plugins/modes/Points.LeagueMode").register(api);
  require("../plugins/modes/Relics.LeagueMode").register(api);
});

/** A real player of `profile`, logged in, with relics chosen up to `tier` (1-based; 0 none). */
function character(name, profile, tier = 0, leagueType = 4) {
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile(profile);
  player.setLocation(new Location(3200, 3200, 0));
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.sendMessage = () => {};
  if (profile === "league") {
    player.setAttribute("league:type", leagueType);
    const picks = {};
    for (let index = 0; index < tier; index++) picks[index] = 1;
    player.setAttribute("league:relics", picks);
  }
  for (const handler of hooks.onPlayerLogin ?? []) handler({ player, username: name, isNewAccount: false, profile });
  return player;
}

const itemName = (id) => core.ItemDefinition.forId(id)?.getName?.() ?? "";

/** The multiplier the real league rules give each item id, as Run.DoomOfMokhaiotl asks them. */
function boostFor(player) {
  const multiplier = BoostedDrops.chanceMultiplier(player, SOURCE);
  return (id) => multiplier(itemName(id));
}

test("the Doom's three dropped uniques are the Boosted drops row, in the leagues that list it", () => {
  for (const type of [4, 6]) {
    const patterns = BoostedDrops.patternsFor(type, SOURCE);
    assert.ok(patterns.length > 0, `league ${type}`);
    for (const id of UNIQUES) {
      assert.ok(patterns.some((pattern) => pattern.test(itemName(id))), `${itemName(id)} in league ${type}`);
    }
    assert.ok(!patterns.some((pattern) => pattern.test(itemName(Loot.ITEM.DOM))), "Dom has its own rate and is not listed");
  }
  assert.equal(BoostedDrops.patternsFor(5, SOURCE).length, 0, "Raging Echoes' page does not list the Doom");
});

test("tier 8 makes the listed uniques 5x as common; a main character and an unlisted league are unchanged", () => {
  const league = character("doomtr8", "league", 8);
  const boost = boostFor(league);
  for (const id of UNIQUES) assert.equal(boost(id), 5, itemName(id));
  assert.equal(boost(Loot.ITEM.DOM), 1, "Dom is not on the row");
  assert.equal(boost(2), 1, "ordinary loot is not boosted");
  assert.equal(BoostedDrops.rule(league, SOURCE).multiplier, 5);

  const main = character("doommain", "main");
  for (const id of UNIQUES) assert.equal(boostFor(main)(id), 1);
  assert.equal(BoostedDrops.rule(main, SOURCE), null);

  const echoes = character("doomechoes", "league", 8, 5);
  assert.equal(boostFor(echoes)(Loot.ITEM.MOKHAIOTL_CLOTH), 1, "Raging Echoes does not list the Doom");
  const pacts = character("doompacts", "league", 8, 6);
  assert.equal(boostFor(pacts)(Loot.ITEM.MOKHAIOTL_CLOTH), 5, "Demonic Pacts does");
});

test("at delve 9 the listed uniques' chance is 5/180, and a main character keeps 1/180", () => {
  assert.equal(Loot.DEEP_UNIQUE_RATE, 180);
  const league = boostFor(character("doomrate", "league", 8));
  const seq = (...values) => { let index = 0; return () => values[index++] ?? 0.5; };
  // The item is drawn first (index 0 of three), then the chance is compared.
  assert.equal(Loot.rollUnique(9, seq(0, 0.02)), null, "1/180 misses at 0.02");
  assert.equal(Loot.rollUnique(9, seq(0, 0.02), league), Loot.ITEM.MOKHAIOTL_CLOTH, "5/180 hits at 0.02");
  assert.equal(Loot.rollUnique(9, seq(0, 0.004)), Loot.ITEM.MOKHAIOTL_CLOTH, "both hit below 1/180");
  assert.equal(Loot.rollUnique(9, seq(0, 0.03), league), null, "5/180 still misses at 0.03");
});

test("the measured unique rate is the listed 1/180 for a main character and 5/180 at tier 8", () => {
  const plainBoost = boostFor(character("doomcount", "main"));
  const leagueBoost = boostFor(character("doomcount8", "league", 8));
  const count = (boost) => {
    let state = 123456789;
    const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 0x100000000);
    let hits = 0;
    for (let index = 0; index < 180000; index++) if (Loot.rollUnique(9, random, boost)) hits++;
    return hits;
  };
  const plain = count(plainBoost);
  const boosted = count(leagueBoost);
  assert.ok(Math.abs(plain / 180000 - 1 / 180) < 0.002, `main character: ${plain} of 180000`);
  assert.ok(Math.abs(boosted / 180000 - 5 / 180) < 0.006, `tier 8: ${boosted} of 180000`);
  assert.ok(boosted > plain * 3, `boosted ${boosted} vs plain ${plain}`);
});

test("a whole delve roll includes the boosted unique and leaves the ordinary table alone", () => {
  const league = character("doomroll", "league", 8);
  const main = character("doomrollmain", "main");
  const fixed = () => 0.02;
  const boosted = Loot.roll(9, fixed, boostFor(league));
  const plain = Loot.roll(9, fixed, boostFor(main));
  assert.deepEqual(boosted.items.filter((entry) => entry.id === Loot.ITEM.MOKHAIOTL_CLOTH), [{ id: Loot.ITEM.MOKHAIOTL_CLOTH, amount: 1 }]);
  assert.equal(boosted.unique, true);
  assert.deepEqual(boosted.items[0], plain.items[0], "the regular table's item and amount are unchanged");
  assert.equal(plain.items.some((entry) => entry.id === Loot.ITEM.MOKHAIOTL_CLOTH), false);
  assert.equal(plain.unique, false);
});

test("the row answers one rule however many item patterns it has, so no unique is boosted twice", () => {
  const player = character("doomonce", "league", 8);
  let seen;
  const spy = (request) => { seen = request.rules; };
  custom["drops:chance"].push(spy);
  try {
    const multiplier = BoostedDrops.chanceMultiplier(player, SOURCE);
    assert.equal(seen.length, 1, "one rule for the whole source");
    assert.equal(seen[0].pattern.test(itemName(Loot.ITEM.MOKHAIOTL_CLOTH)), true);
    assert.equal(multiplier(itemName(Loot.ITEM.MOKHAIOTL_CLOTH)), 5, "applied once, not squared");
  } finally {
    custom["drops:chance"].pop();
  }
});
