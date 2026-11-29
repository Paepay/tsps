"use strict";

const Rules = require("./levelup/Rules.LevelUpWorld");
const { worldTypeForTemplate } = require("../paescape/PlatformWorldConfig.js");

const ATTR = Object.freeze({
  skills: "level-up:unlocked-skills",
  regions: "level-up:regions",
  relics: "level-up:relics",
  regionClaims: "level-up:claimed-region-milestones",
  relicClaims: "level-up:claimed-relic-milestones",
  leagueRelics: "league:relics",
});

const REGION_ID = /^[a-z0-9-]{1,40}$/;

/** Developer-only command base that `::levelup master` is authorized against. */
const MASTER_COMMAND = "levelupmaster";

let api = null;
let templateId = null;
let contract = null;
let appliedWorldType = null;

function integers(value) {
  return [...new Set((Array.isArray(value) ? value : []).map(Number).filter(Number.isInteger))];
}

function parseJsonObject(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function validLevelUpContract(value) {
  const levelUp = value?.levelUp;
  return value?.schemaVersion === 1 && value?.ruleset === "level_up" && value?.enforcedBy === "game-server" &&
    value?.leagueRelics === true && value?.leagueSeason === null && value?.hardcore === false &&
    levelUp?.totalSkills === Rules.TOTAL_SKILLS && levelUp?.initialHitpointsLevel === 10 &&
    levelUp?.startingRegion === "Misthalin" && levelUp?.skillRequirementFactor === 4 &&
    sameJson(levelUp?.initialUnlockedSkills, ["Hitpoints"]) &&
    sameJson(levelUp?.regionMilestones, Rules.REGION_MILESTONES) &&
    sameJson(levelUp?.relicMilestones, Rules.RELIC_MILESTONES) &&
    sameJson(levelUp?.xpTiers, Rules.XP_TIERS);
}

function deactivate(message) {
  templateId = null;
  contract = null;
  if (message) api?.log?.(message);
}

function applyConfiguration(id, rules) {
  const nextId = typeof id === "string" ? id.trim() : "";
  const nextRules = parseJsonObject(rules);
  const wasActive = active();
  if (nextId === "level_up" && !validLevelUpContract(nextRules)) {
    deactivate("refusing an invalid Level-Up template contract");
    if (wasActive) refreshOnlineLockState();
    return false;
  }
  templateId = nextId || null;
  contract = nextRules;
  const worldType = worldTypeForTemplate(templateId, contract);
  if (worldType) {
    api?.setWorldType?.(worldType);
    appliedWorldType = worldType.label;
  } else if (appliedWorldType !== null) {
    api?.setWorldType?.({ label: "REGULAR", flags: 0, activity: null });
    appliedWorldType = null;
  }
  const nowActive = active();
  if (nowActive) api?.setExperienceRate(1);
  // A hosted world can receive its Level-Up contract after players are already online
  // (or after a first login saw the inactive empty lock list). Resend so the Skills tab
  // greys catch up without requiring a relog.
  if (wasActive || nowActive) refreshOnlineLockState();
  return true;
}

function refreshOnlineLockState() {
  const players = api?.core?.World?.getPlayers?.();
  if (!players) return;
  for (const player of players) {
    if (!player?.getPacketSender) continue;
    if (active()) {
      enforceSkillLevels(player);
      requestDiaryCompletion(player);
    }
    sendLockState(player);
  }
}

function configurePackaged(template, rules) {
  return applyConfiguration(String(template ?? ""), rules);
}

/** Hosted activation is fail-closed: both authenticated fields must be present. */
function configureHosted(config) {
  if (!config || typeof config !== "object") {
    deactivate("refusing a template configuration that is not an object");
    return false;
  }
  // The authenticated platform may send the template as canonicalTemplate (handshake/lease)
  // or template (world API); either is authenticated. The contract is still validated below.
  const id = typeof config.canonicalTemplate === "string" ? config.canonicalTemplate : config.template;
  if (typeof id !== "string") {
    deactivate("refusing a template configuration without an authenticated template id");
    return false;
  }
  return applyConfiguration(id, config.templateContract);
}

function active() {
  return templateId === "level_up" && validLevelUpContract(contract);
}

function runtimeSkill(canonicalIndex, skillValues = api?.core?.Skill?.values?.() ?? []) {
  const wanted = Rules.skill(canonicalIndex);
  if (!wanted) return null;
  const runtimeName = wanted.runtimeName ?? wanted.name;
  return skillValues.find((skill) => String(skill?.getName?.() ?? "").toLowerCase() === runtimeName.toLowerCase()) ?? null;
}

function levelsFromRuntime(skillValues, rawLevels) {
  return Rules.SKILLS.map(({ index }) => {
    const skill = runtimeSkill(index, skillValues);
    return skill ? Number(rawLevels?.[skill.getIndex()]) || 0 : 0;
  });
}

function skills(player) {
  return Rules.normaliseSkills(player.getAttribute(ATTR.skills));
}

function levels(player) {
  const manager = player.getSkillManager();
  return Rules.SKILLS.map(({ index }) => {
    const skill = runtimeSkill(index);
    return skill ? manager.getMaxLevel(skill) : 0;
  });
}

function regions(player) {
  return claimedRegions({
    [ATTR.regions]: player.getAttribute(ATTR.regions),
    [ATTR.regionClaims]: player.getAttribute(ATTR.regionClaims),
  });
}

function normaliseRelics(value) {
  const seen = new Set();
  const result = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const id = String(entry?.id ?? "").trim();
    const name = String(entry?.name ?? "").trim();
    if (!REGION_ID.test(id) || !name || name.length > 40 || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, name });
  }
  return result;
}

