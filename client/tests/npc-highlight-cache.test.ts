import { strict as assert } from "node:assert";
import {
    buildNpcModelHighlightHullPoints,
    buildNpcModelHighlightTriangles,
} from "../render/render/interact/highlight2";
import type { NpcHighlightTarget } from "../render/render/constants";

type Point = readonly [number, number, number];

function vertexModel(extra: number[][] = []): any {
    const xs: number[] = [], ys: number[] = [], zs: number[] = [];
    const add = (x: number, y: number, z: number) => { xs.push(x); ys.push(y); zs.push(z); };
    // A lumpy sphere: enough vertices that silhouette sampling has to pick extremes.
    for (let i = 0; i < 400; i++) {
        const t = (i / 400) * Math.PI * 2;
        const v = ((i * 37) % 41) / 41 - 0.5;
        add(Math.round(Math.cos(t) * 320), Math.round(v * 640), Math.round(Math.sin(t) * 320));
    }
    for (const [x, y, z] of extra) add(x, y, z);
    return { verticesCount: xs.length, verticesX: xs, verticesY: ys, verticesZ: zs };
}

function fixture() {
    let modelLoads = 0, triangleBuilds = 0, missing = false, frameLoaded = true, generation = 0;
    const bases = new Map<number, any>();
    const baseFor = (generation: number) => {
        let model = bases.get(generation);
        if (!model) {
            const bump = generation * 11000;
            model = vertexModel([[1200 + bump, 0, 0], [-1300 - bump, 0, 0], [0, 990, 0],
                [0, -880, 0], [0, 0, 1400], [0, 0, -1500]]);
            bases.set(generation, model);
        }
        return model;
    };
    const poses = new Map<string, any>();
    const poseFor = (seqId: number, frame: number) => {
        const key = `${seqId},${frame},${generation}`;
        let model = poses.get(key);
        if (!model) {
            const bump = (seqId + 1) * 7 + (frame | 0) * 3 + generation * 9000;
            model = vertexModel([
                [900 + bump, 100, 0], [-800 - bump, -100, 0], [0, 700, 50],
                [0, -600, -50], [40, 0, 800], [-40, 0, -900],
            ]);
            poses.set(key, model);
        }
        return model;
    };
    const npcEcsState: any = {
        active: true, linked: true, serverId: 7, typeId: 100, seqId: -1, seqDelay: 0, frame: 0,
        movementFrame: 0, movementSeqId: -1, mapId: (50 << 8) | 50, x: 8 * 128 + 64, y: 8 * 128 + 64,
        level: 0, rotation: 0, worldViewId: -1,
    };
    const npcEcs: any = {
        isActive: () => npcEcsState.active,
        isLinked: () => npcEcsState.linked,
        getServerId: () => npcEcsState.serverId,
        getNpcTypeId: () => npcEcsState.typeId,
        getSeqId: () => npcEcsState.seqId,
        getSeqDelay: () => npcEcsState.seqDelay,
        getFrameIndex: () => npcEcsState.frame,
        getMovementFrameIndex: () => npcEcsState.movementFrame,
        getMapId: () => npcEcsState.mapId,
        getX: () => npcEcsState.x,
        getY: () => npcEcsState.y,
        getLevel: () => npcEcsState.level,
        getRotation: () => npcEcsState.rotation,
        getWorldViewId: () => npcEcsState.worldViewId,
    };
    const sourceType: any = { id: 100, modelIds: [1] };
    const transformedType: any = { id: 101, modelIds: [2] };
    const modelCache = new Map<number, any>();
    const frame = {};
    const loader: any = {
        modelCache,
        getModel: (_type: any, seqId: number, frameIndex: number) => {
            modelLoads++;
            if (missing) return undefined;
            // The real loader merges and caches the unposed model before animating a copy of it.
            const typeId = _type?.id ?? 100;
            if (!modelCache.has(typeId)) modelCache.set(typeId, baseFor(generation));
            if (seqId >= 0 && !frameLoaded) return baseFor(generation);
            return seqId >= 0 ? poseFor(seqId, frameIndex) : baseFor(generation);
        },
        seqTypeLoader: { load: (id: number) => ({ id, isSkeletalSeq: () => false, frameIds: [1, 2, 3, 4] }) },
        seqFrameLoader: { load: () => (frameLoaded ? frame : undefined) },
    };
    const host: any = {
        osrsClient: { npcEcs, npcTypeLoader: { load: (id: number) => id === 100 ? sourceType : undefined } },
        mapManager: { getMapForWorldTile: () => undefined },
        getWorldEntityDeckHeight: () => 0,
        getInteractNpcModelLoader: () => loader,
        resolveNpcMovementSequenceIds: () => ({ movementSeqId: npcEcsState.movementSeqId, idleSeqId: -1 }),
        shouldLayerNpcMovementSequence: () => true,
        buildModelTrianglePoints: (model: any, place: (i: number) => { x: number; y: number; z: number }) => {
            triangleBuilds++;
            return model.verticesX.map((_: number, i: number) => {
                const p = place(i);
                return [p.x, p.y, p.z] as Point;
            });
        },
    };
    const target: NpcHighlightTarget = { kind: "npc", ecsId: 3, serverId: 7, npcTypeId: 100, plane: 0 };
    return {
        host, loader, target, npcEcs: npcEcsState,
        counts: () => ({ modelLoads, triangleBuilds }),
        transform: () => { sourceType.transforms = [1]; sourceType.transform = () => transformedType; },
        untransform: () => { delete sourceType.transforms; delete sourceType.transform; },
        missing: (value: boolean) => { missing = value; },
        frameLoaded: (value: boolean) => { frameLoaded = value; },
        replacePose: () => { generation++; },
    };
}

