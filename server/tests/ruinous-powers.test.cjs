// Run after `yarn build`: node --test tests/ruinous-powers.test.cjs
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PrayerHandler, PrayerData } = require("../dist/game/content/PrayerHandler");
const { DamageFormulas } = require("../dist/game/content/combat/formula/DamageFormulas");
const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
const { Skill } = require("../dist/game/model/Skill");

/** Name, level, drain effect and varbit from the Wiki table and client VarbitID (obj params 1752-1754). */
const RUINOUS = {
  RUINOUS_REJUVENATION: [60, 4, 14840],
  RUINOUS_ANCIENT_STRENGTH: [61, 18, 14829],
  RUINOUS_ANCIENT_SIGHT: [62, 18, 14830],
  RUINOUS_ANCIENT_WILL: [63, 18, 14831],
  RUINOUS_PROTECT_ITEM: [65, 18, 14966],
  RUINOUS_GRACE: [66, 1, 14841],
  RUINOUS_DAMPEN_MAGIC: [67, 14, 14964],
  RUINOUS_DAMPEN_RANGED: [69, 14, 14963],
  RUINOUS_DAMPEN_MELEE: [71, 14, 14962],
  RUINOUS_TRINITAS: [72, 22, 14832],
  RUINOUS_BERSERKER: [74, 2, 14844],
  RUINOUS_PURGE: [75, 18, 14839],
  RUINOUS_METABOLISE: [77, 12, 14843],
  RUINOUS_REBUKE: [78, 12, 14850],
  RUINOUS_VINDICATION: [80, 9, 14851],
  RUINOUS_DECIMATE: [82, 28, 14833],
  RUINOUS_ANNIHILATE: [84, 28, 14834],
  RUINOUS_VAPORISE: [86, 28, 14835],
  RUINOUS_FUMUS_VOW: [87, 14, 14845],
  RUINOUS_UMBRA_VOW: [88, 14, 14847],
  RUINOUS_CRUOR_VOW: [89, 14, 14846],
  RUINOUS_GLACIES_VOW: [90, 14, 14848],
  RUINOUS_WRATH: [91, 3, 14842],
  RUINOUS_INTENSIFY: [92, 28, 14965],
};

before(async () => {
  await CachePipeline.initialize(process.cwd());
});

function player(book = PrayerHandler.BOOK_RUINOUS) {
  const who = new Player(null);
  const sent = [];
  const sender = new Proxy({ sendVarbit: (id, value) => { sent.push([id, value]); return sender; } },
    { get: (target, key) => target[key] ?? (() => sender) });
  who.getPacketSender = () => sender;
  who.sent = sent;
  who.setRegistered(true);
  who.getSkillManager().setMaxLevel(Skill.PRAYER, 99);
  who.getSkillManager().setCurrentLevel(Skill.PRAYER, 99, false);
  who.getSkillManager().setMaxLevel(Skill.HITPOINTS, 99);
  who.getSkillManager().setCurrentLevel(Skill.HITPOINTS, 99, false);
  who.setAttribute(PrayerHandler.BOOK_ATTRIBUTE, book);
  return who;
}

test("all 24 Ruinous prayers carry the Wiki level, drain effect and varbit", () => {
  for (const [name, [level, drain, varbit]] of Object.entries(RUINOUS)) {
    const data = PrayerData[name];
    assert.ok(data, name + " is declared");
    assert.equal(data.prayerId, PrayerHandler[name], name + " id");
    assert.equal(data.requirement, level, name + " level");
    assert.equal(data.drainEffect, drain, name + " drain");
    assert.equal(data.configId, varbit, name + " varbit");
  }
});

test("the ids in PrayerHandler match the PrayerData declarations, 30 through 53", () => {
  const ids = Object.keys(RUINOUS).map((name) => PrayerHandler[name]);
  assert.deepEqual(ids, Array.from({ length: 24 }, (_v, i) => 30 + i));
});

