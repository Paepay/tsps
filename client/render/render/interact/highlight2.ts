import Denque from "denque";
import { mat4, vec2, vec3, vec4 } from "gl-matrix";
import { button, folder } from "leva";
import { Schema } from "leva/dist/declarations/src/types";
import {
    DrawCall,
    Framebuffer,
    App as PicoApp,
    PicoGL,
    Program,
    Renderbuffer,
    Texture,
    Timer,
    UniformBuffer,
    VertexArray,
    VertexBuffer,
} from "picogl";

import {
    getClientCycle,
    getCurrentTick,
    getServerTickPhaseNow,
    isServerConnected,
    sendEmote,
    sendInteractFollow,
    sendInteractStop,
    subscribeTick,
} from "../../../network/ServerConnection";
import { sendLogin } from "../../../network/ServerConnection";
import { flushPackets } from "../../../network/packet";
import { createTextureArray } from "../../../picogl/PicoTexture";
import { RS_TO_RADIANS } from "../../../rs/MathConstants";
import { CollisionFlag } from "../../../common/CollisionFlag";
import {
    getWorldLocChanges,
    getWorldLocSpawns,
    getWorldTerrainOverrides,
} from "../../../common/gamemode/GamemodeContentStore";
import { OsrsMenuEntry } from "../../../rs/MenuEntry";
import { MenuTargetType } from "../../../rs/MenuEntry";
import type { OverlayFloorType } from "../../../rs/config/floortype/OverlayFloorType";
import { LocModelLoader } from "../../../rs/config/loctype/LocModelLoader";
import { LocModelType } from "../../../rs/config/loctype/LocModelType";
import { NpcModelLoader } from "../../../rs/config/npctype/NpcModelLoader";
import { NpcDrawPriority, NpcType } from "../../../rs/config/npctype/NpcType";
import { PlayerAppearance } from "../../../rs/config/player/PlayerAppearance";
import { PlayerModelLoader } from "../../../rs/config/player/PlayerModelLoader";
import { decodeInteractionIndex } from "../../../rs/interaction/InteractionIndex";
import { getMapIndexFromTile, getMapPlaneId, getMapSquareId } from "../../../rs/map/MapFileIndex";
import { Model } from "../../../rs/model/Model";
import { ModelData } from "../../../rs/model/ModelData";
import { Scene } from "../../../rs/scene/Scene";
import { getUiScale } from "../../../ui/UiScale";
import { ClickCrossOverlay } from "../../../ui/devoverlay/ClickCrossOverlay";
import { GroundItemOverlay } from "../../../ui/devoverlay/GroundItemOverlay";
import { HealthBarOverlay } from "../../../ui/devoverlay/HealthBarOverlay";
import { HitsplatOverlay } from "../../../ui/devoverlay/HitsplatOverlay";
import {
    InteractHighlightDrawTarget,
    InteractHighlightOverlay,
} from "../../../ui/devoverlay/InteractHighlightOverlay";
import { LoadingMessageOverlay } from "../../../ui/devoverlay/LoadingMessageOverlay";
import { LoginOverlay } from "../../../ui/devoverlay/LoginOverlay";
import { OverheadPrayerOverlay } from "../../../ui/devoverlay/OverheadPrayerOverlay";
import { OverheadTextOverlay } from "../../../ui/devoverlay/OverheadTextOverlay";
import {
    HealthBarEntry,
    HitsplatEntry,
    OverheadPrayerEntry,
    OverheadTextEntry,
    type OverlayUpdateArgs,
    RenderPhase,
} from "../../../ui/devoverlay/Overlay";
import { OverlayManager } from "../../../ui/devoverlay/OverlayManager";
import type { TileMarkerOverlay } from "../../../ui/devoverlay/TileMarkerOverlay";
import { TileTextOverlay } from "../../../ui/devoverlay/TileTextOverlay";
import { WidgetsOverlay } from "../../../ui/devoverlay/WidgetsOverlay";
import { MENU_ACTION_DEPRIORITIZE_OFFSET, MenuAction, menuAction } from "../../../ui/menu/MenuAction";
import { worldEntriesToSimple } from "../../../ui/menu/MenuBridge";
import type { MenuClickContext, SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import { chooseDefaultMenuEntry, shouldLeftClickOpenMenu } from "../../../ui/menu/MenuEngine";
import { MenuOpcode } from "../../../ui/menu/MenuState";
import { Model2DRenderer } from "../../../ui/model/Model2DRenderer";
import {
    canTargetGroundItem,
    canTargetNpc,
    canTargetObject,
    canTargetPlayer,
} from "../../../widgets/WidgetFlags";
import { WidgetLoader } from "../../../widgets/WidgetLoader";
import { WidgetManager } from "../../../widgets/WidgetManager";
import { layoutWidgets } from "../../../widgets/layout/WidgetLayout";
import { collectWidgetsAtPoint } from "../../../widgets/menu/utils";
import {
    getCanvasCssSize,
    isIos,
    isMobileMode,
    isTouchDevice,
    isWebGL2Supported,
} from "../../../common/utils/DeviceUtil";
import { clamp } from "../../../common/utils/MathUtil";
import { ClientState } from "../../../game/ClientState";
import { GameRenderer } from "../../../game/GameRenderer";
import type { HitsplatEventPayload } from "../../../game/GameRenderer";
import { OsrsRendererType, WEBGL } from "../../../game/GameRenderers";
import { ClickMode, getMousePos } from "../../../game/InputManager";
import { OsrsClient } from "../../../game/OsrsClient";
import { ActorAnimationClip } from "../../../game/actor/ActorAnimation";
import {
    ActorHealthBarsState,
    ActorHitsplatState,
    HealthBarBarState,
    HealthBarDefinitionState,
    HealthBarUpdateState,
    MAX_HITSPLAT_SLOTS,
    createActorHealthBarsState,
    createActorHitsplatState,
} from "../../../game/actor/ActorOverlayState";
import type { ClientGroundItemStack, GroundItemOverlayEntry } from "../../../game/data/ground/GroundItemStore";
import { NpcEcs } from "../../../game/ecs/NpcEcs";
import type { PlayerAnimKey } from "../../../game/ecs/PlayerEcs";
import { GameState, LoginIndex } from "../../../game/login";
import { Ray, rayIntersectsBox } from "../../../game/math/Raycast";
import { isMouseInUIRegion as checkMouseInUIRegion } from "../../../game/menu/WorldMenuBuilder";
import {
    advanceAnimation,
    computeMovementOrientation,
    computeMovementStep,
    interpolateRotation,
    parseInteractionTarget,
} from "../../../game/movement/NpcClientTick";
import type { TileMarkersPluginConfig } from "../../../game/plugins/tilemarkers/types";
import { computeRoofPlaneLimit } from "../../../game/roof/RoofVisibility";
import { sampleActorHeightForWorldTile, sampleBridgeHeightForWorldTile } from "../../../game/scene/BridgeHeightSampler";
import {
    BridgePlaneStrategy,
    resolveBridgePromotedPlane,
    resolveCollisionSamplePlaneForLocal,
    resolveCollisionSamplePlaneForWorldTile,
    resolveGroundItemStackPlane,
    resolveHeightSamplePlaneForLocal,
    resolveInteractionPlaneForLocal,
    resolveInteractionPlaneForWorldTile,
} from "../../../game/scene/PlaneResolver";
import { SceneRaycastHit, SceneRaycaster } from "../../../game/scene/SceneRaycaster";
import {
    TILE_FLAG_BRIDGE,
    getTileRenderFlagAt as lookupTileRenderFlagAt,
} from "../../../game/scene/TileRenderFlags";
import { LoadingRequirement } from "../../../game/state/LoadingTracker";
import type { PlayerSpotAnimationEvent } from "../../../game/sync/PlayerSyncTypes";
import { RAD_TO_RS_UNITS, computeFacingRotation } from "../../../game/utils/rotation";
import { AnimationFrames } from "../../AnimationFrames";
import { ChatheadFactory } from "../../ChatheadFactory";
import { type DrawBackend, createDrawBackend } from "../../DrawBackend";
import { DrawRange, NULL_DRAW_RANGE, newDrawRange } from "../../DrawRange";
import { InteractType } from "../../InteractType";
import { profiler } from "../../PerformanceProfiler";
import { PlayerChatheadFactory } from "../../PlayerChatheadFactory";
import { resolveFogRange } from "../../RenderDistancePolicy";
import { WebGLMapSquare } from "../../WebGLMapSquare";
import { WorldEntityAnimator } from "../../WorldEntityAnimator";
import { SceneBuffer } from "../../buffer/SceneBuffer";
import { getModelFaces, isModelFaceTransparent } from "../../buffer/SceneBuffer";
import { GfxManager } from "../../gfx/GfxManager";
import { GfxRenderer } from "../../gfx/GfxRenderer";
import { buildGroundItemGeometry } from "../../ground/GroundItemMeshBuilder";
import { type MinimapIcon, SdMapData } from "../../loader/SdMapData";
import { SdMapDataLoader } from "../../loader/SdMapDataLoader";
import { SdMapLoaderInput } from "../../loader/SdMapLoaderInput";
import { isDoorLocType } from "../../loc/SceneLocs";
import {
    DynamicNpcAnimLoader,
    DynamicNpcFrameGeometry,
    DynamicNpcSequenceMeta,
} from "../../npc/DynamicNpcAnimLoader";
import { PlayerRenderer } from "../../player/PlayerRenderer";
import { ProjectileManager } from "../../projectiles/ProjectileManager";
import { ProjectileRenderer } from "../../projectiles/ProjectileRenderer";
import {
    FRAME_FXAA_PROGRAM,
    FRAME_PROGRAM,
    createMainProgram,
    createNpcProgram,
    createPlayerProgram,
    createProjectileProgram,
} from "../../shaders/Shaders";
import { KNOWN_WATER_TEXTURE_IDS } from "../../water/WaterTextureIds";
import type { WebGLOsrsRendererHost } from "../hostInterface";
import { RENDER_CONSTANTS, LocHighlightTarget, NpcHighlightTarget } from "../constants";

type LocModelPoints = ReadonlyArray<readonly [number, number, number]>;
type LocModelHighlightParts = ReadonlyArray<LocModelPoints>;
type LocHighlightCacheEntry = { dependencies: readonly unknown[]; parts: LocModelHighlightParts };

// Keep world-space geometry together at the shared hull/outline boundary. Entries are bounded
// per renderer; discarded renderers and the flattened points can be collected independently.
const LOC_HIGHLIGHT_CACHE_LIMIT = 256;
const locHighlightCaches = new WeakMap<WebGLOsrsRendererHost, Map<string, LocHighlightCacheEntry>>();
const flattenedLocParts = new WeakMap<LocModelHighlightParts, LocModelPoints>();

/** The loc's model triangles, all of its models together (a wall corner has two). */
export function buildLocModelHighlightTriangles(host: WebGLOsrsRendererHost,
        target: LocHighlightTarget,
    ): ReadonlyArray<readonly [number, number, number]> | undefined {
        const parts = buildLocModelHighlightParts(host, target);
        if (!parts || parts.length === 0) return undefined;
        if (parts.length === 1) return parts[0];
        let points = flattenedLocParts.get(parts);
        if (!points) {
            points = parts.flat();
            flattenedLocParts.set(parts, points);
        }
        return points;
}

/**
 * Each of the loc's models as the scene draws it: one for most locs, two for a wall corner and a
 * double diagonal wall decoration, wall decorations moved out by their wall's displacement
 * (SceneBuilder.addLoc).
 */
export function buildLocModelHighlightParts(host: WebGLOsrsRendererHost,
        target: LocHighlightTarget,
    ): ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> | undefined {

        const locModelLoader = host.getInteractLocModelLoader();
        if (!locModelLoader) return undefined;

        const sourceType = host.osrsClient.locTypeLoader.load(target.locId | 0);
        let locType = sourceType;
        if (!locType) return undefined;
        let sizeX = Math.max(1, Number(locType.sizeX ?? 1));
        let sizeY = Math.max(1, Number(locType.sizeY ?? 1));
        if (locType.transforms) {
            const transformed = locType.transform(
                host.osrsClient.varManager,
                host.osrsClient.locTypeLoader,
            );
            if (transformed) {
                locType = transformed;
            }
        }

        const rawType =
            typeof target.locModelType === "number" ? (target.locModelType | 0) & 0x3f : undefined;
        const rawRotation =
            typeof target.locRotation === "number" ? (target.locRotation | 0) & 0x3 : undefined;
        if (rawType === undefined || rawRotation === undefined) {
            return undefined;
        }

        const parts = locModelParts(rawType, rawRotation, () => wallDecorDisplacement(host, target));
        const multiple = parts.length > 1;

        // Find the current animation frame from the map's animated loc list.
        // LocAnimated x/y are in RS sub-tile units (localTile * 128 + 64).
        let seqId = locType.seqId ?? -1;
        let seqFrame = 0;
        const locMap = host.getPreferredMapForWorldTile(target.tileX, target.tileY);
        if (locMap) {
            const localTile = host.getMapLocalTile(locMap, target.tileX, target.tileY);
            if (localTile) {
                const rsX = (localTile.x * 128 + 64) | 0;
                const rsY = (localTile.y * 128 + 64) | 0;
                for (const anim of locMap.locsAnimated) {
                    if (
                        anim.id === (target.locId | 0) &&
                        anim.x === rsX &&
                        anim.y === rsY &&
                        anim.level === (target.plane | 0)
                    ) {
                        seqId = anim.seqType?.id ?? -1;
                        seqFrame = seqId === -1 ? -1 : anim.frame | 0;
                        break;
                    }
                }
            }
        }

        if (rawRotation === 1 || rawRotation === 3) {
            const tmp = sizeX;
            sizeX = sizeY;
            sizeY = tmp;
        }
        const baseEntityX = (target.tileX << 7) + (sizeX << 6);
        const baseEntityZ = (target.tileY << 7) + (sizeY << 6);
        // For world entity overlay locs, sample overworld height (plane 0) — the GPU
        // renders at the overlay's source plane height which sits at sea level, not a
        // full UNITS_LEVEL_HEIGHT below.
        const heightMap = host.getPreferredMapForWorldTile(target.tileX, target.tileY);
        const isOverlay = !target.overworldProxy && heightMap && heightMap.interactionPlane >= 0;
        const heightPlane = isOverlay ? 0 : target.plane | 0;
        let baseY = sampleBridgeHeightForWorldTile(
            host.mapManager,
            baseEntityX / 128.0,
            baseEntityZ / 128.0,
            heightPlane,
            BridgePlaneStrategy.RENDER,
        ).height;
        if (isOverlay) {
            baseY += host.getWorldEntityDeckHeight(0, 0) / 128.0;
        }

        const key = `${target.locId},${target.tileX},${target.tileY},${target.plane},${rawType},${rawRotation},${!!target.overworldProxy}`;
        const dependencies: unknown[] = [host.osrsClient.locTypeLoader, sourceType, locType,
            locModelLoader, host.mapManager, locMap, heightMap, seqId, seqFrame, baseY,
            baseEntityX, baseEntityZ, isOverlay,
            ...(locMap?.tileLocIdsByLevel ?? []), ...(locMap?.tileLocTypeRotByLevel ?? []),
        ];
        // Validate wall placement every call: a wall's form can change independently of the
        // decoration. This lookup is cheap compared with animating and extracting every face.
        for (const part of parts) dependencies.push(part.modelType, part.modelRotation, part.dx, part.dz);
        const modelDependencies = () => parts.map((part) => locModelLoader.modelCache?.get(
            locType.types
                ? part.modelRotation + (part.modelType << 3) + (locType.id << 10)
                : part.modelRotation + (locType.id << 10),
        ));
        const currentDependencies = [...dependencies, ...modelDependencies()];
        let cache = locHighlightCaches.get(host);
        const cached = cache?.get(key);
        if (cached && cached.dependencies.length === currentDependencies.length &&
            cached.dependencies.every((value, index) => value === currentDependencies[index])) {
            cache!.delete(key);
            cache!.set(key, cached);
            return cached.parts;
        }

        const out: ReadonlyArray<readonly [number, number, number]>[] = [];
        for (const part of parts) {
            let model = locModelLoader.getModelAnimated(
                locType,
                part.modelType as LocModelType,
                part.modelRotation,
                seqId,
                seqFrame,
            );

            // Invisible interaction volumes (all faces fully transparent) use a
            // visual proxy loc at the same tile for the highlight outline.
            if (!multiple && model && host.hasNoVisibleFaces(model)) {
                const proxy = host.findVisualProxyModel(
                    locModelLoader,
                    target,
                    part.modelType,
                    part.modelRotation,
                );
                if (proxy) {
                    model = proxy;
                    target.overworldProxy = true;
                }
            }

            if (!model || !model.verticesX || !model.verticesY || !model.verticesZ) continue;
            const m = model;
            const entityX = baseEntityX + part.dx;
            const entityZ = baseEntityZ + part.dz;
            const points = host.buildModelTrianglePoints(m, (i) => ({
                x: (entityX + m.verticesX[i]) / 128.0,
                y: baseY + m.verticesY[i] / 128.0,
                z: (entityZ + m.verticesZ[i]) / 128.0,
            }));
            if (points && points.length >= 3) out.push(points);
        }
        // getModelAnimated can temporarily return a base pose while animation assets load.
        // Never freeze that fallback (or a partially loaded multi-model loc) into the cache.
        let animationReady = seqId < 0 || seqFrame < 0;
        if (!animationReady) {
            const sequence = locModelLoader.seqTypeLoader.load(seqId);
            animationReady = sequence.isSkeletalSeq()
                ? !!locModelLoader.skeletalSeqLoader?.load(sequence.skeletalId)
                : !sequence.frameIds?.length || !!locModelLoader.seqFrameLoader.load(sequence.frameIds[seqFrame]);
        }
        if (locMap && out.length === parts.length && animationReady && !target.overworldProxy) {
            if (!cache) locHighlightCaches.set(host, cache = new Map());
            cache.delete(key);
            cache.set(key, { dependencies: [...dependencies, ...modelDependencies()], parts: out });
            if (cache.size > LOC_HIGHLIGHT_CACHE_LIMIT) cache.delete(cache.keys().next().value!);
        } else cache?.delete(key);
        return out.length > 0 ? out : undefined;
    
}

/**
 * NPC highlight geometry. Animating a model copies it, applies its sequence frames and expands
 * every face into three points, and the overlay then projects all of those for a screen-space
 * convex hull. A walking goblin has ~700 unique vertices, so doing that for every highlighted NPC
 * every frame is what dropped NPC Indicators to 15-20 fps (#223). Poses repeat (a walk cycle is a
 * few frames the ECS only advances on ticks), so each pose's model and the vertices that can
 * reach a silhouette from some view direction are cached and shared by the hull and outline
 * passes.
 */
type NpcPoseEntry = {
    dependencies: readonly unknown[];
    model: Model;
    /** The loader's merged base model when this pose was built (see the cache check). */
    baseModel: Model | undefined;
    /** Model-unit positions (x, y, z) of the vertices that can reach a silhouette. */
    points: Float32Array;
};

const NPC_POSE_CACHE_LIMIT = 192;
const npcPoseCaches = new WeakMap<WebGLOsrsRendererHost, Map<string, NpcPoseEntry>>();

/** Directions whose extremes cover a model's convex silhouette: an even sphere plus the axes. */
const NPC_SILHOUETTE_DIRECTIONS = (() => {
    const out: Array<readonly [number, number, number]> = [];
    const count = 96;
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
        const y = 1 - (2 * i + 1) / count;
        const radius = Math.sqrt(Math.max(0, 1 - y * y));
        const angle = golden * i;
        out.push([Math.cos(angle) * radius, y, Math.sin(angle) * radius]);
    }
    out.push([1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]);
    return out;
})();