function relicsFromChosen(chosen, maxTiers = 8) {
  const Common = require("./leaguerelics/Common.LeagueRelics");
  const result = [];
  for (const [rawTier, rawSlot] of Object.entries(chosen ?? {}).sort(([left], [right]) => Number(left) - Number(right))) {
    const tier = Number(rawTier);
    const slot = Number(rawSlot);
    if (!Number.isInteger(tier) || tier < 0 || tier >= maxTiers || !Number.isInteger(slot) || slot < 1 || slot > 3) continue;
    const relic = Common.relic(Rules.LEAGUE_STYLE_TYPE, tier, slot);
    if (!relic) continue;
    const id = Rules.slug(relic.name);
    if (REGION_ID.test(id) && !result.some((entry) => entry.id === id)) result.push({ id, name: String(relic.name) });
  }
  return result;
}

/** A stored `league:relics` slot that still resolves in the Level-Up catalog. */
function chosenRelic(chosen, tier) {
  const slot = Number(chosen?.[tier]);
  if (!Number.isInteger(slot) || slot < 1 || slot > 3) return null;
  try {
    return require("./leaguerelics/Common.LeagueRelics").relic(Rules.LEAGUE_STYLE_TYPE, tier, slot);
  } catch {
    return null;
  }
}

/**
 * Drop catalog slots that no longer exist (Crystal of Memories, the old Treasure Seeker
 * preview, …) so the earned tier can be chosen again. Claims stay: the skill milestone was
 * already spent; only the missing pick is reopened.
 */
function sanitizeRemovedRelics(player) {
  if (!active()) return [];
  const claims = integers(player.getAttribute(ATTR.relicClaims));
  const current = player.getAttribute(ATTR.leagueRelics);
  const chosen = current && typeof current === "object" && !Array.isArray(current) ? { ...current } : {};
  const removed = [];
  for (const [rawTier, rawSlot] of Object.entries(chosen)) {
    const tier = Number(rawTier);
    const slot = Number(rawSlot);
    if (!Number.isInteger(tier) || tier < 0) {
      delete chosen[rawTier];
      continue;
    }
    if (chosenRelic(chosen, tier)) continue;
    delete chosen[tier];
    delete chosen[String(tier)];
    removed.push({ tier, slot });
  }
  if (removed.length === 0 && claims.length === 0) return [];
  player.setAttribute(ATTR.leagueRelics, chosen);
  player.setAttribute(ATTR.relics, relicsFromChosen(chosen, Math.max(claims.length, 8)));
  return removed;
}

/**
 * Next relic pick from saved attributes: a claimed tier whose catalog slot disappeared, else
 * the next unclaimed skill milestone. Tier index matches `league:relics` / Trailblazer.
 * A missing `league:relics` map (offline summaries) is not treated as open holes.
 */
function pendingRelicSelectionFrom(attributes, unlockedCount) {
  const claims = integers(attributes?.[ATTR.relicClaims]);
  const chosen = attributes?.[ATTR.leagueRelics];
  if (chosen && typeof chosen === "object" && !Array.isArray(chosen)) {
    for (let tier = 0; tier < claims.length; tier++) {
      if (!chosenRelic(chosen, tier)) {
        return { milestone: claims[tier], tier, reclaim: true };
      }
    }
  }
  const milestone = pendingMilestoneFrom({ [ATTR.relicClaims]: claims }, unlockedCount, "relic");
  if (milestone === null) return null;
  return { milestone, tier: claims.length, reclaim: false };
}

