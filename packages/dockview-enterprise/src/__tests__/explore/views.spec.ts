import * as core from 'dockview-core';
import { mulberry32 } from '../../../../dockview-core/src/__tests__/__test_utils__/gridviewFuzz';
const { createGridview, createSplitview, createPaneview } = core as any;
/** Random sequences over gridview, splitview and paneview: views vs events vs JSON vs reload. */
class El { element = document.createElement('div'); init() {} update() {} toJSON() { return {}; } dispose() {} }
const D = ['left', 'right', 'above', 'below', undefined];
const kinds: Record<string, any> = {
    grid: { make: (c: any) => createGridview(c, { proportionalLayout: true, orientation: 'HORIZONTAL', createComponent: (o: any) => new (class extends (core as any).GridviewPanel { constructor() { super(o.id, o.name); } getComponent() { return new El(); } })() }),
        add: (a: any, id: string, r: number[]) => { const p = a.panels[Math.floor(r[0] * a.panels.length)]; const direction = D[Math.floor(r[1] * 5)]; a.addPanel({ id, component: 'x', ...(p && direction ? { position: { referencePanel: p.id, direction } } : {}) }); },
        move: (a: any, r: number[]) => { const p = a.panels[Math.floor(r[0] * a.panels.length)], q = a.panels[Math.floor(r[1] * a.panels.length)]; if (p && q && p !== q) a.movePanel(p, { direction: D[Math.floor(r[2] * 4)], reference: q.id }); } },
    split: { make: (c: any) => createSplitview(c, { orientation: 'HORIZONTAL', createComponent: (o: any) => new (class extends (core as any).SplitviewPanel { constructor() { super(o.id, o.name); } getComponent() { return new El(); } })() }),
        add: (a: any, id: string, r: number[]) => a.addPanel({ id, component: 'x', index: r[0] < 0.5 ? Math.floor(r[1] * (a.panels.length + 1)) : undefined }),
        move: (a: any, r: number[]) => { const n = a.panels.length; if (n) a.movePanel(Math.floor(r[0] * n), Math.floor(r[1] * n)); } },
    pane: { make: (c: any) => createPaneview(c, { createComponent: () => new El() }),
        add: (a: any, id: string, r: number[]) => a.addPanel({ id, component: 'x', title: id, isExpanded: r[2] < 0.6, index: r[0] < 0.5 ? Math.floor(r[1] * (a.panels.length + 1)) : undefined }),
        move: (a: any, r: number[]) => { const n = a.panels.length; if (n) a.movePanel(Math.floor(r[0] * n), Math.floor(r[1] * n)); } },
};
const pick = (a: any, r: number[]) => a.panels[Math.floor(r[0] * a.panels.length)];
const OPS: Record<string, any> = {
    add: null, add2: null, move: null,
    remove: (a: any, r: number[]) => { const p = pick(a, r); if (p) a.removePanel(p); },
    hide: (a: any, r: number[]) => pick(a, r)?.api.setVisible(false), show: (a: any, r: number[]) => pick(a, r)?.api.setVisible(true),
    active: (a: any, r: number[]) => pick(a, r)?.api.setActive(),
    size: (a: any, r: number[]) => { const p = pick(a, r); const n = 50 + Math.round(r[1] * 400); p?.api.setSize(r[2] < 0.5 ? { size: n, width: n } : { size: n, height: n }); },
    limits: (a: any, r: number[]) => pick(a, r)?.api.setConstraints?.({ minimumWidth: 50, minimumSize: 50, maximumSize: 400 }),
    expand: (a: any, r: number[]) => pick(a, r)?.api.setExpanded?.(r[1] < 0.5),
    layout: (a: any, r: number[]) => a.layout(Math.round(400 + r[0] * 900), Math.round(300 + r[1] * 700)), 
    
};
const df = (a: any, b: any, p = ''): string => { if (JSON.stringify(a) === JSON.stringify(b)) return ''; if (a && b && typeof a === 'object' && typeof b === 'object') for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const x = df(a[k], b[k], `${p}.${k}`); if (x) return x; } return `${p}: ${JSON.stringify(a)?.slice(0, 90)} -> ${JSON.stringify(b)?.slice(0, 90)}`; };
const runV = async (kind: string, seed: number, n: number, keep?: Set<number>) => {
    document.body.replaceChildren(); const c = document.createElement('div'); document.body.append(c); const a = kinds[kind].make(c); a.layout(1000, 600);
    const seen = new Set<string>(); const dup: string[] = [];
    (a.onDidAddView ? a.onDidAddView.bind(a) : a.onDidAddPanel)((v: any) => { if (seen.has(v.id)) dup.push(`add twice ${v.id}`); seen.add(v.id); }); (a.onDidRemoveView ? a.onDidRemoveView.bind(a) : a.onDidRemovePanel)((v: any) => { if (!seen.delete(v.id)) dup.push(`remove twice ${v.id}`); });
    const read = () => JSON.parse(JSON.stringify(a.toJSON())); let saved = read(); a.onDidLayoutChange(() => (saved = read()));
    const rnd = mulberry32(seed); const names = Object.keys(OPS); const trace: string[] = [];
    try { for (let i = 0; i < n; i++) { const op = i < 2 ? 'add' : names[Math.floor(rnd() * names.length)]; const r = [rnd(), rnd(), rnd()]; if (keep && !keep.has(i)) continue; trace.push(`${op}(${r.map((x) => x.toFixed(2))})`);
        const say = (x: string) => ({ m: `${kind} ${op.replace('2', '')} -> ${x}`, trace, i });
        try { if (op.startsWith('add')) kinds[kind].add(a, `n${i}`, r); else if (op === 'move') kinds[kind].move(a, r); else OPS[op](a, r); } catch (e: any) { return say(`throw ${e.message} ${String(e.stack).split('\n')[1].trim().split('/').pop()}`); }
        await Promise.resolve(); await new Promise((q) => setTimeout(q, 0));
        if (dup.length) return say(dup[0]);
        const ids = a.panels.map((p: any) => p.id).sort().join(); if (ids !== [...seen].sort().join()) return say(`events ${[...seen].sort()} has ${ids}`);
        const now = read(); const j = [...JSON.stringify(now).matchAll(/"id":"(n\d+)"/g)].map((x) => x[1]).sort().join(); if (j !== ids) return say(`json ${j} has ${ids}`);
        if (op === 'layout') saved = now; if (process.env.EV && df(saved, now)) return say(`unsaved ${df(saved, now)}`);
        const c2 = document.createElement('div'); const b = kinds[kind].make(c2); b.layout(a.width, a.height); try { b.fromJSON(JSON.parse(JSON.stringify(now))); await new Promise((q) => setTimeout(q, 0)); const x = df(now, JSON.parse(JSON.stringify(b.toJSON()))); if (x) return say(`reload ${x}`); const vis = (z: any) => z.panels.map((p: any) => `${p.id}${p.api.isVisible}${p.api.isActive}`).sort().join(); if (vis(a) !== vis(b)) return say(`reload-state ${vis(a)} -> ${vis(b)}`); } catch (e: any) { return say(`reload-throw ${e.message}`); } finally { b.dispose(); }
        if (kind !== 'grid' && a.panels.length) { const sum = [...now.views].reduce((t: number, v: any) => t + (v.size ?? 0), 0); if (sum > (kind === 'split' ? a.width : a.height) + 1) return say(`sizes add up to ${sum} in ${kind === 'split' ? a.width : a.height}`); }
    } } finally { a.dispose(); }
    return undefined;
};
test('views', async () => {
    for (const k of ['warn', 'error'] as const) jest.spyOn(console, k).mockImplementation(() => {});
    const out: string[] = []; const only = process.env.SKIPV?.split('|') ?? [];
    for (const kind of Object.keys(kinds)) { const f = new Map<string, any>(); const end = Date.now() + 14000; let s = 1; for (; Date.now() < end; s++) { const m: any = await runV(kind, s, 14); if (!m) continue; const sig = m.m.replace(/n?-?\d[\d.]*/g, '#').replace(/(#(true|false)*,?)+/g, '#'); const h = f.get(sig); if (h) { h.n++; continue; }
        let keep = new Set(Array.from({ length: m.i + 1 }, (_, q) => q)); for (const q of [...keep]) { const t = new Set(keep); t.delete(q); const x: any = await runV(kind, s, 14, t); if (x && x.m.replace(/n?-?\d[\d.]*/g, '#').replace(/(#(true|false)*,?)+/g, '#') === sig) keep = t; } const x: any = await runV(kind, s, 14, keep); f.set(sig, { n: 1, x: `${x.m}\n     ${x.trace.join(' ')}` }); }
        out.push(`== ${kind} ${s} sequences`, ...[...f.values()].sort((p, q) => q.n - p.n).slice(0, 14).map((v) => `[${v.n}] ${v.x}`)); }
    require('fs').writeFileSync(process.env.OUT!, out.join('\n'));
}, 100000);