/** A posed NPC model plus the inputs that make that pose unique. */
type NpcHighlightPose = {
    model: Model;
    /** The cache type the model loader used, after varplayer transforms. */
    typeId: number;
    seqId: number;
    frame: number;
    overlaySeqId: number;
    movementFrame: number;
    /** Model-unit positions (x, y, z) of the vertices that can reach a silhouette. */
    points: Float32Array;
};

/** The posed model's vertices that can be extreme in some view direction. */
function npcSilhouettePoints(model: Model): Float32Array {
    const count = model.verticesCount | 0;
    const xs = model.verticesX!;
    const ys = model.verticesY!;
    const zs = model.verticesZ!;
    if (count <= NPC_SILHOUETTE_DIRECTIONS.length + 1) {
        const all = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
            all[i * 3] = xs[i];
            all[i * 3 + 1] = ys[i];
            all[i * 3 + 2] = zs[i];
        }
        return all;
    }
    const chosen = new Set<number>();
    for (const [dx, dy, dz] of NPC_SILHOUETTE_DIRECTIONS) {
        let best = 0;
        let bestDot = -Infinity;
        for (let i = 0; i < count; i++) {
            const dot = xs[i] * dx + ys[i] * dy + zs[i] * dz;
            if (dot > bestDot) {
                bestDot = dot;
                best = i;
            }
        }
        chosen.add(best);
    }
    const points = new Float32Array(chosen.size * 3);
    let offset = 0;
    for (const i of chosen) {
        points[offset++] = xs[i];
        points[offset++] = ys[i];
        points[offset++] = zs[i];
    }
    return points;
}