function pendingRelicSelection(player) {
  return pendingRelicSelectionFrom({
    [ATTR.relicClaims]: player.getAttribute(ATTR.relicClaims),
    [ATTR.leagueRelics]: player.getAttribute(ATTR.leagueRelics),
  }, skills(player).length);
}

/** Region choices are earned one milestone at a time; stale seasonal data is not progress. */
function claimedRegions(attributes) {
  const regions = Rules.normaliseRegions(attributes?.[ATTR.regions]);
  const claims = integers(attributes?.[ATTR.regionClaims]).length;
  if (claims === 0) return regions.filter((entry) => entry.starting);
  return regions.slice(0, claims + 1);
}

/**
 * Relic choices follow claimed relic milestones. Older builds could leave a full seasonal
 * `league:relics` map on a save with no Level-Up claims; never present that as progress.
 */
function claimedRelics(attributes) {
  const claims = integers(attributes?.[ATTR.relicClaims]).length;
  if (claims === 0) return [];
  const stored = normaliseRelics(attributes?.[ATTR.relics]).slice(0, claims);
  if (stored.length >= claims) return stored;
  try {
    for (const relic of relicsFromChosen(attributes?.[ATTR.leagueRelics], claims)) {
      if (!stored.some((entry) => entry.id === relic.id)) stored.push(relic);
    }
  } catch {
    // The catalog may not be loaded while a world is still initialising.
  }
  return stored.slice(0, claims);
}

function relics(player) {
  return claimedRelics({
    [ATTR.relics]: player.getAttribute(ATTR.relics),
    [ATTR.relicClaims]: player.getAttribute(ATTR.relicClaims),
    [ATTR.leagueRelics]: player.getAttribute(ATTR.leagueRelics),
  });
}

/** Locked skills keep their real level but reject XP in the core manager, not only at save time. */
function enforceSkillLevels(player) {
  const unlocked = new Set(skills(player));
  const manager = player.getSkillManager();
  for (const { index } of Rules.SKILLS) {
    const skill = runtimeSkill(index);
    if (skill) manager.setSkillLocked(skill, !unlocked.has(index));
  }
}

/** Level-Up accounts see every achievement diary finished, including rewards they can claim. */
function requestDiaryCompletion(player) {
  if (!active() || !player) return;
  api.emitCustomEvent("diary:complete-all", { player, source: "level-up" });
}

/**
 * Level-Up is a self-contained progression world: trading (and every other wealth channel)
 * must stay off even when the hosted world config left the website default on.
 */
function wealthPolicy(request) {
  if (active()) request.enabled = false;
}

/** Level-Up marks every diary complete, so the reward NPCs must hand out every tier too. */
function diaryRewardPolicy(request) {
  if (active()) request.unrestricted = true;
}

function initialise({ player, isNewAccount }) {
  if (!active()) {
    sendLockState(player);
    return;
  }
  const manager = player.getSkillManager();
  if (isNewAccount || !Array.isArray(player.getAttribute(ATTR.skills))) {
    player.setAttribute(ATTR.skills, [Rules.HITPOINTS_INDEX]);
    player.setAttribute(ATTR.regions, ["misthalin"]);
    player.setAttribute(ATTR.relics, []);
    player.setAttribute(ATTR.regionClaims, []);
    player.setAttribute(ATTR.relicClaims, []);
    player.setAttribute(ATTR.leagueRelics, {});
    const hitpoints = runtimeSkill(Rules.HITPOINTS_INDEX);
    if (hitpoints) {
      manager.setSkillLocked(hitpoints, false);
      manager.setExperiences(hitpoints, api.getSkillManager().getExperienceForLevel(10), false);
      manager.setMaxLevels(hitpoints, 10, false);
      manager.setCurrentLevels(hitpoints, 10, true);
    }
    player.moveTo(new api.core.Location(3222, 3219, 0));
  } else {
    player.setAttribute(ATTR.skills, skills(player));
    player.setAttribute(ATTR.regions, regions(player).map((region) => region.id));
    if (!Array.isArray(player.getAttribute(ATTR.regionClaims))) player.setAttribute(ATTR.regionClaims, []);
    if (!Array.isArray(player.getAttribute(ATTR.relicClaims))) player.setAttribute(ATTR.relicClaims, []);
    const leagueRelics = player.getAttribute(ATTR.leagueRelics);
    if (integers(player.getAttribute(ATTR.relicClaims)).length === 0) {
      player.setAttribute(ATTR.leagueRelics, {});
    } else if (!leagueRelics || typeof leagueRelics !== "object" || Array.isArray(leagueRelics)) {
      player.setAttribute(ATTR.leagueRelics, {});
    }
    const removed = sanitizeRemovedRelics(player);
    player.setAttribute(ATTR.relics, relics(player));
    if (removed.length > 0) {
      const tiers = [...new Set(removed.map((entry) => entry.tier + 1))].sort((left, right) => left - right);
      player.sendMessage(
        tiers.length === 1
          ? `A tier ${tiers[0]} relic you had chosen is no longer available. Open Relics to pick another.`
          : `Some relics you had chosen are no longer available (tiers ${tiers.join(", ")}). Open Relics to pick replacements.`,
      );
    }
  }
  enforceSkillLevels(player);
  requestDiaryCompletion(player);
  sendLockState(player);
  player.sendMessage("Level-Up World: use ::levelup to view your progression and available choices.");
}

