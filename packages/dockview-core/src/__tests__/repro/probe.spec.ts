import { DockviewComponent } from '../../dockview/dockviewComponent';
test('probe', () => {
    const c = document.createElement('div'); document.body.appendChild(c);
    const dv = new DockviewComponent(c, { createComponent: () => ({ element: document.createElement('div'), init() {}, layout() {}, dispose() {} }) as any });
    dv.layout(1000, 800);
    dv.addPanel({ id: 'c1', component: 'x' });
    dv.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
    dv.addPanel({ id: 'e1', component: 'x', position: { referenceGroup: 'edge', direction: 'within' } });
    const json = dv.toJSON();
    const edge = dv.getEdgeGroupPanel('left')!;
    const ev: string[] = [];
    edge.api.onDidCollapsedChange((e) => ev.push('collapsed=' + e.isCollapsed));
    edge.api.onDidVisibilityChange((e) => ev.push('vis=' + e.isVisible));
    dv.fromJSON(json);
    ev.push('final collapsed=' + edge.api.isCollapsed());
    // peek dims
    console.log(ev.join('\n'));
});