function resolveNpcHighlightPose(host: WebGLOsrsRendererHost,
        target: NpcHighlightTarget,
    ): NpcHighlightPose | undefined {
        const npcEcs = host.osrsClient.npcEcs;
        const ecsId = target.ecsId | 0;
        if (!npcEcs.isActive(ecsId) || !npcEcs.isLinked(ecsId)) return undefined;
        if ((npcEcs.getServerId(ecsId) | 0) !== (target.serverId | 0)) return undefined;

        const npcModelLoader = host.getInteractNpcModelLoader();
        if (!npcModelLoader) return undefined;

        const npcTypeId = npcEcs.getNpcTypeId(ecsId) | 0;
        const sourceType = host.osrsClient.npcTypeLoader.load(npcTypeId);
        if (!sourceType) return undefined;
        let npcType = sourceType;
        for (let depth = 0; npcType.transforms && depth < 8; depth++) {
            const transformed = npcType.transform(
                host.osrsClient.varManager,
                host.osrsClient.npcTypeLoader,
            );
            if (!transformed) return undefined;
            npcType = transformed;
        }

        const actionSeqId = npcEcs.getSeqId(ecsId) | 0;
        const actionDelay = npcEcs.getSeqDelay?.(ecsId) | 0;
        const { movementSeqId, idleSeqId } = host.resolveNpcMovementSequenceIds(npcEcs, ecsId);
        const actionActive = actionSeqId >= 0 && actionDelay === 0;
        const seqId = actionActive ? actionSeqId : movementSeqId;
        const frame = Math.max(0, actionActive
            ? npcEcs.getFrameIndex(ecsId) | 0
            : npcEcs.getMovementFrameIndex?.(ecsId) | 0);
        const movementFrame = Math.max(0, npcEcs.getMovementFrameIndex?.(ecsId) | 0);
        const overlaySeqId = actionActive &&
            host.shouldLayerNpcMovementSequence(actionSeqId | 0, movementSeqId | 0, idleSeqId | 0)
                ? movementSeqId | 0
                : -1;

        const typeId = npcType.id | 0;
        const dependencies: readonly unknown[] = [
            npcModelLoader, host.osrsClient.npcTypeLoader, sourceType, npcType,
        ];
        const key = `${typeId},${seqId},${seqId >= 0 ? frame : -1},${overlaySeqId},` +
            `${overlaySeqId >= 0 ? movementFrame : -1}`;
        let cache = npcPoseCaches.get(host);
        const cached = cache?.get(key);
        // The loader only caches the merged base model; an animated pose's own copy is per call.
        if (cached && cached.dependencies.length === dependencies.length &&
            cached.baseModel === npcModelLoader.modelCache?.get(typeId) &&
            cached.dependencies.every((value, index) => value === dependencies[index])) {
            cache!.delete(key);
            cache!.set(key, cached);
            return {
                model: cached.model, typeId, seqId, frame, overlaySeqId, movementFrame,
                points: cached.points,
            };
        }

        const model = seqId >= 0
            ? npcModelLoader.getModel(npcType, seqId | 0, frame | 0, overlaySeqId | 0,
                (overlaySeqId >= 0 ? movementFrame : -1) | 0)
            : undefined;
        const posed = model ?? npcModelLoader.getModel(npcType, -1, -1);
        if (!posed || !posed.verticesX || !posed.verticesY || !posed.verticesZ) return undefined;

        // getModel hands back a base pose while a sequence's frames are still streaming; caching
        // that would freeze the highlight in the wrong pose once the assets arrive.
        const sequenceReady = (id: number, frameIndex: number): boolean => {
            const sequence = npcModelLoader.seqTypeLoader.load(id | 0);
            if (!sequence) return false;
            return sequence.isSkeletalSeq?.()
                ? !!npcModelLoader.skeletalSeqLoader?.load(sequence.skeletalId)
                : !sequence.frameIds?.length ||
                      !!npcModelLoader.seqFrameLoader.load(sequence.frameIds[frameIndex | 0]);
        };
        let cacheable = seqId < 0 || sequenceReady(seqId, frame);
        if (cacheable && overlaySeqId >= 0) cacheable = sequenceReady(overlaySeqId, movementFrame);

        const points = npcSilhouettePoints(posed);
        if (cacheable) {
            if (!cache) npcPoseCaches.set(host, cache = new Map());
            cache.delete(key);
            cache.set(key, {
                dependencies,
                baseModel: npcModelLoader.modelCache?.get(typeId),
                model: posed,
                points,
            });
            if (cache.size > NPC_POSE_CACHE_LIMIT) cache.delete(cache.keys().next().value!);
        } else cache?.delete(key);
        return { model: posed, typeId, seqId, frame, overlaySeqId, movementFrame, points };
}