function canGainExperience(event) {
  if (!active()) return;
  const index = Rules.skillIndexByName(event.skill.getName());
  if (index === null || !skills(event.player).includes(index)) {
    event.allow = false;
    return;
  }
  event.multiplier *= Rules.xpMultiplier(skills(event.player).length);
}

/** Level-Up treats death as part of play, so staff ranks must not make a character invulnerable. */
function developerProtection(request) {
  if (active() && request?.player) request.protected = false;
}

/** The Skills tab overlay reads the locked component ids from one client dataset. */
function sendLockState(player) {
  if (!player?.getPacketSender) return;
  const isActive = active();
  let locked = [];
  if (isActive) {
    const unlocked = new Set(skills(player));
    locked = Rules.SKILLS
      .filter(({ index }) => !unlocked.has(index))
      .map(({ index }) => Rules.statChild(index))
      .filter((child) => Number.isInteger(child));
  }
  player.getPacketSender().sendContentData("server", [{
    key: "levelUpLockedSkills",
    active: isActive,
    rows: isActive ? locked : [],
  }]);
}

function pendingMilestoneFrom(attributes, count, kind) {
  const milestones = kind === "region" ? Rules.REGION_MILESTONES : Rules.RELIC_MILESTONES;
  const claims = integers(attributes?.[kind === "region" ? ATTR.regionClaims : ATTR.relicClaims]);
  const reached = Rules.reachedMilestones(milestones, count);
  return claims.length < reached.length ? reached[claims.length] : null;
}

function pendingMilestone(player, kind) {
  if (kind === "relic") return pendingRelicSelection(player)?.milestone ?? null;
  const attributes = {
    [ATTR.regionClaims]: player.getAttribute(ATTR.regionClaims),
    [ATTR.relicClaims]: player.getAttribute(ATTR.relicClaims),
  };
  return pendingMilestoneFrom(attributes, skills(player).length, kind);
}

function markClaimed(player, kind, milestone) {
  const key = kind === "region" ? ATTR.regionClaims : ATTR.relicClaims;
  player.setAttribute(key, [...integers(player.getAttribute(key)), milestone].sort((left, right) => left - right));
}

/** The platform can carry only one pending reward per kind. Do not outrun that shape. */
function milestonesCanAdvance(player, nextCount) {
  for (const kind of ["region", "relic"]) {
    const milestones = kind === "region" ? Rules.REGION_MILESTONES : Rules.RELIC_MILESTONES;
    const claims = integers(player.getAttribute(kind === "region" ? ATTR.regionClaims : ATTR.relicClaims));
    if (Rules.reachedMilestones(milestones, nextCount).length - claims.length > 1) return false;
  }
  return true;
}

function findSkill(text) {
  const index = Rules.skillIndexByName(text);
  return index === null ? null : { canonical: Rules.skill(index), runtime: runtimeSkill(index) };
}