test("the Ruinous book maps the prayer tab's children 9-32 to its own prayers", () => {
  const ruinous = player();
  const standard = player(PrayerHandler.BOOK_STANDARD);
  assert.equal(PrayerHandler.prayerIdForChild(standard, 9), PrayerHandler.THICK_SKIN);
  assert.equal(PrayerHandler.prayerIdForChild(ruinous, 9), PrayerHandler.RUINOUS_ANCIENT_STRENGTH);
  assert.equal(PrayerHandler.prayerIdForChild(ruinous, 20), PrayerHandler.RUINOUS_REJUVENATION);
  assert.equal(PrayerHandler.prayerIdForChild(ruinous, 32), PrayerHandler.RUINOUS_PROTECT_ITEM);
  assert.equal(PrayerHandler.prayerIdForChild(ruinous, 33), null, "the Ruinous book has no slot past 32");
});

test("toggling a Ruinous slot turns on the Ruinous prayer and its varbit, not the standard one", () => {
  const who = player();
  const sent = who.sent;
  assert.equal(PrayerHandler.togglePrayer(who, 20), true);
  assert.equal(who.getPrayerActive()[PrayerHandler.RUINOUS_REJUVENATION], true);
  assert.notEqual(who.getPrayerActive()[PrayerHandler.RAPID_RESTORE], true, "child 20 in the standard book stayed off");
  assert.ok(sent.some(([id, value]) => id === 14840 && value === 1), "varbit prayer_rejuvenation on");
  PrayerHandler.togglePrayer(who, 20);
  assert.equal(who.getPrayerActive()[PrayerHandler.RUINOUS_REJUVENATION], false);
  assert.ok(sent.some(([id, value]) => id === 14840 && value === 0), "varbit off again");
});

test("switching books sends varbit 14826 and ends every active prayer", () => {
  const who = player(PrayerHandler.BOOK_STANDARD);
  const sent = who.sent;
  who.setPrayerActive(PrayerHandler.PIETY, true);
  PrayerHandler.setBook(who, PrayerHandler.BOOK_RUINOUS);
  assert.equal(PrayerHandler.isRuinousBook(who), true);
  assert.notEqual(who.getPrayerActive()[PrayerHandler.PIETY], true, "no standard prayer survives the swap");
  assert.ok(sent.some(([id, value]) => id === 14826 && value === 1));
  PrayerHandler.setBook(who, PrayerHandler.BOOK_STANDARD);
  assert.ok(sent.some(([id, value]) => id === 14826 && value === 0));
});

test("Ruinous offensive prayers change the melee, ranged and magic numbers", () => {
  const cases = [
    [PrayerHandler.RUINOUS_ANCIENT_STRENGTH, () => DamageFormulas.meleeStrengthPrayerPercent, 120],
    [PrayerHandler.RUINOUS_DECIMATE, () => DamageFormulas.meleeStrengthPrayerPercent, 127],
    [PrayerHandler.RUINOUS_TRINITAS, () => DamageFormulas.meleeStrengthPrayerPercent, 115],
    [PrayerHandler.RUINOUS_ANCIENT_SIGHT, () => DamageFormulas.rangedStrengthPrayerPercent, 120],
    [PrayerHandler.RUINOUS_ANNIHILATE, () => DamageFormulas.rangedStrengthPrayerPercent, 127],
    [PrayerHandler.RUINOUS_ANCIENT_WILL, () => DamageFormulas.magicDamagePrayerPermille, 30],
    [PrayerHandler.RUINOUS_VAPORISE, () => DamageFormulas.magicDamagePrayerPermille, 40],
    [PrayerHandler.RUINOUS_ANCIENT_STRENGTH, () => AccuracyFormulasDpsCalc.meleeAttackPrayerPercent, 120],
    [PrayerHandler.RUINOUS_DECIMATE, () => AccuracyFormulasDpsCalc.meleeAttackPrayerPercent, 130],
    [PrayerHandler.RUINOUS_INTENSIFY, () => AccuracyFormulasDpsCalc.meleeAttackPrayerPercent, 150],
    [PrayerHandler.RUINOUS_ANNIHILATE, () => AccuracyFormulasDpsCalc.rangedAttackPrayerPercent, 130],
    [PrayerHandler.RUINOUS_VAPORISE, () => AccuracyFormulasDpsCalc.magicAttackPrayerPercent, 130],
  ];
  for (const [prayer, method, expected] of cases) {
    const who = player();
    who.setPrayerActive(prayer, true);
    assert.equal(method()(who), expected, `prayer ${prayer}`);
  }
});