/** Where the scene draws the NPC: its fine-unit center, height and facing. */
type NpcHighlightPlacement = {
    centerX: number;
    centerZ: number;
    baseY: number;
    cos: number;
    sin: number;
};

function npcHighlightPlacement(host: WebGLOsrsRendererHost,
        target: NpcHighlightTarget,
    ): NpcHighlightPlacement {
        const npcEcs = host.osrsClient.npcEcs;
        const ecsId = target.ecsId | 0;
        const mapId = npcEcs.getMapId(ecsId) | 0;
        const mapX = (mapId >> 8) & 0xff;
        const mapY = mapId & 0xff;
        const centerX = (mapX << 13) + (npcEcs.getX(ecsId) | 0);
        const centerZ = (mapY << 13) + (npcEcs.getY(ecsId) | 0);
        const plane = npcEcs.getLevel(ecsId) | 0;
        target.plane = plane;
        // Match NPC rendering height: bridge-aware sampling, ground clearance,
        // and deck height for world entities.
        let baseY = sampleActorHeightForWorldTile(
            host.mapManager,
            centerX / 128.0,
            centerZ / 128.0,
            plane | 0,
            BridgePlaneStrategy.RENDER,
        ).height;
        baseY += RENDER_CONSTANTS.ACTOR_GROUND_CLEARANCE_MODEL_UNITS / 128.0;
        const wvId = npcEcs.getWorldViewId?.(ecsId) ?? -1;
        if (wvId >= 0) {
            baseY += host.getWorldEntityDeckHeight(0, 0) / 128.0;
        }
        const angle = (npcEcs.getRotation(ecsId) | 0) * RS_TO_RADIANS;
        return { centerX, centerZ, baseY, cos: Math.cos(angle), sin: Math.sin(angle) };
}