function unlockSkill(player, text) {
  const found = findSkill(text);
  if (!found?.runtime) return player.sendMessage(`Unknown skill '${text}'. Use its full skill name.`), true;
  const unlocked = skills(player);
  const index = found.canonical.index;
  if (unlocked.includes(index)) return player.sendMessage(`${found.canonical.name} is already unlocked.`), true;
  if (!Rules.eligible(unlocked, levels(player))) {
    return player.sendMessage(`Every unlocked skill must be level ${Rules.requirement(unlocked.length)} before the next unlock.`), true;
  }
  if (!milestonesCanAdvance(player, unlocked.length + 1)) {
    return player.sendMessage("Choose your pending region or relic reward before passing another milestone."), true;
  }
  const next = Rules.normaliseSkills([...unlocked, index]);
  player.setAttribute(ATTR.skills, next);
  const manager = player.getSkillManager();
  const startingLevel = Rules.startingLevel(index);
  manager.setSkillLocked(found.runtime, false);
  manager.setExperiences(found.runtime, api.getSkillManager().getExperienceForLevel(startingLevel), false);
  manager.setMaxLevels(found.runtime, startingLevel, false);
  manager.setCurrentLevels(found.runtime, startingLevel, true);
  const reward = Rules.rewardAt(next.length);
  player.sendMessage(`${found.canonical.name} unlocked. Your XP tier is now ${Rules.xpMultiplier(next.length)}x.`);
  if (reward.region) player.sendMessage("A new region is available! Open the Level-Up journal's Areas screen to choose it.");
  if (reward.relic) player.sendMessage("A new relic is available! Open the Level-Up journal's Relics screen to choose it.");
  sendLockState(player);
  api.emitCustomEvent("level-up:skill-unlocked", { player, skill: index, count: next.length });
  return true;
}

function unlockRegion(player, text) {
  const milestone = pendingMilestone(player, "region");
  if (milestone === null) return player.sendMessage("You do not have an unclaimed region milestone."), true;
  const chosen = Rules.regionByText(text);
  if (!chosen || chosen.starting) {
    return player.sendMessage(
      "Choose an eligible region by id or full name (Karamja, Asgarnia, Kandarin, Morytania, Kharidian Desert, Tirannwn, Fremennik, Wilderness, Kourend or Varlamore).",
    ), true;
  }
  if (regions(player).some((region) => region.id === chosen.id)) {
    return player.sendMessage(`${chosen.name} is already unlocked.`), true;
  }
  player.setAttribute(ATTR.regions, [...regions(player).map((region) => region.id), chosen.id]);
  markClaimed(player, "region", milestone);
  player.sendMessage(`${chosen.name} unlocked for the ${milestone}-skill milestone.`);
  api.emitCustomEvent("level-up:region-unlocked", { player, region: chosen.id, area: chosen.area, milestone });
  return true;
}

function unlockRelic(player, text) {
  sanitizeRemovedRelics(player);
  const selection = pendingRelicSelection(player);
  if (selection === null) return player.sendMessage("You do not have an unclaimed relic milestone."), true;
  const slot = Number(text);
  if (!Number.isInteger(slot) || slot < 1 || slot > 3) return player.sendMessage("Choose relic slot 1, 2 or 3."), true;
  const { milestone, tier, reclaim } = selection;
  const Common = require("./leaguerelics/Common.LeagueRelics");
  const relic = Common.relic(Rules.LEAGUE_STYLE_TYPE, tier, slot);
  if (!relic) return player.sendMessage("That relic choice is unavailable."), true;
  const id = Rules.slug(relic.name);
  if (!REGION_ID.test(id)) return player.sendMessage("That relic has no platform-safe id."), true;
  const current = player.getAttribute(ATTR.leagueRelics);
  const chosen = { ...(current && typeof current === "object" && !Array.isArray(current) ? current : {}) };
  for (const [rawTier, rawSlot] of Object.entries(chosen)) {
    if (Number(rawTier) === tier) continue;
    const other = Common.relic(Rules.LEAGUE_STYLE_TYPE, Number(rawTier), Number(rawSlot));
    if (other && Rules.slug(other.name) === id) {
      return player.sendMessage(`${relic.name} is already unlocked.`), true;
    }
  }
  chosen[tier] = slot;
  player.setAttribute(ATTR.leagueRelics, chosen);
  player.setAttribute(
    ATTR.relics,
    relicsFromChosen(chosen, Math.max(integers(player.getAttribute(ATTR.relicClaims)).length, tier + 1, 8)),
  );
  if (!reclaim) markClaimed(player, "relic", milestone);
  try {
    require("./leaguerelics/Unlock.LeagueRelics").grant?.(player, relic);
  } catch {
    // The effect is still active; a full bank/inventory must not discard the platform reward.
  }
  player.sendMessage(
    reclaim
      ? `${relic.name} unlocked (replacement for the removed tier ${tier + 1} relic).`
      : `${relic.name} unlocked for the ${milestone}-skill milestone.`,
  );
  api.emitCustomEvent("league:relic-unlocked", {
    player, league: Rules.LEAGUE_STYLE_TYPE, tier, slot, relic: relic.key, levelUp: true, reclaim: reclaim === true,
  });
  return true;
}

