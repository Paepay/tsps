/**
 * The Dark relic from the Chambers of Xeric reward chest (Wiki: Dark relic). Commune opens the
 * shared xpreward interface (plugins/interface/XpReward.plugin.js); the chosen skill gains 150
 * experience a level if the raid trains it and 50 a level otherwise, and the relic is used up.
 * A skill the world refuses to advance (Level-Up's locked skills) leaves the relic in the pack.
 */
const DARK_RELIC = 21027;

let pluginApi;
let RAID_SKILLS = new Set();
const pending = new WeakMap();

function initialize({ Skill }) {
  RAID_SKILLS = new Set([
    Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.HITPOINTS, Skill.RANGED, Skill.MAGIC,
    Skill.PRAYER, Skill.MINING, Skill.WOODCUTTING, Skill.HERBLORE, Skill.FARMING, Skill.HUNTER,
    Skill.COOKING, Skill.FISHING, Skill.THIEVING, Skill.FIREMAKING, Skill.AGILITY,
  ]);
}

function commune(event) {
  const { player, item, itemId, slot } = event;
  if (itemId !== DARK_RELIC) return false;
  if (player.getInventory().get(slot) !== item) return true;
  const request = { item, slot };
  pending.set(player, request);
  pluginApi.emitCustomEvent("xpreward:open", {
    player,
    onConfirm: (skill, name) => grant(request, player, skill, name),
  });
  return true;
}

/** The message box text, or null when the relic is kept. */
function grant(request, player, skill, name = skill.getName()) {
  if (pending.get(player) !== request) return null;
  pending.delete(player);
  const inventory = player.getInventory();
  if (inventory.get(request.slot) !== request.item) return null;
  const manager = player.getSkillManager();
  const level = manager.getMaxLevel(skill);
  const experience = (RAID_SKILLS.has(skill) ? 150 : 50) * level;
  const before = manager.getExperience(skill);
  manager.addExperience(skill, experience, true);
  if (manager.getExperience(skill) === before) {
    player.sendMessage("You cannot gain experience in that skill right now.");
    return null;
  }
  inventory.deleteAtSlot(request.slot, 1);
  return `You harness the power within the artefact and gain ${experience.toLocaleString("en-GB")} ${name} experience... but at what cost?`;
}

function attach(api) {
  pluginApi = api;
  api.onServerStartup(() => initialize(api.core));
  api.onItemAction("Dark relic", { Commune: commune });
}

module.exports = attach;
Object.assign(module.exports, { commune, grant, initialize });
