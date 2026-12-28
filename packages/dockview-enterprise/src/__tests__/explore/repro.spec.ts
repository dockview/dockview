import '../../index';
import { mockPopoutWindows } from '../../../../dockview-core/src/__tests__/__test_utils__/layoutActions';
import { make, read, diff } from './dockFuzz';
const w = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const lines: string[] = [];
const say = (x: string) => lines.push(x);
const grps = (d: any) => d.api.groups.map((g: any) => `${g.id}:${g.api.location.type}${g.api.isVisible ? '' : '(hidden)'}[${g.panels.map((p: any) => p.id)}]${g.element.isConnected ? '' : ' DETACHED'}`).join('  ') + ` | panels ${d.api.panels.map((p: any) => p.id)}`;
const add = (d: any, id: string, o: any = {}) => d.api.addPanel({ id, component: 'default', ...o });
beforeEach(() => { mockPopoutWindows(); document.body.replaceChildren(); });
afterAll(() => require('fs').writeFileSync(process.env.OUT!, lines.join('\n') + '\n'));
const T = (n: string, f: (d: any) => Promise<void>) => test(n, async () => {
    say(`\n# ${n}`); const { d } = make(); const ev: string[] = [];
    d.onDidRemovePanel((p) => ev.push(`-${p.id}`)); d.onDidLayoutChange((e) => ev.push([...e.reasons].join('+')));
    (d as any).ev = ev;
    try { await f(d); } catch (e: any) { say(`THROW ${e.message}\n   ${String(e.stack).split('\n').slice(1, 6).map((x) => x.trim().replace('/home/user/dockview/packages/', '')).join('\n   ')}`); }
    await w(); say('end   ' + grps(d) + '  events ' + ev.join(' '));
});
T('popout group moved beside its own placeholder', async (d) => {
    add(d, 'a'); await d.api.addPopoutGroup(d.api.getPanel('a').group); await w(); say(grps(d));
    const [x, y] = d.api.groups; d.ev.length = 0; const pop = x.api.location.type === 'popout' ? x : y; const ref = pop === x ? y : x;
    pop.api.moveTo({ group: ref, position: 'right' });
});
T('panel moved from popout into its placeholder, other panel remains nowhere', async (d) => {
    add(d, 'a'); add(d, 'b'); await d.api.addPopoutGroup(d.api.getPanel('a').group); await w(); say(grps(d));
    const ref = d.api.groups.find((g: any) => g.api.location.type === 'grid');
    d.api.getPanel('b').api.moveTo({ group: ref, position: 'center' });
});
for (const pos of ['center', 'right', 'top']) for (const [n1, n2] of [['a', 'b']]) T(`2-panel popout: move ${n2} to placeholder ${pos}, then ${n1}`, async (d) => {
    add(d, 'a'); add(d, 'b'); add(d, 'c', { position: { direction: 'right' } });
    await d.api.addPopoutGroup(d.api.getPanel('a').group); await w(); say(grps(d));
    const ref = d.api.groups.find((g: any) => g.api.location.type === 'grid' && !g.panels.length);
    d.api.getPanel(n2).api.moveTo({ group: ref, position: pos }); await w(); say(grps(d));
    d.api.getPanel(n1).api.moveTo({ group: ref, position: pos });
});
T('fuzz: n0 n2 heard, has n0', async (d) => {
    add(d, 'n0'); add(d, 'n1', { position: { referencePanel: 'n0', direction: 'right' } }); add(d, 'n2', { position: { referencePanel: 'n0' } });
    say(grps(d)); });
T('float an empty group: event?', async (d) => { d.api.addGroup(); await w(); d.ev.length = 0; d.api.addFloatingGroup(d.api.groups[0], { width: 300, height: 200 }); });
T('move an empty group: event?', async (d) => { add(d, 'a'); const g = d.api.addGroup({ referencePanel: 'a', direction: 'right' }); await w(); const s = read(d); d.ev.length = 0; g.api.moveTo({ group: d.api.getPanel('a').group, position: 'top' }); await w(); say('changed: ' + diff(s, read(d))); });
T('popouts reopened by fromJSON: event after they are back?', async (d) => {
    add(d, 'a'); await d.api.addPopoutGroup(d.api.getPanel('a').group); await w(); const j = read(d); d.ev.length = 0;
    let last: any; d.onDidLayoutChange(() => (last = read(d))); d.fromJSON(j); await d.popoutRestorationPromise; await w(200);
    say('last saved vs now: ' + diff(last, read(d))); });
T('maximised, then a floating group added', async (d) => {
    add(d, 'a'); add(d, 'b', { position: { direction: 'right' } }); d.api.getPanel('a').api.maximize(); await w(); add(d, 'f', { floating: true }); await w();
    const j = read(d); say('saved maximized ' + JSON.stringify(j.grid.maximizedNode) + ' live ' + d.api.hasMaximizedGroup()); d.fromJSON(j); await w(); say('after reload live ' + d.api.hasMaximizedGroup()); });
T('all tabs in a collapsed tab group, reload', async (d) => {
    add(d, 'a'); const groupId = d.api.getPanel('a').group.id; const tg = d.api.createTabGroup({ groupId }); d.api.addPanelToTabGroup({ groupId, tabGroupId: tg.id, panelId: 'a' }); tg.collapse(); await w();
    const j = read(d); say('active before ' + d.api.getPanel('a').group.activePanel?.id + ' json ' + j.grid.root.data[0].data.activeView); d.fromJSON(j); await w(); const g = d.api.getPanel('a').group; say('active after ' + g.activePanel?.id + ' collapsed ' + g.model.getTabGroups()[0].collapsed); });
T('popout placeholder: move another group beside it, reload', async (d) => {
    add(d, 'a'); add(d, 'b', { position: { direction: 'right' } }); await d.api.addPopoutGroup(d.api.getPanel('a').group); await w(); say(grps(d)); const j = read(d); say('ref ' + j.popoutGroups[0].gridReferenceGroup);
    d.api.getPanel('b').group.api.moveTo({ group: d.api.groups.find((g: any) => g.id === j.popoutGroups[0].gridReferenceGroup), position: 'left' }); await w(); say(grps(d)); const k = read(d); say('ref now ' + k.popoutGroups[0].gridReferenceGroup); d.fromJSON(k); await d.popoutRestorationPromise; await w(150); say('ref reloaded ' + read(d).popoutGroups?.[0].gridReferenceGroup); });
T('pin the only panel of a collapsed tab group', async (d) => {
    add(d, 'a'); const groupId = d.api.getPanel('a').group.id; const tg = d.api.createTabGroup({ groupId }); d.api.addPanelToTabGroup({ groupId, tabGroupId: tg.id, panelId: 'a' }); tg.collapse(); await w(); d.api.getPanel('a').api.setPinned(true); await w(); const g = d.api.getPanel('a').group;
    say(`active ${g.activePanel?.id} tabgroups ${g.model.getTabGroups().length} contentchildren ${g.element.querySelector('.dv-content-container').innerHTML.slice(0,120)}`); });
