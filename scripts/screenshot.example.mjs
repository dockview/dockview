/**
 * Example setup for scripts/screenshot.mjs: two groups side by side and a
 * left edge group.
 *
 *   node scripts/screenshot.mjs --setup scripts/screenshot.example.mjs
 */
export default function setup(dock) {
    dock.addPanel({ id: 'editor', component: 'default', title: 'Editor' });
    dock.addPanel({ id: 'notes', component: 'default', title: 'Notes' });
    dock.addPanel({
        id: 'preview',
        component: 'default',
        title: 'Preview',
        position: { direction: 'right' },
    });
    dock.addEdgeGroup('left', { id: 'edge-left', initialSize: 220 });
    for (const title of ['Explorer', 'Search']) {
        dock.addPanel({
            id: title.toLowerCase(),
            component: 'default',
            title,
            position: { referenceGroup: 'edge-left', direction: 'within' },
        });
    }
}
