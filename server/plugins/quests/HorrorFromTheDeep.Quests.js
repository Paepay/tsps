/**
 * The Rellika lighthouse front door when Quests is off.
 *
 * QuestAutoComplete completes Horror from the Deep, but the quest module's object hooks are
 * registered through a definition-only proxy, so its doorway handler never exists. The cache
 * Doorway (4577) at 2509,3636 stays a wall; cross its threshold for this player as the quest
 * handler does once the quest is done (issue 234).
 */
const DOORWAY_6 = 4577;
const DOOR_TILE = { x: 2509, y: 3636, z: 0 };

let api;

function openDoor(event) {
  const { player, objectId, location } = event;
  if (objectId !== DOORWAY_6) return;
  const from = player.getLocation();
  if (location?.x !== DOOR_TILE.x || location?.y !== DOOR_TILE.y || location?.z !== DOOR_TILE.z
    || from.getX() !== DOOR_TILE.x || from.getZ() !== DOOR_TILE.z
    || (from.getY() !== DOOR_TILE.y - 1 && from.getY() !== DOOR_TILE.y)) return;
  event.handled = true;
  // The cache Walk-through doorway remains a wall, so cross its threshold for this player
  // without changing the shared clipping or other players' gates.
  player.moveTo(new api.core.Location(DOOR_TILE.x,
    from.getY() < DOOR_TILE.y ? DOOR_TILE.y : DOOR_TILE.y - 1, DOOR_TILE.z));
}

module.exports = {
  name: "HorrorFromTheDeepDoor",
  description: "Opens the Rellika lighthouse front door on a Quests-off world.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    pluginApi.onObjectInteraction(openDoor);
  },
  _test: { openDoor, DOORWAY_6, DOOR_TILE },
};