const key = (p: Point) => `${p[0]},${p[1]},${p[2]}`;

// Every frame used to re-animate, re-merge and re-expand the model for the hull and the outline.
// Now one pose is resolved per unchanged animation state and both drawing paths share it.
{
    const f = fixture();
    const triangles = buildNpcModelHighlightTriangles(f.host, f.target)!;
    const hull = buildNpcModelHighlightHullPoints(f.host, f.target)!;
    assert.deepEqual(f.counts(), { modelLoads: 1, triangleBuilds: 1 }, "one posed model per unchanged pose");
    const vertices = new Set(triangles.map(key));
    for (const point of hull) {
        assert.ok(vertices.has(key(point)), `hull point ${key(point)} is a model vertex`);
    }
    const axis = (index: number) => {
        const values = triangles.map((p) => p[index]);
        return [Math.min(...values), Math.max(...values)];
    };
    for (let index = 0; index < 3; index++) {
        const [min, max] = axis(index);
        const hullValues = hull.map((p) => p[index]);
        assert.equal(Math.min(...hullValues), min, `hull covers the minimum on axis ${index}`);
        assert.equal(Math.max(...hullValues), max, `hull covers the maximum on axis ${index}`);
    }
    assert.ok(hull.length < triangles.length / 3, "candidates are a small fraction of the model");
}

