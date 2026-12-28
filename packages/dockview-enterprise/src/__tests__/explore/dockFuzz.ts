import { DockviewComponent, themeLight } from 'dockview-core';
import { mockPopoutWindows } from '../../../../dockview-core/src/__tests__/__test_utils__/layoutActions';
import { checkGridviewInvariants } from '../../../../dockview-core/src/__tests__/__test_utils__/gridviewInvariants';
import { mulberry32 } from '../../../../dockview-core/src/__tests__/__test_utils__/gridviewFuzz';

export type Step = { op: string; r: number[]; id: number };
const tick = (ms = 1) => new Promise((r) => setTimeout(r, ms));
const pick = <T,>(list: readonly T[], r: number): T | undefined =>
    list[Math.floor(r * list.length)];
const EDGES = ['left', 'right', 'top', 'bottom'] as const;
const POS = ['center', 'top', 'bottom', 'left', 'right'] as const;
const DIR = ['within', 'above', 'below', 'left', 'right'] as const;

type Op = (d: DockviewComponent, r: number[], id: number) => unknown;
const P = (d: DockviewComponent, r: number) => pick(d.api.panels, r);
const G = (d: DockviewComponent, r: number) => pick(d.api.groups, r);

let size = [1000, 600];
export const OPS: Record<string, Op> = {
    add: (d, r, id) => {
        const ref = P(d, r[0]);
        d.api.addPanel({
            id: `n${id}`,
            component: 'default',
            inactive: r[2] > 0.7,
            ...(ref
                ? { position: { referencePanel: ref.id, direction: pick(DIR, r[1]) } }
                : {}),
        } as any);
    },
    addFloating: (d, _r, id) =>
        d.api.addPanel({
            id: `n${id}`,
            component: 'default',
            floating: { width: 400, height: 300 },
        }),
    addGroup: (d, r) => {
        const ref = G(d, r[0]);
        d.api.addGroup(
            ref ? ({ referenceGroup: ref, direction: pick(DIR, r[1]) } as any) : undefined
        );
    },
    addEdge: (d, r, id) => {
        const e = pick(EDGES, r[0])!;
        if (!d.api.getEdgeGroup(e)) {
            d.api.addEdgeGroup(e, { id: `e${id}`, initialSize: 150 } as any);
        }
    },
    removeEdge: (d, r) => {
        const e = pick(EDGES, r[0])!;
        if (d.api.getEdgeGroup(e)) d.api.removeEdgeGroup(e);
    },
    showEdge: (d, r) => d.api.setEdgeGroupVisible(pick(EDGES, r[0])!, r[1] > 0.5),
    closePanel: (d, r) => P(d, r[0])?.api.close(),
    closeGroup: (d, r) => G(d, r[0])?.api.close(),
    movePanel: (d, r) => {
        const g = G(d, r[1]);
        if (g) P(d, r[0])?.api.moveTo({ group: g as any, position: pick(POS, r[2]) });
    },
    moveTab: (d, r) => {
        const p = P(d, r[0]);
        p?.api.moveTo({ index: Math.floor(r[1] * p.group.panels.length) });
    },
    moveGroup: (d, r) => {
        const g = G(d, r[1]);
        if (g) G(d, r[0])?.api.moveTo({ group: g as any, position: pick(POS, r[2]) });
    },
    floatPanel: (d, r) => {
        const p = P(d, r[0]);
        if (p) d.api.addFloatingGroup(p as any, { x: 10, y: 10, width: 300, height: 200 });
    },
    floatGroup: (d, r) => {
        const g = G(d, r[0]);
        if (g) d.api.addFloatingGroup(g as any, { x: 10, y: 10, width: 300, height: 200 });
    },
    popoutPanel: (d, r) => {
        const p = P(d, r[0]);
        return p && d.api.addPopoutGroup(p as any);
    },
    popoutGroup: (d, r) => {
        const g = G(d, r[0]);
        return g && d.api.addPopoutGroup(g as any);
    },
    activate: (d, r) => P(d, r[0])?.api.setActive(),
    activateGroup: (d, r) => G(d, r[0])?.api.setActive(),
    maximize: (d, r) => P(d, r[0])?.api.maximize(),
    exitMax: (d) => d.api.exitMaximizedGroup(),
    hide: (d, r) => G(d, r[0])?.api.setVisible(false),
    show: (d, r) => G(d, r[0])?.api.setVisible(true),
    size: (d, r) =>
        G(d, r[0])?.api.setSize(
            r[1] > 0.5 ? { width: 100 + r[2] * 400 } : { height: 100 + r[2] * 300 }
        ),
    collapse: (d, r) => G(d, r[0])?.api.collapse(),
    expand: (d, r) => G(d, r[0])?.api.expand(),
    autoHide: (d, r) => G(d, r[0])?.api.setAutoHide(r[1] > 0.5),
    pin: (d, r) => P(d, r[0])?.api.setPinned(r[1] > 0.4),
    renderer: (d, r) =>
        P(d, r[0])?.api.setRenderer(pick(['always', 'onlyWhenVisible', 'lazy'] as const, r[1])!),
    header: (d, r) => G(d, r[0])?.api.setHeaderPosition(pick(EDGES, r[1])!),
    lock: (d, r) => {
        const g = G(d, r[0]);
        if (g) g.locked = pick([true, false, 'no-drop-target'] as const, r[1])!;
    },
    title: (d, r, id) => P(d, r[0])?.api.setTitle(`t${id}`),
    groupTab: (d, r) => {
        const p = P(d, r[0]);
        if (!p) return;
        const groupId = p.group.id;
        const existing = d.api.getTabGroups({ groupId });
        const tg =
            r[1] > 0.5 && existing.length ? pick(existing, r[2])! : d.api.createTabGroup({ groupId });
        d.api.addPanelToTabGroup({ groupId, tabGroupId: tg.id, panelId: p.id });
    },
    ungroupTab: (d, r) => {
        const p = P(d, r[0]);
        if (p) d.api.removePanelFromTabGroup({ groupId: p.group.id, panelId: p.id });
    },
    toggleTabGroup: (d, r) => {
        const all = d.api.groups.flatMap((g) => d.api.getTabGroups({ groupId: g.id }));
        const tg = pick(all, r[0]);
        if (tg) tg.collapsed ? tg.expand() : tg.collapse();
    },
    layout: (d, r) => {
        size = [600 + r[0] * 800, 400 + r[1] * 500];
        d.layout(size[0], size[1]);
    },
    undo: (d) => d.undo(),
    redo: (d) => d.redo(),
    reload: async (d) => {
        d.fromJSON(JSON.parse(JSON.stringify(d.toJSON())));
        await d.popoutRestorationPromise;
    },
    clear: (d) => d.clear(),
};

