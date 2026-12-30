import * as fs from 'node:fs';
import * as path from 'node:path';
import { TextDecoder, TextEncoder } from 'node:util';

// jsdom lacks the encoders the Sass compiler's protocol layer needs.
Object.assign(globalThis, { TextEncoder, TextDecoder });
// Loaded after the polyfill above, hence `require` rather than `import`.
const { compile, compileString } =
    require('sass-embedded') as typeof import('sass-embedded');
const ts = require('typescript') as typeof import('typescript');

/**
 * The docs reference and the theme builder each describe the stylesheet's
 * `--dv-*` variables by hand. These tests hold them to the compiled styles, so
 * a variable added, renamed or re-derived in core can't drift from the docs.
 */

const coreSrc = path.join(__dirname, '..', '..');
const docsSrc = path.join(coreSrc, '..', '..', 'docs', 'src');

/** Every non-partial stylesheet, compiled as the CSS build does. */
function compiledCss(): string {
    const files: string[] = [];
    const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(p);
            else if (
                entry.name.endsWith('.scss') &&
                !entry.name.startsWith('_')
            ) {
                files.push(p);
            }
        }
    };
    walk(coreSrc);
    return files.map((f) => compile(f).css).join('\n');
}

/** A data-only TypeScript module (no imports), evaluated. */
function loadModule(file: string): Record<string, unknown> {
    const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2019,
        },
    }).outputText;
    const module = { exports: {} as Record<string, unknown> };
    new Function('module', 'exports', output)(module, module.exports);
    return module.exports;
}

/**
 * Variables in the stylesheet that are not for themes to set: values dockview
 * writes on single elements, and one scoped to the element declaring it.
 */
const INTERNAL = new Set([
    '--dv-max-tab-rows', // written by the tab strip when rows are capped
    '--dv-pinned-row-width', // the pinned row's share of a vertical header
    '--dv-pinned-sticky-color', // written by the strip for its pinned tabs
    '--dv-pinned-sticky-inset', // written by the strip for its pinned tabs
    '--dv-pinned-sticky-left', // written per pinned tab
    '--dv-pinned-sticky-width', // written by the strip for its pinned tabs
    '--dv-tab-group-color', // written per tab group and swatch
    '--dv-wrap-vertical-tab-height', // written by the wrapping tab strip
    '--dv-transition-duration', // scoped to each drop target's own rule
]);

const css = compiledCss();
const used = new Set(css.match(/--dv-[a-z0-9-]+/g));
const isPublic = (name: string) =>
    !INTERNAL.has(name) &&
    // Theme palettes are private to the theme declaring them.
    !name.startsWith('--dv-color-') &&
    // The tab group palette is documented as a family under its grey entry.
    !(
        name.startsWith('--dv-tab-group-color-') &&
        name !== '--dv-tab-group-color-grey'
    );

interface CssVariableGroup {
    variables: { key: string }[];
}
interface TokenDef {
    name: string;
    kind: string;
    derived?: boolean;
    scale?: number;
}

const documented = new Set(
    (
        loadModule(path.join(docsSrc, 'config', 'cssVariable.config.ts'))
            .cssVariableGroups as CssVariableGroup[]
    ).flatMap((group) => group.variables.map((v) => v.key))
);
const builderTokens = loadModule(
    path.join(docsSrc, 'components', 'themeBuilder', 'tokens.ts')
).TOKENS as TokenDef[];

/** The registry: every derived token's default, from the token file itself. */
const registry = (() => {
    // Inline, so no stylesheet joins the CSS build just for this test.
    const registryCss = compileString(
        "@use 'theme/tokens' as dv; .registry { @include dv.declare-all(); }",
        { loadPaths: [coreSrc] }
    ).css;
    const out = new Map<string, string>();
    for (const [, name, value] of registryCss.matchAll(
        /(--dv-[a-z0-9-]+)\s*:\s*([^;]+);/g
    )) {
        out.set(name, value.trim());
    }
    return out;
})();

describe('theme reference', () => {
    test('documents every public variable in the stylesheet', () => {
        const undocumented = [...used].filter(
            (name) => isPublic(name) && !documented.has(name)
        );
        expect(undocumented).toEqual([]);
    });

    test('documents no variable the stylesheet lacks', () => {
        expect([...documented].filter((name) => !used.has(name))).toEqual([]);
    });
});

describe('theme builder tokens', () => {
    test('name variables the stylesheet uses', () => {
        expect(
            builderTokens.map((t) => t.name).filter((name) => !used.has(name))
        ).toEqual([]);
    });

    test('radius scales match the registry defaults', () => {
        const scaleOf = (value: string | undefined) => {
            if (!value) return undefined;
            if (/^var\(--dv-border-radius\b/.test(value)) return 1;
            const factor =
                /^calc\(var\(--dv-border-radius[^)]*\)\s*\*\s*([\d\s/.]+)\)$/.exec(
                    value
                );
            if (!factor) return undefined;
            const [num, den = '1'] = factor[1].split('/');
            return Number(num) / Number(den);
        };
        const scaled = builderTokens.filter((t) => t.scale !== undefined);
        expect(scaled.length).toBeGreaterThan(0);
        for (const t of scaled) {
            expect([t.name, scaleOf(registry.get(t.name))]).toEqual([
                t.name,
                t.scale,
            ]);
        }
    });

    test('colours marked derived are the ones the registry derives', () => {
        for (const t of builderTokens.filter((t) => t.kind === 'color')) {
            expect([t.name, !!t.derived]).toEqual([
                t.name,
                registry.has(t.name),
            ]);
        }
    });
});
