/**
 * The Lost Tribe's deep hole when Quests is off.
 *
 * The Dorgesh-Kaan route past the Lumbridge cellar is object 6912 at 3224,9601. The quest
 * module owns its click handler and re-sends varbit 538 on login; QuestAutoComplete only loads
 * the definition, so on a Quests-off world the hole is scenery. Every quest counts complete
 * here, so the post-quest crossing is always live.
 */
const HOLE_ID = 6912; // ObjectIdentifiers.HOLE_9
const DEEP_HOLE = { x: 3224, y: 9601, z: 0 };

let core;

function position(value) {
  if (!value) return null;
  return {
    x: value.getX?.() ?? value.x,
    y: value.getY?.() ?? value.y,
    z: value.getZ?.() ?? value.z ?? 0,
  };
}

function stepThrough(event) {
  if (event.handled || !event.player) return false;
  const id = event.objectId ?? event.object?.getId?.();
  const at = position(event.location ?? event.object?.getLocation?.());
  if (id !== HOLE_ID || !at || at.x !== DEEP_HOLE.x || at.y !== DEEP_HOLE.y || at.z !== DEEP_HOLE.z) return false;
  const current = event.player.getLocation();
  const y = current.getY() <= DEEP_HOLE.y ? DEEP_HOLE.y + 2 : DEEP_HOLE.y - 2;
  event.player.moveTo(new core.Location(DEEP_HOLE.x, y, current.getZ()));
  return true;
}

module.exports = function attachLostTribeQuests(pluginApi) {
  core = pluginApi.core;
  pluginApi.onObjectInteraction((event) => {
    if (!event.handled && stepThrough(event)) event.handled = true;
  });
};

module.exports.stepThrough = stepThrough;
module.exports.HOLE_ID = HOLE_ID;
module.exports.DEEP_HOLE = DEEP_HOLE;