test("the Ruinous dampen prayers stand in for Protect from Melee/Missiles/Magic", () => {
  const { CombatType } = require("../dist/game/content/combat/CombatType");
  assert.equal(PrayerHandler.getRuinousProtectingPrayer(CombatType.MELEE), PrayerHandler.RUINOUS_DAMPEN_MELEE);
  assert.equal(PrayerHandler.getRuinousProtectingPrayer(CombatType.RANGED), PrayerHandler.RUINOUS_DAMPEN_RANGED);
  assert.equal(PrayerHandler.getRuinousProtectingPrayer(CombatType.MAGIC), PrayerHandler.RUINOUS_DAMPEN_MAGIC);
  for (const prayer of [PrayerHandler.RUINOUS_DAMPEN_MELEE, PrayerHandler.RUINOUS_DAMPEN_RANGED, PrayerHandler.RUINOUS_DAMPEN_MAGIC]) {
    assert.ok(PrayerHandler.PROTECTION_PRAYERS.includes(prayer));
  }
});
// ---------------------------------------------------------------- the item and the utility handlers

function attachRuinousPlugin() {
  const Common = require("../plugins/modes/leaguerelics/Common.LeagueRelics");
  const handlers = { actions: null, login: null, events: {}, hits: [], deaths: [] };
  const api = {
    core: { PrayerHandler, PrayerData, Skill },
    getPluginConfig: () => null,
    persistAttribute: () => {},
    onItemAction: (name, actions) => { handlers.actions = { name, actions }; },
    onPlayerLogin: (fn) => { handlers.login = fn; },
    onCustomEvent: (name, fn) => { handlers.events[name] = fn; },
    emitCustomEvent: () => {},
    onCombatHitResolved: (fn) => { handlers.hits.push(fn); },
    onNpcDeath: (fn) => { handlers.deaths.push(fn); },
  };
  Common.init(api);
  const originalHasRelic = Common.hasRelic;
  Common.hasRelic = () => true;
  const plugin = require("../plugins/modes/leaguerelics/RuinousPowers.LeagueRelics");
  plugin(api);
  handlers.restore = () => { Common.hasRelic = originalHasRelic; };
  return handlers;
}

function fakeNpc() {
  const npc = { level: 100, defence: 100, magic: 100, isPlayer: () => false, isNpc: () => true };
  npc.getAsNpc = () => npc;
  npc.getMaxLevel = (skill) => (skill === Skill.DEFENCE ? 100 : 100);
  npc.getCurrentLevel = (skill) => (skill === Skill.DEFENCE ? npc.defence : skill === Skill.MAGIC ? npc.magic : npc.level);
  npc.setCurrentLevels = (skill, value) => {
    if (skill === Skill.DEFENCE) npc.defence = value;
    else if (skill === Skill.MAGIC) npc.magic = value;
    else npc.level = value;
  };
  return npc;
}

test("the Ruinous powers item toggles the prayer book, gated on the relic", () => {
  const handlers = attachRuinousPlugin();
  try {
    assert.equal(handlers.actions.name, "Ruinous powers");
    const change = handlers.actions.actions["Change Prayerbook"];
    assert.ok(change, "Change Prayerbook is registered");
    const who = player(PrayerHandler.BOOK_STANDARD);
    const messages = [];
    who.sendMessage = (line) => messages.push(line);
    assert.equal(change({ player: who }), true);
    assert.equal(PrayerHandler.isRuinousBook(who), true);
    assert.ok(who.sent.some(([id, value]) => id === 14826 && value === 1));
    change({ player: who });
    assert.equal(PrayerHandler.isRuinousBook(who), false);
    assert.ok(who.sent.some(([id, value]) => id === 14826 && value === 0));
    assert.equal(messages.length, 2);
  } finally {
    handlers.restore();
  }
});