export const make = (extra: object = {}) => {
    const container = document.createElement('div');
    document.body.append(container);
    const d = new DockviewComponent(container, {
        createComponent: ({ id }) => {
            const element = document.createElement('div');
            element.dataset.content = id;
            return { element, init: () => {} };
        },
        theme: themeLight,
        pinnedTabs: { enabled: true },
        layoutHistory: {
            enabled: true,
            undoableProgrammaticMutations: true,
            coalesceMs: 0,
        },
        ...extra,
    } as any);
    d.layout(1000, 600);
    return { d, container };
};
export const read = (d: DockviewComponent) => JSON.parse(JSON.stringify(d.toJSON()));

const sorted = (x: Iterable<string>) => [...x].sort().join();

export function check(d: DockviewComponent, seen: { panels: Set<string>; groups: Set<string> }) {
    const bad: string[] = [];
    const { api } = d;
    const json = read(d);
    const views: string[] = [];
    JSON.stringify(json, (k, v) => {
        if (k === 'views' && Array.isArray(v)) views.push(...v.filter((x) => typeof x === 'string'));
        return v;
    });
    const ids = api.panels.map((p) => p.id);
    if (sorted(views) !== sorted(ids)) bad.push(`json-views: ${sorted(views)} vs ${sorted(ids)}`);
    if (sorted(Object.keys(json.panels)) !== sorted(ids)) bad.push('json-panels');
    if (sorted(seen.panels) !== sorted(ids)) bad.push(`panel-events: heard ${sorted(seen.panels)}, has ${sorted(ids)}`);
    if (sorted(seen.groups) !== sorted(api.groups.map((g) => g.id)))
        bad.push(`group-events: heard ${sorted(seen.groups)}, has ${sorted(api.groups.map((g) => g.id))}`);

    for (const p of api.panels) {
        const g = p.group;
        if (!api.groups.includes(g as any)) bad.push(`panel-group-unknown: ${p.id}`);
        if (!g.panels.includes(p as any)) bad.push(`panel-not-in-group: ${p.id}`);
        if (p.api.location.type !== g.api.location.type) bad.push(`panel-location: ${p.id}`);
        if (p.api.isGroupActive !== (api.activeGroup === (g as any))) bad.push(`isGroupActive: ${p.id} says ${p.api.isGroupActive}`);
        if (p.api.isActive !== (api.activePanel === (p as any))) bad.push(`isActive: ${p.id} says ${p.api.isActive}`);
    }
    for (const g of api.groups) {
        if (!g.element.isConnected) bad.push(`group-disconnected: ${g.api.location.type}`);
        const type = g.api.location.type;
        const inFloat = !!g.element.closest('.dv-resize-container');
        if ((type === 'floating') !== inFloat && type !== 'popout') bad.push(`location: ${type} but in float ${inFloat}`);
        const model = (g as any).model;
        if (g.panels.length && !g.activePanel && !model.getTabGroups().some((t: any) => t.collapsed)) bad.push(`no-active-panel in ${type} group of ${g.panels.length}`);
        if (g.activePanel && !g.panels.includes(g.activePanel)) bad.push('active-not-member');
        const tabs = [...g.element.querySelectorAll<HTMLElement>('.dv-tab')]
            .map((t) => t.dataset.tabPanelId)
            .filter(Boolean) as string[];
        if (tabs.join() !== g.panels.map((p) => p.id).join()) bad.push(`tabs-dom: ${tabs} vs ${g.panels.map((p) => p.id)}`);
        const selected = [...g.element.querySelectorAll<HTMLElement>('.dv-tab.dv-active-tab')].map((t) => t.dataset.tabPanelId);
        if (g.activePanel && selected.join() !== g.activePanel.id) bad.push(`active-tab-dom: ${selected} vs ${g.activePanel.id}`);
        const seenIn = new Set<string>();
        for (const tg of model.getTabGroups()) {
            if (!tg.panelIds.length) bad.push('empty-tab-group');
            const at = tg.panelIds.map((id: string) => g.panels.findIndex((p) => p.id === id));
            if (at.includes(-1)) bad.push(`tab-group-stranger`);
            else if (Math.max(...at) - Math.min(...at) !== at.length - 1) bad.push(`tab-group-split: ${at}`);
            for (const id of tg.panelIds) {
                if (seenIn.has(id)) bad.push(`in-two-tab-groups`);
                seenIn.add(id);
            }
        }
    }
    if (api.activePanel !== api.activeGroup?.activePanel) bad.push(`activePanel: ${api.activePanel?.id} vs ${api.activeGroup?.activePanel?.id}`);
    if (api.activeGroup && !api.groups.includes(api.activeGroup)) bad.push('active-group-unknown');
    
    if (json.activeGroup !== api.activeGroup?.id) bad.push(`json-activeGroup: ${json.activeGroup} vs ${api.activeGroup?.id}`);
    if (new Set(ids).size !== ids.length) bad.push('dup-panels');
    bad.push(...checkGridviewInvariants((d as any).gridview, { allowOverConstrained: true }).map((x) => `grid: ${x}`));
    for (const f of (d as any).floatingGroups)
        if (f.gridview) bad.push(...checkGridviewInvariants(f.gridview, { allowOverConstrained: true }).map((x) => `float-grid: ${x}`));
    bad.push(...((globalThis as any).__geometry?.(d) ?? []));
    return bad;
}

