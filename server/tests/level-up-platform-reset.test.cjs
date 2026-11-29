// Run after `yarn build`: node --test tests/level-up-platform-reset.test.cjs
//
// #82: `::resetareas` and `::resetrelics` wrote a Level-Up state the PaeScape platform refuses
// forever. shared/level-up.ts accepts progress that only grows: every reached region/relic
// milestone but the newest must be claimed, and an accepted region or relic can never be
// removed. A reset clears both, so every later save came back HTTP 400
// ("The pending region choice does not match the next milestone.") and cancelled graceful
// shutdown. A platform-backed world now refuses the reset before touching the attributes.
//
// This file runs in hosted mode (a platform URL and no world secret). The non-hosted reset is
// covered by level-up-world.test.cjs.
process.env.PAESCAPE_PLATFORM_URL = "http://127.0.0.1:9";
delete process.env.PAESCAPE_WORLD_SECRET;

const assert = require("node:assert/strict");
const { test } = require("node:test");

const Rules = require("../plugins/modes/levelup/Rules.LevelUpWorld");
const plugin = require("../plugins/modes/TemplateWorlds.plugin");
const Common = require("../plugins/modes/leaguerelics/Common.LeagueRelics");
const { ATTR } = plugin._test;

const RUNTIME_SKILLS = [
  "Attack", "Defence", "Strength", "Hitpoints", "Ranged", "Prayer", "Magic",
  "Cooking", "Woodcutting", "Fletching", "Fishing", "Firemaking", "Crafting",
  "Smithing", "Mining", "Herblore", "Agility", "Thieving", "Slayer", "Farming",
  "Runecrafting", "Construction", "Hunter", "Sailing",
];

function validContract() {
  return {
    schemaVersion: 1,
    ruleset: "level_up",
    enforcedBy: "game-server",
    leagueRelics: true,
    leagueSeason: null,
    hardcore: false,
    pvp: null,
    levelUp: {
      totalSkills: Rules.TOTAL_SKILLS,
      initialUnlockedSkills: ["Hitpoints"],
      initialHitpointsLevel: 10,
      startingRegion: "Misthalin",
      skillRequirementFactor: 4,
      regionMilestones: [...Rules.REGION_MILESTONES],
      relicMilestones: [...Rules.RELIC_MILESTONES],
      xpTiers: Rules.XP_TIERS.map((tier) => ({ ...tier })),
    },
  };
}

function createRuntime() {
  const handlers = {};
  const commandRights = {};
  const runtimeSkills = RUNTIME_SKILLS.map((name, index) => ({
    getIndex: () => index,
    getName: () => name,
  }));
  const byName = (name) => runtimeSkills.find((skill) => skill.getName() === name);
  const skill = Object.fromEntries(runtimeSkills.map((entry) => [entry.getName().toUpperCase(), entry]));
  const events = [];
  const api = {
    core: {
      Skill: { values: () => runtimeSkills, ...skill },
      Equipment: { WEAPON_SLOT: 3 },
      PrayerHandler: { PROTECT_FROM_MELEE: 18 },
      ItemDefinition: { forId: () => null },
      Location: class {
        constructor(x, y, z) { Object.assign(this, { x, y, z }); }
      },
      PlayerRights: { NONE: 0, DEVELOPER: 4 },
      PluginManager: {
        playerHasCommandRights: (player, base) => (player.rights ?? 0) >= (commandRights[base] ?? 1),
      },
    },
    getSkillManager: () => ({ getExperienceForLevel: (level) => level * 100 }),
    getPluginConfig: (_key, fallback) => fallback,
    persistAttribute() {},
    log() {},
    setExperienceRate: (rate) => { api.rate = rate; },
    onCustomEvent: (name, handler) => { (handlers[name] ??= []).push(handler); },
    onPlayerLogin: (handler) => { (handlers.login ??= []).push(handler); },
    onPlayerLevelUp: (handler) => { (handlers.levelUp ??= []).push(handler); },
    onNpcDeath: (handler) => { (handlers.npcDeath ??= []).push(handler); },
    onCombatHitResolved: (handler) => { (handlers.hitResolved ??= []).push(handler); },
    onCanGainExperience: (handler) => { handlers.xp = [handler]; },
    registerCommand: (name, handler, rights) => {
      handlers[`command:${name}`] = [handler];
      commandRights[name] = rights;
    },
    emitCustomEvent: (name, payload) => {
      events.push({ name, payload });
      for (const handler of handlers[name] ?? []) handler(payload);
    },
    setWorldType: (type) => { api.worldType = { ...type }; },
  };
  const attributes = new Map();
  const baseLevels = Array(24).fill(1);
  baseLevels[byName("Hitpoints").getIndex()] = 10;
  const currentLevels = [...baseLevels];
  const manager = {
    getMaxLevel: (entry) => baseLevels[entry.getIndex()],
    getCurrentLevel: (entry) => currentLevels[entry.getIndex()],
    getCombatLevel: () => 3,
    setSkillLocked() { return manager; },
    setExperiences() { return manager; },
    setMaxLevels: (entry, value) => { baseLevels[entry.getIndex()] = value; return manager; },
    setCurrentLevels: (entry, value) => { currentLevels[entry.getIndex()] = value; return manager; },
    getExperience: () => 0,
  };
  const player = {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getSkillManager: () => manager,
    getPacketSender: () => new Proxy({}, { get: () => () => {} }),
    moveTo: (location) => { player.location = location; },
    sendMessage: (message) => { (player.messages ??= []).push(message); },
  };
  return { api, handlers, attributes, baseLevels, manager, player, events, byName };
}

