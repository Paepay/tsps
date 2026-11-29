/**
 * Ruinous Powers (https://oldschool.runescape.wiki/w/Ruinous_Powers), Trailblazer Reloaded's
 * tier 6 relic: it grants the Ruinous powers item, whose Change Prayerbook option alternates the
 * prayer tab between the standard book and the Ruinous one (varbit 14826). The prayers themselves
 * live in core (PrayerHandler.RUINOUS_*), so they drain, persist and apply their combat numbers
 * like any other prayer; this unit owns only the item and the login redraw.
 *
 * The item is untradeable and only the relic grants it, but a dev spawn or a relic reset can leave
 * one behind, so the Change Prayerbook option still checks that the relic is held.
 */
const Common = require("./Common.LeagueRelics");

let api;
let core;
let effect;

function text(key) {
  return effect.messages[key].text;
}

/** The character still holds Ruinous Powers (also true for a world catalog that places it elsewhere). */
function holdsRelic(player) {
  return Common.effectActive(player, effect) || Common.hasRelic(player, effect.key, effect.league);
}

function changePrayerbook({ player }) {
  if (!holdsRelic(player)) {
    player.sendMessage(text("notRelic"));
    return true;
  }
  const PrayerHandler = core.PrayerHandler;
  const toRuinous = !PrayerHandler.isRuinousBook(player);
  PrayerHandler.setBook(player, toRuinous ? PrayerHandler.BOOK_RUINOUS : PrayerHandler.BOOK_STANDARD);
  player.sendMessage(text(toRuinous ? "changedToRuinous" : "changedToStandard"));
  return true;
}

/** A login redraws the tab; a book whose relic is gone falls back to the standard one. */
function login({ player }) {
  if (!player) return;
  const PrayerHandler = core.PrayerHandler;
  if (PrayerHandler.isRuinousBook(player) && !holdsRelic(player)) PrayerHandler.setBook(player, PrayerHandler.BOOK_STANDARD);
  else PrayerHandler.syncBook(player);
}

/** A relic reset takes the book back to standard when Ruinous Powers is no longer held. */
function relicsReset({ player }) {
  if (player && !holdsRelic(player)) core.PrayerHandler.setBook(player, core.PrayerHandler.BOOK_STANDARD);
}

/** Cumulative Umbra/Glacies drain per target, so the 15%-of-base cap holds across hits. */
const vowDrain = new WeakMap();

function prayerHandlerOf(player) {
  return core.PrayerHandler;
}

function has(player, prayer) {
  return core.PrayerHandler.isActivated(player, prayer);
}

function skillOf(target) {
  if (target?.isPlayer?.()) return target.getAsPlayer().getSkillManager();
  if (target?.isNpc?.()) return target.getAsNpc();
  return null;
}

function baseLevel(target, skill) {
  return target?.isNpc?.() ? target.getAsNpc().getMaxLevel(skill) : skillOf(target)?.getMaxLevel(skill) ?? 0;
}

/** 5% of the damage, with the total against one target capped at 15% of its base level. */
function drainVow(attacker, target, skill, damage) {
  const skills = skillOf(target);
  if (!skills || !(damage > 0)) return;
  const cap = Math.floor(baseLevel(target, skill) * 0.15);
  let state = vowDrain.get(target);
  if (!state) vowDrain.set(target, (state = { [skill]: 0 }));
  const already = Number(state[skill]) || 0;
  const amount = Math.max(0, Math.min(Math.floor(damage * 0.05), cap - already));
  if (amount <= 0) return;
  state[skill] = already + amount;
  const current = skills.getCurrentLevel(skill);
  skills.setCurrentLevels(skill, Math.max(0, current - amount));
}

function onHitResolved({ attacker, target, hit }) {
  if (!attacker?.isPlayer?.() || !target) return;
  const player = attacker.getAsPlayer();
  const damage = Number(hit?.getTotalDamage?.() ?? 0);
  if (!(damage > 0)) return;
  if (has(player, core.PrayerHandler.RUINOUS_UMBRA_VOW)) drainVow(player, target, core.Skill.DEFENCE, damage);
  if (has(player, core.PrayerHandler.RUINOUS_GLACIES_VOW) && target.isNpc?.()) drainVow(player, target, core.Skill.MAGIC, damage);
  if (has(player, core.PrayerHandler.RUINOUS_PURGE)) {
    const drain = Math.floor(damage / 3);
    if (drain > 0) {
      player.getSkillManager().decreaseCurrentLevel(core.Skill.PRAYER, drain, 0);
      if (target.isPlayer?.()) target.getAsPlayer().getSkillManager().decreaseCurrentLevel(core.Skill.PRAYER, drain, 0);
    }
  }
}

/** Cruor's Vow: the killing blow heals 3 and drains 3 Prayer (Wiki). */
function npcDied({ lastDamager }) {
  const player = lastDamager?.isPlayer?.() ? lastDamager.getAsPlayer() : null;
  if (!player || !has(player, core.PrayerHandler.RUINOUS_CRUOR_VOW)) return;
  const skills = player.getSkillManager();
  skills.increaseCurrentLevel(core.Skill.HITPOINTS, 3, skills.getMaxLevel(core.Skill.HITPOINTS));
  skills.decreaseCurrentLevel(core.Skill.PRAYER, 3, 0);
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  effect = Common.data.effects.ruinousPowers;
  api.persistAttribute(core.PrayerHandler.BOOK_ATTRIBUTE, core.PrayerHandler.BOOK_STANDARD);
  api.onItemAction(effect.item, { [effect.options.change]: changePrayerbook });
  api.onPlayerLogin(login);
  api.onCustomEvent("league:relics-reset", relicsReset);
  api.onCombatHitResolved(onHitResolved);
  api.onNpcDeath(npcDied);
  module.exports.vowDrain = vowDrain;
};