function progressFrom(attributes, unlockedValue, currentLevels, relicValue) {
  const unlocked = Rules.normaliseSkills(unlockedValue);
  const required = Rules.requirement(unlocked.length);
  const levelByIndex = Object.fromEntries(Rules.SKILLS.map(({ index }) => [index, Number(currentLevels[index]) || 0]));
  const regionList = claimedRegions(attributes);
  const pendingRelic = pendingRelicSelectionFrom(attributes, unlocked.length);
  return {
    schemaVersion: 1,
    unlockedSkills: unlocked.map((index) => ({
      index,
      name: Rules.skill(index).name,
      level: Math.max(1, Math.min(99, levelByIndex[index] || 1)),
      required,
    })),
    unlockedCount: unlocked.length,
    requiredLevel: required,
    nextSkillEligible: Rules.eligible(unlocked, levelByIndex),
    xpMultiplier: Rules.xpMultiplier(unlocked.length),
    nextRegionMilestone: Rules.nextRegionMilestone(unlocked.length),
    nextRelicMilestone: Rules.nextRelicMilestone(unlocked.length),
    pendingRegionMilestone: pendingMilestoneFrom(attributes, unlocked.length, "region"),
    pendingRelicMilestone: pendingRelic?.milestone ?? null,
    pendingRelicTier: pendingRelic?.tier ?? null,
    regions: regionList.map(({ id, name }) => ({ id, name })),
    relics: claimedRelics({ ...attributes, [ATTR.relics]: relicValue }),
  };
}

function progress(player) {
  sanitizeRemovedRelics(player);
  return progressFrom({
    [ATTR.regions]: player.getAttribute(ATTR.regions),
    [ATTR.regionClaims]: player.getAttribute(ATTR.regionClaims),
    [ATTR.relicClaims]: player.getAttribute(ATTR.relicClaims),
    [ATTR.leagueRelics]: player.getAttribute(ATTR.leagueRelics),
  }, skills(player), levels(player), relics(player));
}

/** A deliberately narrow, JSON-safe view of Level-Up state from an offline save. */
function summaryFromSave(save) {
  if (!active() || !save) return undefined;
  const attributes = save.attributes && typeof save.attributes === "object" && !Array.isArray(save.attributes)
    ? save.attributes
    : {};
  const skillValues = api?.core?.Skill?.values?.() ?? [];
  const rawLevels = save.getSkills?.()?.maxLevel ?? [];
  return progressFrom(attributes, attributes[ATTR.skills], levelsFromRuntime(skillValues, rawLevels), attributes[ATTR.relics]);
}

/**
 * Whether the platform owns this world's saves. It accepts Level-Up progress that only grows
 * (PaeScape_Realms shared/level-up.ts): a save that removes an accepted region or relic, or that
 * leaves an earlier milestone unclaimed, is refused with HTTP 400. A refused save also cancels
 * graceful shutdown, so writing a reset here strands the character and blocks every restart (#82).
 */
function platformStoresSaves() {
  try {
    return require("../persistence/PaeScapePersistenceMode").isHostedPersistence();
  } catch {
    return false;
  }
}

const PLATFORM_RESET_REFUSED =
  "This world saves to the PaeScape platform, which only accepts Level-Up progress that grows. " +
  "Clearing accepted areas or relics would make every later save fail validation and block shutdown " +
  "(#82), so nothing was reset. Use a local world to test a different build.";

/**
 * Developer (`::resetrelics`): clear every Level-Up relic pick and claim so earned
 * milestones can be chosen again. Relic items already granted stay where they are.
 */
function resetRelics(player) {
  if (!active()) return player.sendMessage("This world is not running Level-Up."), true;
  // A claim is the accepted milestone, even if its relic list is momentarily unreadable.
  if (platformStoresSaves() &&
      (relics(player).length || integers(player.getAttribute(ATTR.relicClaims)).length)) {
    return player.sendMessage(PLATFORM_RESET_REFUSED), true;
  }
  player.setAttribute(ATTR.relics, []);
  player.setAttribute(ATTR.relicClaims, []);
  player.setAttribute(ATTR.leagueRelics, {});
  api.emitCustomEvent("league:relics-reset", { player, league: Rules.LEAGUE_STYLE_TYPE });
  const pending = pendingMilestone(player, "relic");
  player.sendMessage(
    pending == null
      ? "Your Level-Up relics have been reset."
      : `Your Level-Up relics have been reset. Relic reward pending at ${pending} skills.`,
  );
  return true;
}