/**
 * The platform's own rule (shared/level-up.ts assertRewards): the newest reached milestone may
 * be pending, every earlier one must be claimed, and a claim carries one region/relic.
 */
function platformAccepts(reached, claims, pending, accepted) {
  if (pending === null) return claims.length === reached.length && accepted === claims.length;
  return claims.length === reached.length - 1 && pending === reached[claims.length] &&
    accepted === claims.length;
}

/** A 24-skill character that claimed seven of each reward through the real commands. */
function maxedCharacter() {
  const fake = createRuntime();
  fake.player.rights = 4;
  Common.init(fake.api);
  plugin.register(fake.api);
  assert.equal(plugin._test.configure("level_up", JSON.stringify(validContract())), true);
  fake.attributes.set(ATTR.skills, Rules.SKILLS.map(({ index }) => index));
  for (const { index } of Rules.SKILLS) {
    const canonical = Rules.skill(index);
    fake.manager.setMaxLevels(fake.byName(canonical.runtimeName ?? canonical.name), 99);
  }
  const command = fake.handlers["command:levelup"][0];
  for (const region of ["Karamja", "Asgarnia", "Kandarin", "Morytania", "Tirannwn", "Fremennik", "Wilderness"]) {
    command({ player: fake.player, parts: ["levelup", "region", region] });
  }
  for (let index = 0; index < 7; index++) {
    command({ player: fake.player, parts: ["levelup", "relic", "1"] });
  }
  assert.equal(fake.attributes.get(ATTR.regionClaims).length, 7, "the fixture reached the last region milestone");
  assert.equal(fake.attributes.get(ATTR.relicClaims).length, 7, "the fixture reached the last relic milestone");
  return fake;
}