export async function run(steps: Step[], opts: { reload?: boolean; undo?: boolean; extra?: object } = {}): Promise<string | undefined> {
    mockPopoutWindows();
    document.body.replaceChildren();
    size = [1000, 600];
    const { d } = make(opts.extra);
    const seen = { panels: new Set<string>(), groups: new Set<string>() };
    const dup: string[] = [];
    d.onDidAddPanel((p) => { if (seen.panels.has(p.id)) dup.push(`added twice ${p.id}`); seen.panels.add(p.id); });
    d.onDidRemovePanel((p) => { if (!seen.panels.delete(p.id)) dup.push(`removed twice ${p.id}`); });
    d.onDidAddGroup((g) => { if (seen.groups.has(g.id)) dup.push(`group added twice ${g.api.location.type}`); seen.groups.add(g.id); });
    d.onDidRemoveGroup((g) => { if (!seen.groups.delete(g.id)) dup.push(`group removed twice ${g.api.location.type}`); });
    let saved = read(d);
    d.onDidLayoutChange(() => { saved = read(d); });
    const errors: string[] = [];
    const onError = (e: any) => { errors.push(String(e?.stack ?? e).slice(0, 300)); };
    process.on('unhandledRejection', onError);
    const consoleError = console.error; const consoleWarn = console.warn;
    console.error = () => {}; console.warn = () => {};
    let result: string | undefined;
    try {
        for (const s of steps) {
            const before = JSON.stringify(read(d));
            try {
                await OPS[s.op](d, s.r, s.id);
            } catch (e: any) {
                await tick();
                if (!/^dockview: /.test(e?.message ?? '')) return (result = `throw ${s.op}: ${e?.message} ${String(e?.stack).split('\n')[1]?.trim()}`);
                if (JSON.stringify(read(d)) !== before) return (result = `refused-but-changed ${s.op}: ${e.message}`);
            }
            await tick();
            if (['undo', 'redo', 'reload'].includes(s.op)) await reopened(d);
            await (globalThis as any).__settle?.();
            const bad = [...dup, ...errors, ...check(d, seen)];
            if (bad.length) return (result = `${s.op} -> ${bad[0]}`);
            const now = read(d);
            if (s.op === 'layout') saved = now;
            if (JSON.stringify(saved) !== JSON.stringify(now)) return (result = `unsaved after ${s.op}: ${diff(saved, now)}`);
        }
        if (opts.reload) {
            const a = read(d);
            const { d: o } = make(opts.extra);
            o.layout(size[0], size[1]);
            o.fromJSON(JSON.parse(JSON.stringify(a)));
            await reopened(o);
            const b = read(o);
            o.dispose();
            const x = diff(a, b);
            if (x) return (result = `reload: ${x}`);
        }
        if (opts.undo) {
            const end = read(d);
            let n = 0;
            while (d.canUndo && n++ < 100) { d.undo(); await reopened(d); }
            const bad = check(d, seen);
            if (bad.length) return (result = `undo-all -> ${bad[0]}`);
            n = 0;
            while (d.canRedo && n++ < 100) { d.redo(); await reopened(d); }
            const x = diff(structure(end), structure(read(d)));
            if (x) return (result = `redo-all: ${x}`);
        }
        return undefined;
    } catch (e: any) {
        return (result = `check threw: ${String(e?.stack).slice(0, 300)}`);
    } finally {
        try { d.dispose(); await tick(); } catch (e: any) { if (!result) result = `dispose: ${e.message}`; }
        process.off('unhandledRejection', onError);
        console.error = consoleError; console.warn = consoleWarn;
    }
}