/**
 * Developer (`::resetareas`): Misthalin only, every region claim cleared so earned
 * milestones can be chosen again.
 */
function resetAreas(player) {
  if (!active()) return player.sendMessage("This world is not running Level-Up."), true;
  // A claim is the accepted milestone, even if its region list is momentarily shorter.
  if (platformStoresSaves() &&
      (regions(player).length > 1 || integers(player.getAttribute(ATTR.regionClaims)).length)) {
    return player.sendMessage(PLATFORM_RESET_REFUSED), true;
  }
  player.setAttribute(ATTR.regions, ["misthalin"]);
  player.setAttribute(ATTR.regionClaims, []);
  api.emitCustomEvent("level-up:regions-reset", { player });
  const pending = pendingMilestone(player, "region");
  player.sendMessage(
    pending == null
      ? "Your Level-Up areas have been reset to Misthalin."
      : `Your Level-Up areas have been reset to Misthalin. Region reward pending at ${pending} skills.`,
  );
  return true;
}

function masterSkills(player) {
  const unlocked = Rules.SKILLS.map(({ index }) => index);
  const level = 99;
  const experience = api.getSkillManager().getExperienceForLevel(level);
  const manager = player.getSkillManager();
  for (const index of unlocked) {
    const skill = runtimeSkill(index);
    if (!skill) continue;
    manager.setSkillLocked(skill, false);
    manager.setExperiences(skill, experience, false);
    manager.setMaxLevels(skill, level, false);
    manager.setCurrentLevels(skill, level, true);
  }
  player.setAttribute(ATTR.skills, unlocked);
  api.core.WeaponInterfaceManager?.assign?.(player);
  player.getUpdateFlag?.().flag?.(api.core.Flag?.APPEARANCE);
  sendLockState(player);
  player.sendMessage(`Level-Up: all ${unlocked.length} skills unlocked at level ${level}.`);
  return true;
}

/**
 * `::levelup` is open to every player, so its `master` subcommand needs its own rank check. It
 * asks the command permission system about a developer-only command base, so world.json
 * overrides and platform-resolved hosted staff behave as they do for every other command.
 * Fails closed when that system is unavailable.
 */
function mayUseMaster(player) {
  return api.core.PluginManager?.playerHasCommandRights?.(player, MASTER_COMMAND) === true;
}

function command({ player, parts }) {
  if (!active()) return false;
  const action = String(parts[1] ?? "").toLowerCase();
  const value = parts.slice(2).join(" ").trim();
  if (action === "master") {
    if (!mayUseMaster(player)) {
      player.sendMessage("You do not have permission to use this command.");
      return true;
    }
    return masterSkills(player);
  }
  if (action === "skill" && value) return unlockSkill(player, value);
  if (action === "region" && value) return unlockRegion(player, value);
  if (action === "relic" && value) return unlockRelic(player, value);
  const state = progress(player);
  player.sendMessage(`Level-Up: ${state.unlockedCount}/24 skills, ${state.xpMultiplier}x XP, requirement ${state.requiredLevel}.`);
  player.sendMessage(`Regions: ${state.regions.map((region) => region.name).join(", ")}. Relics chosen: ${state.relics.length}.`);
  if (state.pendingRegionMilestone) player.sendMessage(`Region reward pending at ${state.pendingRegionMilestone} skills.`);
  if (state.pendingRelicMilestone) player.sendMessage(`Relic reward pending at ${state.pendingRelicMilestone} skills.`);
  player.sendMessage(
    `Choices: ::levelup skill <name> | ::levelup region <id/name> | ::levelup relic <1-3>${mayUseMaster(player) ? " | ::levelup master" : ""}.`,
  );
  return true;
}

function answerProgress(query) {
  if (!active() || !query?.player) return;
  query.active = true;
  query.progress = progress(query.player);
}

function answerAreaProfile(query) {
  if (!active() || !query?.player) return;
  query.active = true;
  query.unlocked = regions(query.player).map((region) => region.area);
}

function answerRelicProfile(query) {
  if (!query?.player || (templateId !== "level_up" && templateId !== "paescape")) return;
  query.league = Rules.LEAGUE_STYLE_TYPE;
  if (templateId === "level_up") query.active = true;
}