test("Umbra's Vow drains 5% of the damage, capped at 15% of base Defence", () => {
  const handlers = attachRuinousPlugin();
  try {
    const who = player();
    who.setPrayerActive(PrayerHandler.RUINOUS_UMBRA_VOW, true);
    const npc = fakeNpc();
    const hit = { getTotalDamage: () => 100 };
    handlers.hits.forEach((fn) => fn({ attacker: who, target: npc, hit }));
    assert.equal(npc.defence, 95, "5% of 100");
    handlers.hits.forEach((fn) => fn({ attacker: who, target: npc, hit }));
    assert.equal(npc.defence, 90, "another 5");
    handlers.hits.forEach((fn) => fn({ attacker: who, target: npc, hit }));
    assert.equal(npc.defence, 85, "15% of 100 is the cap, so it stays at 85");
  } finally {
    handlers.restore();
  }
});

test("Glacies' Vow drains a monster's Magic and Purge drains both players' Prayer", () => {
  const handlers = attachRuinousPlugin();
  try {
    const who = player();
    who.setPrayerActive(PrayerHandler.RUINOUS_GLACIES_VOW, true);
    const npc = fakeNpc();
    const hit = { getTotalDamage: () => 100 };
    handlers.hits.forEach((fn) => fn({ attacker: who, target: npc, hit }));
    assert.equal(npc.magic, 95);

    who.setPrayerActive(PrayerHandler.RUINOUS_GLACIES_VOW, false);
    who.setPrayerActive(PrayerHandler.RUINOUS_PURGE, true);
    const victim = player(PrayerHandler.BOOK_RUINOUS);
    handlers.hits.forEach((fn) => fn({ attacker: who, target: victim, hit }));
    assert.equal(who.getSkillManager().getCurrentLevel(Skill.PRAYER), 99 - 33, "a third of 100 from the attacker");
    assert.equal(victim.getSkillManager().getCurrentLevel(Skill.PRAYER), 99 - 33, "and from the target");
  } finally {
    handlers.restore();
  }
});

test("Cruor's Vow heals 3 and costs 3 Prayer on the killing blow", () => {
  const handlers = attachRuinousPlugin();
  try {
    const who = player();
    who.setPrayerActive(PrayerHandler.RUINOUS_CRUOR_VOW, true);
    who.getSkillManager().setCurrentLevel(Skill.HITPOINTS, 50, false);
    handlers.deaths.forEach((fn) => fn({ lastDamager: who, npc: fakeNpc(), npcId: 1 }));
    assert.equal(who.getSkillManager().getCurrentLevel(Skill.HITPOINTS), 53);
    assert.equal(who.getSkillManager().getCurrentLevel(Skill.PRAYER), 96);
  } finally {
    handlers.restore();
  }
});

test("Wrath is the same death blast as Retribution but over a 5x5", () => {
  const Retribution = require("../plugins/combat/Retribution.plugin");
  Retribution.register({ core: { PrayerHandler }, emitCustomEvent: () => {}, onCustomEvent: () => {} });
  const who = player();
  who.getCombat().getHitQueue().getLastAppliedHit = () => null;
  who.setPrayerActive(PrayerHandler.RUINOUS_WRATH, true);
  assert.equal(Retribution._test.setsOff(who), true);
  assert.equal(Retribution._test.radiusOf(who), 2, "Wrath covers a 5x5");
  who.setPrayerActive(PrayerHandler.RUINOUS_WRATH, false);
  who.setPrayerActive(PrayerHandler.RETRIBUTION, true);
  assert.equal(Retribution._test.setsOff(who), true);
  assert.equal(Retribution._test.radiusOf(who), 1, "Retribution stays adjacent");
});