test("a platform-backed world refuses a reset that would remove accepted progress (#82)", () => {
  const fake = maxedCharacter();
  try {
    const before = JSON.stringify([...fake.attributes]);
    const regionsBefore = fake.attributes.get(ATTR.regions);
    const regionClaimsBefore = fake.attributes.get(ATTR.regionClaims);
    const relicsBefore = fake.attributes.get(ATTR.relics);
    const relicClaimsBefore = fake.attributes.get(ATTR.relicClaims);
    fake.events.length = 0;

    assert.equal(fake.handlers["command:resetareas"][0]({ player: fake.player, parts: ["resetareas"] }), true);
    assert.match(fake.player.messages.at(-1), /PaeScape platform/i);
    assert.match(fake.player.messages.at(-1), /#82/);
    assert.deepEqual(fake.attributes.get(ATTR.regions), regionsBefore, "the regions are left untouched");
    assert.deepEqual(fake.attributes.get(ATTR.regionClaims), regionClaimsBefore, "the claims are left untouched");

    assert.equal(fake.handlers["command:resetrelics"][0]({ player: fake.player, parts: ["resetrelics"] }), true);
    assert.match(fake.player.messages.at(-1), /PaeScape platform/i);
    assert.deepEqual(fake.attributes.get(ATTR.relics), relicsBefore, "the relics are left untouched");
    assert.deepEqual(fake.attributes.get(ATTR.relicClaims), relicClaimsBefore, "the relic claims are left untouched");

    assert.equal(JSON.stringify([...fake.attributes]), before, "a refused reset changes nothing");
    assert.ok(!fake.events.some(({ name }) => name === "level-up:regions-reset" || name === "league:relics-reset"));
  } finally {
    plugin._test.configure("", null);
  }
});

test("a platform-backed world refuses a reset even when only the accepted claims survive (#82)", () => {
  const fake = createRuntime();
  try {
    plugin.register(fake.api);
    assert.equal(plugin._test.configure("level_up", JSON.stringify(validContract())), true);
    fake.attributes.set(ATTR.skills, Rules.SKILLS.slice(0, 16).map(({ index }) => index));
    // The accepted milestone is the claim; an unreadable region/relic list must not reopen it.
    fake.attributes.set(ATTR.regions, ["misthalin"]);
    fake.attributes.set(ATTR.regionClaims, [3]);
    fake.attributes.set(ATTR.relics, []);
    fake.attributes.set(ATTR.relicClaims, [3, 6]);
    fake.attributes.set(ATTR.leagueRelics, {});

    assert.equal(fake.handlers["command:resetareas"][0]({ player: fake.player, parts: ["resetareas"] }), true);
    assert.match(fake.player.messages.at(-1), /PaeScape platform/i);
    assert.deepEqual(fake.attributes.get(ATTR.regionClaims), [3]);
    assert.deepEqual(fake.attributes.get(ATTR.regions), ["misthalin"]);

    assert.equal(fake.handlers["command:resetrelics"][0]({ player: fake.player, parts: ["resetrelics"] }), true);
    assert.match(fake.player.messages.at(-1), /PaeScape platform/i);
    assert.deepEqual(fake.attributes.get(ATTR.relicClaims), [3, 6]);
    assert.deepEqual(fake.attributes.get(ATTR.leagueRelics), {});
  } finally {
    plugin._test.configure("", null);
  }
});

test("the state the command used to write is the one the platform rejects (#82)", () => {
  const fake = maxedCharacter();
  try {
    const accepted = plugin.progress(fake.player);
    const regionReached = Rules.REGION_MILESTONES.filter((milestone) => milestone <= accepted.unlockedCount);
    const relicReached = Rules.RELIC_MILESTONES.filter((milestone) => milestone <= accepted.unlockedCount);
    assert.equal(accepted.regions.length - 1, 7);
    assert.equal(accepted.relics.length, 7);
    assert.equal(accepted.pendingRegionMilestone, regionReached[7]);
    assert.equal(accepted.pendingRelicMilestone, relicReached[7]);
    assert.ok(platformAccepts(regionReached, accepted.regions.slice(1), accepted.pendingRegionMilestone, accepted.regions.length - 1));
    assert.ok(platformAccepts(relicReached, accepted.relics, accepted.pendingRelicMilestone, accepted.relics.length));

    // Exactly what the old resetAreas/resetRelics wrote.
    fake.attributes.set(ATTR.regions, ["misthalin"]);
    fake.attributes.set(ATTR.regionClaims, []);
    fake.attributes.set(ATTR.relics, []);
    fake.attributes.set(ATTR.relicClaims, []);
    fake.attributes.set(ATTR.leagueRelics, {});
    const reset = plugin.progress(fake.player);

    assert.equal(reset.pendingRegionMilestone, regionReached[0], "the reset re-opened the first milestone");
    assert.equal(reset.regions.length, 1, "every accepted region was removed");
    assert.equal(reset.pendingRelicMilestone, relicReached[0]);
    assert.equal(reset.relics.length, 0);
    assert.equal(
      platformAccepts(regionReached, reset.regions.slice(1), reset.pendingRegionMilestone, reset.regions.length - 1),
      false,
      "claimed.length must be reached.length - 1, so re-choosing from milestone 3 has no valid shape",
    );
    assert.equal(
      platformAccepts(relicReached, reset.relics, reset.pendingRelicMilestone, reset.relics.length),
      false,
      "the same gap applies to relics",
    );
  } finally {
    plugin._test.configure("", null);
  }
});

test("a platform-backed world still clears stale, unaccepted data (#82)", () => {
  const fake = createRuntime();
  try {
    plugin.register(fake.api);
    assert.equal(plugin._test.configure("level_up", JSON.stringify(validContract())), true);
    fake.attributes.set(ATTR.skills, [0, 7]);
    fake.attributes.set(ATTR.regions, ["misthalin", "karamja"]);
    fake.attributes.set(ATTR.regionClaims, []);
    fake.attributes.set(ATTR.relics, []);
    fake.attributes.set(ATTR.relicClaims, []);
    fake.attributes.set(ATTR.leagueRelics, { 0: 2 });

    assert.equal(fake.handlers["command:resetareas"][0]({ player: fake.player, parts: ["resetareas"] }), true);
    assert.deepEqual(fake.attributes.get(ATTR.regions), ["misthalin"], "an unclaimed region was never accepted, so it can be cleared");
    assert.match(fake.player.messages.at(-1), /areas have been reset to Misthalin/i);

    assert.equal(fake.handlers["command:resetrelics"][0]({ player: fake.player, parts: ["resetrelics"] }), true);
    assert.deepEqual(fake.attributes.get(ATTR.relics), []);
    assert.deepEqual(fake.attributes.get(ATTR.leagueRelics), {});
    assert.match(fake.player.messages.at(-1), /relics have been reset/i);
  } finally {
    plugin._test.configure("", null);
  }
});
