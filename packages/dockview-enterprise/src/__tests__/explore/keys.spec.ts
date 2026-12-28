import '../../index';
import { DockviewComponent } from 'dockview-core';
import { mockPopoutWindows } from '../../../../dockview-core/src/__tests__/__test_utils__/layoutActions';
const w = (ms = 20) => new Promise((r) => setTimeout(r, ms)); const out: string[] = [];
afterAll(() => require('fs').writeFileSync(process.env.OUT!, out.join('\n') + '\n'));
for (const src of ['a', 'c']) for (const n of [0, 1, 2]) for (const edge of ['', 'ArrowRight']) test(`${src} ${n} ${edge}`, async () => {
    mockPopoutWindows(); const c = document.createElement('div'); document.body.replaceChildren(c);
    const d: any = new DockviewComponent(c, { keyboardNavigation: true, createComponent: () => ({ element: document.createElement('div'), init() {} }) } as any); d.layout(1000, 600);
    const a = d.addPanel({ id: 'a', component: 'x' }); d.addPanel({ id: 'c', component: 'x', position: { direction: 'right' } }); await d.addPopoutGroup(a.group); await w(); d.api.getPanel(src).api.setActive(); await w();
    const el = d.api.getPanel(src).group.element.querySelector('.dv-content-container'); let err = ''; const key = (key: string, o = {}) => { try { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true, ...o })); } catch (e: any) { err = e.message; } };
    const on = (e: any) => { err = e.message; e.preventDefault?.(); }; window.addEventListener('error', on);
    key('m', { ctrlKey: true }); for (let i = 0; i < n; i++) key('ArrowRight'); const said = [...document.querySelectorAll('[aria-live]')].map((x) => x.textContent).filter(Boolean).join('|'); if (edge) { key('Tab'); key(edge); } key('Enter'); if (!edge) key('Enter'); await w(); window.removeEventListener('error', on);
    out.push(`${src} +${n} ${edge || 'center'}: ${d.groups.map((g: any) => `${g.api.location.type}${g.api.isVisible ? '' : '(hidden)'}[${g.panels.map((x: any) => x.id)}]`).join(' ')} panels ${d.panels.map((x: any) => x.id)} err[${err}] said ${said.slice(0, 120)}`); d.dispose();
});