// Every input that changes the pose rebuilds it; moving the npc alone does not.
{
    const f = fixture();
    f.npcEcs.movementSeqId = 7;
    let previous = buildNpcModelHighlightTriangles(f.host, f.target);
    let previousHull = buildNpcModelHighlightHullPoints(f.host, f.target);
    assert.equal(f.counts().modelLoads, 1);
    const changed = (label: string) => {
        const next = buildNpcModelHighlightTriangles(f.host, f.target);
        const nextHull = buildNpcModelHighlightHullPoints(f.host, f.target);
        assert.notDeepEqual(next, previous, label);
        assert.notDeepEqual(nextHull, previousHull, label);
        assert.deepEqual(buildNpcModelHighlightTriangles(f.host, f.target), next, `${label}: stable afterwards`);
        previous = next;
        previousHull = nextHull;
    };
    f.npcEcs.movementFrame = 1; changed("movement frame");
    f.npcEcs.seqId = 5; f.npcEcs.frame = 1; changed("action sequence");
    f.npcEcs.frame = 2; changed("action frame");
    f.npcEcs.seqId = -1;
    f.transform(); changed("npc transform");
    const loadsBeforePosition = f.counts().modelLoads;
    f.npcEcs.x += 256;
    const moved = buildNpcModelHighlightTriangles(f.host, f.target);
    assert.notDeepEqual(moved, previous, "moving the npc moves the outline");
    assert.equal(f.counts().modelLoads, loadsBeforePosition, "moving does not re-pose the model");
    f.loader.modelCache.clear();
    f.replacePose();
    assert.notDeepEqual(buildNpcModelHighlightTriangles(f.host, f.target), moved,
        "a new posed model reaches the outline");
    const loadsBeforeLoader = f.counts().modelLoads;
    f.host.getInteractNpcModelLoader = () => ({ ...f.loader });
    buildNpcModelHighlightTriangles(f.host, f.target);
    assert.equal(f.counts().modelLoads, loadsBeforeLoader + 1, "a replacement loader rebuilds");
}

// Loading failures and streaming animation frames are retried instead of being frozen in.
{
    const f = fixture();
    f.missing(true);
    assert.equal(buildNpcModelHighlightTriangles(f.host, f.target), undefined);
    f.missing(false);
    assert.ok(buildNpcModelHighlightTriangles(f.host, f.target));
    assert.equal(f.counts().modelLoads, 2);
}
{
    const f = fixture();
    f.npcEcs.movementSeqId = 7;
    f.frameLoaded(false);
    const fallback = buildNpcModelHighlightTriangles(f.host, f.target);
    assert.ok(fallback);
    f.frameLoaded(true);
    const animated = buildNpcModelHighlightTriangles(f.host, f.target);
    assert.notDeepEqual(animated, fallback, "retry once the frame asset arrives");
    assert.deepEqual(buildNpcModelHighlightTriangles(f.host, f.target), animated);
    assert.equal(f.counts().modelLoads, 2);
}

// An action sequence whose skeleton is still streaming must not cache its unposed fallback.
{
    const f = fixture();
    f.npcEcs.seqId = 5;
    f.npcEcs.seqDelay = 0;
    f.loader.seqTypeLoader.load = () => ({ isSkeletalSeq: () => true, skeletalId: 77, frameIds: [] });
    let skeleton: object | undefined;
    f.loader.skeletalSeqLoader = { load: () => skeleton };
    assert.ok(buildNpcModelHighlightTriangles(f.host, f.target));
    skeleton = {};
    const loadsBefore = f.counts().modelLoads;
    assert.ok(buildNpcModelHighlightTriangles(f.host, f.target));
    assert.equal(f.counts().modelLoads, loadsBefore + 1, "the ready pose is rebuilt");
    const loadsCached = f.counts().modelLoads;
    buildNpcModelHighlightTriangles(f.host, f.target);
    assert.equal(f.counts().modelLoads, loadsCached, "then served from the pose cache");
}

// Untouched poses are evicted so the cache cannot grow with every frame ever seen.
{
    const f = fixture();
    f.npcEcs.movementSeqId = 7;
    assert.ok(buildNpcModelHighlightTriangles(f.host, f.target));
    for (let i = 1; i <= 300; i++) {
        f.npcEcs.movementFrame = i;
        assert.ok(buildNpcModelHighlightTriangles(f.host, f.target));
    }
    f.npcEcs.movementFrame = 0;
    const loadsBefore = f.counts().modelLoads;
    buildNpcModelHighlightTriangles(f.host, f.target);
    assert.equal(f.counts().modelLoads, loadsBefore + 1, "old unused poses are evicted");
}

console.log("npc highlight cache tests passed");
