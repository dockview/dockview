import { DockviewComponent } from '../../dockview/dockviewComponent';
import { mockPopoutWindows } from '../__test_utils__/layoutActions';
import { createGridview, createSplitview, createPaneview } from '../../api/entryPoints';
import { SplitviewPanel } from '../../splitview/splitviewPanel';
import { GridviewPanel } from '../../gridview/gridviewPanel';
/** Each finding as the ordinary test someone could have written. */
const w = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const part = (): any => ({ element: document.createElement('div'), init() {}, update() {}, dispose() {}, toJSON: () => ({}) });
let d: DockviewComponent; let c: HTMLElement;
beforeEach(() => { mockPopoutWindows(); c = document.createElement('div'); document.body.replaceChildren(c); d = new DockviewComponent(c, { createComponent: part }); d.layout(1000, 600); });
afterEach(() => d.dispose());
const add = (id: string, o: any = {}) => d.addPanel({ id, component: 'x', ...o });
const popped = async (n = 1) => { const a = add('a'); if (n > 1) add('b'); add('c', { position: { direction: 'right' } }); const ref = a.group; await d.addPopoutGroup(a.group); await w(); return { a, ref }; };
test('01 lone popped-out panel beside its old place keeps the panel', async () => { const { a, ref } = await popped(); try { a.api.moveTo({ group: ref, position: 'right' }); } catch {} expect(d.panels.map((p) => p.id).sort()).toEqual(['a', 'c']); });
test('02 popped-out group beside its old place does not throw', async () => { const { a, ref } = await popped(); expect(() => a.group.api.moveTo({ group: ref, position: 'right' })).not.toThrow(); });
test('03 panel moved into the old place is visible', async () => { const { ref } = await popped(2); d.getGroupPanel('b')!.api.moveTo({ group: ref }); expect(d.getGroupPanel('b')!.group.api.isVisible).toBe(true); });
test('04 panel added to the old place is visible', async () => { const { ref } = await popped(); expect(add('n', { position: { referenceGroup: ref } }).group.api.isVisible).toBe(true); });
test('05 save event after popouts reopen', async () => { await popped(); const j = JSON.parse(JSON.stringify(d.toJSON())); let last: any; d.onDidLayoutChange(() => (last = d.toJSON())); d.fromJSON(j); await d.popoutRestorationPromise; await w(150); expect(last.popoutGroups).toHaveLength(1); });
test('06 save event when an empty group moves', async () => { const a = add('a'); const g = d.addGroup({ referencePanel: 'a', direction: 'right' } as any); await w(); const f = jest.fn(); d.onDidLayoutChange(f); g.api.moveTo({ group: a.group, position: 'top' }); await w(); expect(f).toHaveBeenCalled(); });
test('07 save event when an empty group is floated', async () => { add('a'); const g = d.addGroup(); await w(); const f = jest.fn(); d.onDidLayoutChange(f); d.addFloatingGroup(g); await w(); expect(f).toHaveBeenCalled(); });
test('08 maximised with a floating group reloads maximised', async () => { const a = add('a'); add('b', { position: { direction: 'right' } }); a.api.maximize(); add('f', { floating: true }); d.fromJSON(JSON.parse(JSON.stringify(d.toJSON()))); expect(d.hasMaximizedGroup()).toBe(true); });
test('09 floating size survives save and load (jsdom)', async () => { add('f', { floating: { width: 300, height: 200 } }); const j: any = JSON.parse(JSON.stringify(d.toJSON())); d.fromJSON(j); expect(d.toJSON().floatingGroups![0].position).toEqual(j.floatingGroups[0].position); expect((j.floatingGroups[0].position as any).width).toBe(300); });
test('10 clear with a popout reports each group removed once', async () => { await popped(); const r: string[] = []; d.onDidRemoveGroup((g) => r.push(g.id)); d.clear(); await w(); expect(r).toEqual([...new Set(r)]); });
test('11 pinning the panel of a collapsed tab group shows it', async () => { const { DockviewApi } = require('../../api/component.api'); const api = new DockviewApi(d); const a = add('a'); const groupId = a.group.id; const tg = api.createTabGroup({ groupId }); api.addPanelToTabGroup({ groupId, tabGroupId: tg.id, panelId: 'a' }); tg.collapse(); a.api.setPinned(true); await w(); expect(a.group.activePanel?.id).toBe('a'); });
class S extends SplitviewPanel { getComponent() { return part(); } }
class G extends GridviewPanel { getComponent() { return part(); } }
const views: Record<string, () => any> = {
    split: () => createSplitview(c, { orientation: 'HORIZONTAL' as any, createComponent: (o: any) => new S(o.id, o.name) }),
    pane: () => createPaneview(c, { createComponent: part }), grid: () => createGridview(c, { orientation: 'HORIZONTAL' as any, createComponent: (o: any) => new G(o.id, o.name) as any }),
};
const acts: Record<string, (v: any) => void> = { add: (v) => v.addPanel({ id: 'z', component: 'x', title: 'z' }), remove: (v) => v.removePanel(v.getPanel('1')), move: (v) => v.panels.length && (v.constructor.name === 'GridviewApi' ? v.movePanel(v.getPanel('1'), { direction: 'below', reference: '2' }) : v.movePanel(0, 1)), hide: (v) => v.getPanel('1').api.setVisible(false), size: (v) => v.getPanel('1').api.setSize({ size: 130, width: 130 }), clear: (v) => v.clear() };
describe.each(Object.keys(views))('20 %s', (k) => {
    let v: any; beforeEach(() => { v = views[k](); v.layout(600, 600); v.addPanel({ id: '1', component: 'x', title: '1' }); v.addPanel({ id: '2', component: 'x', title: '2' }); }); afterEach(() => v.dispose());
    test.each(Object.keys(acts))('save event on %s', async (a) => { await w(); const before = JSON.stringify(v.toJSON()); const f = jest.fn(); v.onDidLayoutChange(f); acts[a](v); await w(); if (JSON.stringify(v.toJSON()) !== before) expect(f).toHaveBeenCalled(); });
    test('clear reports every panel removed', async () => { const r: string[] = []; (v.onDidRemoveView ? v.onDidRemoveView.bind(v) : v.onDidRemovePanel)((p: any) => r.push(p.id)); v.clear(); await w(); expect(r.sort()).toEqual(['1', '2']); });
});
test('30 splitview: one active panel', () => { const v: any = views.split(); v.layout(600, 600); v.addPanel({ id: '1', component: 'x' }); v.addPanel({ id: '2', component: 'x' }); v.getPanel('1').api.setActive(); expect(v.panels.filter((p: any) => p.api.isActive).map((p: any) => p.id)).toEqual(['1']); });
test('31 splitview: removing the last panel leaves no active view in the JSON', () => { const v: any = views.split(); v.layout(600, 600); v.addPanel({ id: '1', component: 'x' }); v.removePanel(v.getPanel('1')); expect(v.toJSON().activeView).toBeUndefined(); });
test('32 splitview: limits set by the api are saved', () => { const v: any = views.split(); v.layout(600, 600); v.addPanel({ id: '1', component: 'x' }); v.getPanel('1').api.setConstraints({ minimumSize: 50, maximumSize: 400 }); const x = v.toJSON().views[0]; expect([x.minimumSize, x.maximumSize]).toEqual([50, 400]); });
test('33 splitview: maximumSize in addPanel is saved', () => { const v: any = views.split(); v.layout(600, 600); v.addPanel({ id: '1', component: 'x', maximumSize: 400 }); expect(v.toJSON().views[0].maximumSize).toBe(400); });
test('40 disableDnd reaches an open floating title bar', () => { add('f', { floating: true }); d.updateOptions({ disableDnd: true }); expect((c.querySelector('.dv-floating-titlebar') as HTMLElement).draggable).toBe(false); });
test('41 messages reach open tabs', () => { add('a'); d.updateOptions({ messages: { closeTab: () => 'CLOSE' } as any }); expect(c.querySelector('.dv-default-tab-action')!.getAttribute('aria-label')).toBe('CLOSE'); });
test('42 singleTabMode reaches open side headers', () => { const a = add('a'); a.group.api.setHeaderPosition('left'); d.updateOptions({ singleTabMode: 'fullwidth' }); expect(c.querySelectorAll('.dv-full-width-single-tab')).toHaveLength(1); });
test('43 hideBorders reaches an open dock', () => { add('a'); d.updateOptions({ hideBorders: true }); expect(c.querySelectorAll('.dv-separator-border')).toHaveLength(0); });
