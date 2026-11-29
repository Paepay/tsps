import assert from "node:assert/strict";
import { createCacheVm } from "../scripts/cache/cs2-sweep";
import { WidgetActionRouter } from "../game/widgets/WidgetActionRouter";
import { decodeClientPackets } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";
import { state } from "../network/serverConnection/state";
import { flushPackets, setPacketSocket } from "../network/packet";

// #227: right-clicking "Continue" on a script-58 option row must resume that row's own
// 1-based childIndex. The old group-219 slot remap added one, so "Yes, and don't ask again."
// resumed the following "No." option: the prompt closed and the skip flag never persisted.
{
    (globalThis as any).WebSocket ??= { OPEN: 1 };
    const { vm } = createCacheVm();
    const wm = vm.context.widgetManager;
    const frames: Buffer[] = [];
    const socket = { readyState: 1, send: (frame: Uint8Array) => frames.push(Buffer.from(frame)) };
    state.socket = socket as any;
    setPacketSocket(socket as any);
    wm.onLoadListener = (_id: number, widget: any) => vm.runScriptEvent({ args: widget.onLoad, widget });
    wm.resize(765, 503);
    wm.setRootInterface(161);

    const deps: any = new Proxy({
        getWidgetManager: () => wm,
        getCs2Vm: () => vm,
        getVarManager: () => vm.context.varManager,
        getCustomInterfaces: () => ({
            handleWidgetClick: () => false,
            rowIdAt: () => undefined,
            handleWidgetOp() {},
        }),
        getTransmitCycles: () => ({ cycleCntr: 1 }),
        getSpellSelection: () => ({ getWidgetTargetMask: () => 0 }),
        handleTradeWidgetAction: () => false,
        buildWidgetActionPayload: (event: any) => router.buildWidgetActionPayload(event),
        resolveTransmitFlagWidget: (widget: any, payload: any) => router.resolveTransmitFlagWidget(widget, payload),
        executeScriptListener: (widget: any, args: any[], context: any) => vm.runScriptEvent({ args, widget, ...context }),
    }, { get: (target: any, key: any) => target[key] ?? (() => undefined) });
    const router = new WidgetActionRouter(deps);

    const resume = (childIndex: number) => {
        const parent = wm.getWidgetByUid((219 << 16) | 1);
        const child = parent.children.find((widget: any) => widget && widget.childIndex === childIndex);
        assert.ok(child, `option row ${childIndex} is mounted`);
        wm.setWidgetFlagsByKey((219 << 16) | 1, childIndex, 1);
        frames.length = 0;
        wm.meslayerContinueWidget = null; // A fresh prompt releases the native repeat guard.
        // Exactly what a right-click menu pick sends, from MenuBridge's onWidgetAction.
        router.handleWidgetAction({ widget: child, option: "Continue", source: "menu", opIndex: 1 } as any);
        flushPackets();
        return frames.flatMap((frame) => decodeClientPackets(frame));
    };

    try {
        wm.openSubInterface((162 << 16) | 567, 219, 0);
        vm.run(vm.context.loadScript(58), [],
            ["Scurrius' Lair", "Yes|Yes, and don't ask again.|No"]);
        for (const childIndex of [1, 2, 3]) {
            assert.deepEqual(resume(childIndex),
                [{ type: "dialogue_continue", childIndex, widgetId: (219 << 16) | 1 }],
                `the menu Continue on row ${childIndex} resumes that row, not the next one`);
        }
        // A widget can carry other ops besides Continue; only op 1 resumes it (#227).
        const parent = wm.getWidgetByUid((219 << 16) | 1);
        const row = parent.children.find((widget: any) => widget && widget.childIndex === 2);
        assert.ok(row, "the don't-ask row is mounted");
        wm.setWidgetFlagsByKey((219 << 16) | 1, 2, 1);
        frames.length = 0;
        wm.meslayerContinueWidget = null;
        router.handleWidgetAction({ widget: row, option: "Examine", source: "menu", opIndex: 2 } as any);
        flushPackets();
        const otherOp = frames.flatMap((frame) => decodeClientPackets(frame));
        assert.ok(!otherOp.some((packet: any) => packet.type === "dialogue_continue"),
            "only Continue resumes a pause button");
    } finally {
        setPacketSocket(null);
        state.socket = null;
    }
}

console.log("script-58 option rows resume their own childIndex from the right-click menu");