const reopened = async (d: DockviewComponent) => {
    await d.popoutRestorationPromise;
    await tick(12);
};

/** where panels are, without sizes, titles or settings that are not steps */
function structure(j: any): any {
    const node = (n: any): any =>
        n?.type === 'branch' ? { b: n.data.map(node) } : n?.type === 'leaf' ? n.data.views : n;
    return { grid: node(j.grid.root), f: (j.floatingGroups ?? []).map((f: any) => (f.grid ? node(f.grid.root) : f.data?.views)), p: (j.popoutGroups ?? []).map((f: any) => (f.grid ? node(f.grid.root) : f.data?.views)) };
}

export function diff(a: any, b: any, path = ''): string | undefined {
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1.01 ? undefined : `${path}: ${a} -> ${b}`;
    if (a === b) return undefined;
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return `${path}: ${JSON.stringify(a)?.slice(0, 80)} -> ${JSON.stringify(b)?.slice(0, 80)}`;
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const x = diff(a[k], b[k], `${path}.${k}`);
        if (x) return x;
    }
    return undefined;
}

export function generate(seed: number, length: number, ops: string[]): Step[] {
    const random = mulberry32(seed);
    const steps: Step[] = [0, 1, 2].map((id) => ({ op: 'add', r: [random(), random(), 0], id }));
    for (let id = 3; id < length; id++)
        steps.push({ op: pick(ops, random())!, r: [random(), random(), random()], id });
    return steps;
}

/** what went wrong without ids and numbers, to group failures by */
export const signature = (m: string) => m.replace(/n\d+|e\d+/g, 'X').replace(/\(.*\/(.*?:\d+):\d+\)/, '($1)').replace(/(?<!:)\b\d+(\.\d+)?/g, '#').replace(/(\.data\.#)+/g, '.data.#').replace(/(X,?)+/g, 'X').slice(0, 130);

export async function shrink(steps: Step[], opts: object, sig: string): Promise<Step[]> {
    let best = steps;
    for (let size = Math.ceil(best.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
        for (let i = 0; i < best.length; ) {
            const candidate = [...best.slice(0, i), ...best.slice(i + size)];
            const m = await run(candidate, opts);
            if (m && signature(m) === sig) best = candidate;
            else i += size;
        }
    }
    return best;
}