/** Approved PaeScape content can grant a catalog relic without enabling seasonal league rules. */
function grantPaescapeRelic(request) {
  if (templateId !== "paescape" || !request?.player) return;
  const tier = Number(request.tier);
  const slot = Number(request.slot);
  if (!Number.isInteger(tier) || tier < 0 || tier >= 8 || !Number.isInteger(slot) || slot < 1 || slot > 3) return;
  const Common = require("./leaguerelics/Common.LeagueRelics");
  const relic = Common.relic(Rules.LEAGUE_STYLE_TYPE, tier, slot);
  if (!relic) return;
  const chosen = request.player.getAttribute(ATTR.leagueRelics);
  const current = chosen && typeof chosen === "object" && !Array.isArray(chosen) ? chosen : {};
  if (current[tier] !== undefined) return;
  request.player.setAttribute(ATTR.leagueRelics, { ...current, [tier]: slot });
  request.granted = true;
  api.emitCustomEvent("league:relic-unlocked", { player: request.player, league: Rules.LEAGUE_STYLE_TYPE, tier, slot, relic: relic.key, paescape: true });
}

/** A Level-Up world has the Leagues Tutor at Lumbridge, as a league world does. */
function spawnLeaguesTutor() {
  if (!active()) return;
  const id = api.core.CacheDefinitions?.getNpcId?.("league_tutor_league");
  if (!Number.isInteger(id)) return;
  if ([...api.core.World.getNpcs()].some((npc) => npc.getId?.() === id)) return;
  api.spawnNpc({ id, x: 3226, y: 3215, z: 0, wanderRadius: 0 });
}
module.exports = {
  name: "TemplateWorlds",
  description: "Authoritative runtime rules selected by the PaeScape platform world-template contract.",
  register(pluginApi) {
    api = pluginApi;
    // These are created by initialise() on the character's first login, not defaults:
    // pre-seeding [Hitpoints] makes a new character look like one with saved progress.
    for (const key of [ATTR.skills, ATTR.regions, ATTR.relics, ATTR.regionClaims, ATTR.relicClaims, ATTR.leagueRelics]) {
      api.persistAttribute(key);
    }
    configurePackaged(api.getPluginConfig("template:id", ""), api.getPluginConfig("template:contract", null));
    api.onCustomEvent("paescape:world-config", configureHosted);
    api.onCustomEvent("wealth:enabled", wealthPolicy);
    api.onCustomEvent("diary:rewards-unrestricted", diaryRewardPolicy);
    api.onCustomEvent("level-up:progress", answerProgress);
    api.onCustomEvent("level-up:area-profile", answerAreaProfile);
    api.onCustomEvent("level-up:relic-profile", answerRelicProfile);
    api.onCustomEvent("paescape:grant-relic", grantPaescapeRelic);
    api.onPlayerLogin(initialise);
    api.onServerStartup?.(spawnLeaguesTutor);
    api.onCanGainExperience(canGainExperience);
    api.onCustomEvent("combat:developer-protection", developerProtection);
    api.registerCommand("levelup", command, api.core.PlayerRights.NONE, "View Level-Up progression or choose a skill, region or relic");
    api.registerCommand(MASTER_COMMAND, ({ player }) => (active() ? masterSkills(player) : false), api.core.PlayerRights.DEVELOPER, "Developer: unlock every Level-Up skill at level 99 (also ::levelup master)");
    api.registerCommand("resetrelics", ({ player }) => resetRelics(player), api.core.PlayerRights.DEVELOPER, "Clear every Level-Up relic pick so earned milestones can be chosen again");
    api.registerCommand("resetareas", ({ player }) => resetAreas(player), api.core.PlayerRights.DEVELOPER, "Reset Level-Up areas to Misthalin so earned region milestones can be chosen again");
    require("./levelup/Interface.LevelUpWorld").attach(api);
  },
  progress,
  unlockSkill,
  unlockRegion,
  unlockRelic,
  resetRelics,
  resetAreas,
  isActive: active,
  sendLockState,
  summaryFromSave,
  sanitizeRemovedRelics,
  pendingRelicSelection,
  _test: {
    configure: configurePackaged,
    configureHosted,
    active,
    progress,
    summaryFromSave,
    pendingMilestone,
    pendingRelicSelection,
    sanitizeRemovedRelics,
    enforceSkillLevels,
    spawnLeaguesTutor,
    resetRelics,
    resetAreas,
    platformStoresSaves,
    progressFrom,
    ATTR,
  },
};