export function buildNpcModelHighlightTriangles(host: WebGLOsrsRendererHost,
        target: NpcHighlightTarget,
    ): ReadonlyArray<readonly [number, number, number]> | undefined {
        const pose = resolveNpcHighlightPose(host, target);
        if (!pose) return undefined;
        const { centerX, centerZ, baseY, cos, sin } = npcHighlightPlacement(host, target);
        const model = pose.model;
        return host.buildModelTrianglePoints(model, (i) => {
            const vx = model.verticesX[i] | 0;
            const vz = model.verticesZ[i] | 0;
            // Match npc.vert.glsl exactly:
            // vec4(vertex.pos, 1.0) * rotationY(angle)
            const rx = vx * cos + vz * sin;
            const rz = -vx * sin + vz * cos;
            return {
                x: (centerX + rx) / 128.0,
                y: baseY + model.verticesY[i] / 128.0,
                z: (centerZ + rz) / 128.0,
            };
        });
}

/** World-space points of everything that can appear on the NPC's silhouette, for the hull fill. */
export function buildNpcModelHighlightHullPoints(host: WebGLOsrsRendererHost,
        target: NpcHighlightTarget,
    ): ReadonlyArray<readonly [number, number, number]> | undefined {
        const pose = resolveNpcHighlightPose(host, target);
        if (!pose) return undefined;
        const { centerX, centerZ, baseY, cos, sin } = npcHighlightPlacement(host, target);
        const local = pose.points;
        const out: Array<readonly [number, number, number]> = [];
        for (let i = 0; i < local.length; i += 3) {
            const vx = local[i];
            const vz = local[i + 2];
            out.push([
                (centerX + vx * cos + vz * sin) / 128.0,
                baseY + local[i + 1] / 128.0,
                (centerZ - vx * sin + vz * cos) / 128.0,
            ]);
        }
        return out;
}

