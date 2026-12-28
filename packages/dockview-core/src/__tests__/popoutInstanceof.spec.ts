import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Events in a popout window, and elements a framework creates there, are of
 * that window's classes, so `instanceof` against this window's is false.
 * Use `isElement`, `isShadowRoot` or `event.type` instead.
 */
const PACKAGES = join(__dirname, '../../..');

/** Fixed separately; take these out once they are. */
const ALLOWED = ['dockview-core/src/dom.ts: rootNode instanceof Document'];

const DOM_CLASS =
    /[\w.?]+ instanceof (?:HTML|SVG)?(?:\w*(?:Event|Element)|Node|Document|DocumentFragment|ShadowRoot|Window)\b/g;

const sources = (folder: string): string[] =>
    readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) {
            return entry.name === '__tests__' ? [] : sources(path);
        }
        return path.endsWith('.ts') ? [path] : [];
    });

test('no new instanceof check against a DOM class', () => {
    const found = ['dockview-core/src', 'dockview-enterprise/src']
        .flatMap((folder) => sources(join(PACKAGES, folder)))
        .flatMap((path) => {
            const code = readFileSync(path, 'utf8')
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/\/\/.*$/gm, '');
            const file = relative(PACKAGES, path).split('\\').join('/');
            return (code.match(DOM_CLASS) ?? []).map(
                (check) => `${file}: ${check}`
            );
        });
    expect(found.filter((check) => !ALLOWED.includes(check))).toEqual([]);
});