/** One model of a loc as the scene places it: model type and rotation, fine-unit offset. */
export type LocModelPart = { modelType: number; modelRotation: number; dx: number; dz: number };

const DECOR_DISPLACEMENT_X = [1, 0, -1, 0];
const DECOR_DISPLACEMENT_Z = [0, -1, 0, 1];
const DIAGONAL_DISPLACEMENT_X = [1, -1, -1, 1];
const DIAGONAL_DISPLACEMENT_Z = [-1, -1, 1, 1];
/** LocType.DEFAULT_DECOR_DISPLACEMENT. */
const DEFAULT_DECOR_DISPLACEMENT = 16;

/**
 * SceneBuilder.addLoc's models per shape: a wall corner is two walls; wall decorations use the
 * inside-decoration model, moved out by the tile's wall displacement (half, diagonally, for the
 * diagonal shapes); a double diagonal decoration is two models, only the first displaced.
 */
export function locModelParts(
    shape: number,
    rotation: number,
    wallDisplacement: () => number | undefined,
): LocModelPart[] {
    const r = rotation & 3;
    const at = (modelType: number, modelRotation: number, dx = 0, dz = 0): LocModelPart =>
        ({ modelType, modelRotation, dx, dz });
    switch (shape) {
        case LocModelType.NORMAL_DIAGIONAL:
            return [at(LocModelType.NORMAL, (r + 4) & 0x7)];
        case LocModelType.WALL_CORNER:
            return [at(shape, r + 4), at(shape, (r + 1) & 3)];
        case LocModelType.WALL_DECORATION_OUTSIDE: {
            const d = wallDisplacement() ?? DEFAULT_DECOR_DISPLACEMENT;
            return [at(LocModelType.WALL_DECORATION_INSIDE, r, d * DECOR_DISPLACEMENT_X[r], d * DECOR_DISPLACEMENT_Z[r])];
        }
        case LocModelType.WALL_DECORATION_DIAGONAL_OUTSIDE: {
            const d = Math.trunc((wallDisplacement() ?? DEFAULT_DECOR_DISPLACEMENT) / 2);
            return [at(LocModelType.WALL_DECORATION_INSIDE, r + 4, d * DIAGONAL_DISPLACEMENT_X[r], d * DIAGONAL_DISPLACEMENT_Z[r])];
        }
        case LocModelType.WALL_DECORATION_DIAGONAL_INSIDE:
            return [at(LocModelType.WALL_DECORATION_INSIDE, ((r + 2) & 3) + 4)];
        case LocModelType.WALL_DECORATION_DIAGONAL_DOUBLE: {
            const d = Math.trunc((wallDisplacement() ?? DEFAULT_DECOR_DISPLACEMENT) / 2);
            return [
                at(LocModelType.WALL_DECORATION_INSIDE, r + 4, d * DIAGONAL_DISPLACEMENT_X[r], d * DIAGONAL_DISPLACEMENT_Z[r]),
                at(LocModelType.WALL_DECORATION_INSIDE, ((r + 2) & 3) + 4),
            ];
        }
        default:
            return [at(shape, r)];
    }
}

/** The decor displacement of the wall on the loc's tile, if there is one. */
function wallDecorDisplacement(host: WebGLOsrsRendererHost, target: LocHighlightTarget): number | undefined {
    const locs = (host as any).getLocIdsAtTileAllLevels?.(target.tileX, target.tileY) as
        | { id: number; level: number; typeRot?: number }[]
        | undefined;
    const wall = locs?.find((l) => l.level === (target.plane | 0) && ((l.typeRot ?? 0xff) & 0x3f) <= LocModelType.WALL_RECT_CORNER);
    if (!wall) return undefined;
    return host.osrsClient.locTypeLoader.load(wall.id)?.decorDisplacement;
}
