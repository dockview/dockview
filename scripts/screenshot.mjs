/**
 * Before/after screenshots for PR descriptions (see AGENTS.md, "Screenshots
 * for PR descriptions").
 *
 * Builds a layout with a setup module on e2e/fixtures/screenshot.html, once
 * per tree and theme, and writes `<out>/<name>-<theme>-<before|after>.png`.
 * Each tree loads its own built bundles, so build them first in each tree:
 *
 *   yarn nx run-many -t build:bundle -p dockview-core dockview-enterprise
 *
 * Run `node scripts/screenshot.mjs --help` for the flags.
 *
 * Uses the repo's Playwright: `yarn playwright install chromium` once, or set
 * PLAYWRIGHT_CHROMIUM_EXECUTABLE to a Chromium binary.
 */
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import {
    createReadStream,
    existsSync,
    mkdirSync,
    readFileSync,
    statSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BUILD_CMD =
    'yarn nx run-many -t build:bundle -p dockview-core dockview-enterprise';

function fail(message) {
    console.error(`dockview: ${message}`);
    process.exit(1);
}

const USAGE = `Usage: node scripts/screenshot.mjs --setup <file> [flags]

  --setup <file>      ES module; default export (dock, dockview) builds the
                      layout (may be async); optional \`options\` export is
                      merged into the constructor options. It may import
                      sibling files from its folder. Required.
  --before <tree>     tree root for the "before" shot (optional)
  --after <tree>      tree root for the "after" shot (default: this repo)
  --themes <a,b>      theme names, e.g. abyss,light (default: no theme)
  --viewport <WxH>    CSS pixels (default 1000x560), shot at 2x
  --out <dir>         output directory (default ./screenshots)
  --name <base>       file name base and table "Case" (default: the setup
                      file's name)
  --wait <ms>         extra settle time after setup (default 200)
  --base-url <url>    image URL prefix for the markdown table
  --headings <b,a>    table column headings (default with --before:
                      "Before (master),After (this PR)")
  --help              print this and exit

Example:
  node scripts/screenshot.mjs --setup scripts/screenshot.example.mjs \\
    --before ../dockview-master --after . --themes abyss,light \\
    --out /tmp/shots --name edge-left`;

const VALUE_FLAGS = [
    'setup',
    'before',
    'after',
    'themes',
    'viewport',
    'out',
    'name',
    'wait',
    'base-url',
    'headings',
];

function parseArgs(argv) {
    const args = {};
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        if (flag === '--help' || flag === '-h') {
            console.log(USAGE);
            process.exit(0);
        }
        const key = flag.startsWith('--') ? flag.slice(2) : undefined;
        if (!key || !VALUE_FLAGS.includes(key)) {
            fail(`unknown argument "${flag}". See --help.`);
        }
        if (i + 1 >= argv.length) {
            fail(`${flag} needs a value. See --help.`);
        }
        args[key] = argv[++i];
    }
    return args;
}

const args = parseArgs(process.argv.slice(2));
if (!args.setup) {
    fail('--setup <file> is required. See --help.');
}
const setupFile = resolve(args.setup);
if (!existsSync(setupFile)) {
    fail(`setup file not found: ${setupFile}`);
}
const [width, height] = (args.viewport ?? '1000x560').split('x').map(Number);
if (!(width > 0 && height > 0)) {
    fail(`--viewport must look like 1000x560, got "${args.viewport}"`);
}
const themes = args.themes ? args.themes.split(',') : [''];
const outDir = resolve(args.out ?? 'screenshots');
const name =
    args.name ?? basename(setupFile).replace(/(\.example)?\.m?js$/, '');
const wait = Number(args.wait ?? 200);

const trees = [];
if (args.before) {
    trees.push({ label: 'before', root: resolve(args.before) });
}
trees.push({ label: 'after', root: resolve(args.after ?? REPO_ROOT) });

// Markdown table column headings, one per tree.
const headings = args.headings
    ? args.headings.split(',')
    : trees.length === 2
      ? ['Before (master)', 'After (this PR)']
      : ['After (this PR)'];
if (headings.length !== trees.length) {
    fail(`--headings needs ${trees.length} names, got "${args.headings}"`);
}

for (const { label, root } of trees) {
    for (const file of [
        'packages/dockview-core/dist/dockview-core.js',
        'packages/dockview-core/dist/styles/dockview.css',
    ]) {
        if (!existsSync(join(root, file))) {
            fail(
                `${label} tree ${root} has no ${file}. Build it there with:\n` +
                    `  (cd ${root} && ${BUILD_CMD})`
            );
        }
    }
    if (
        !existsSync(
            join(
                root,
                'packages/dockview-enterprise/dist/dockview-enterprise.js'
            )
        )
    ) {
        console.warn(
            `dockview: ${label} tree has no dockview-enterprise bundle; ` +
                'enterprise features will be missing from that shot'
        );
    }
}

// Print each tree's dockview-core bundle checksum, so it is visible that the
// trees really differ (a stale build or the wrong tree shows up here).
for (const tree of trees) {
    const bytes = readFileSync(
        join(tree.root, 'packages/dockview-core/dist/dockview-core.js')
    );
    tree.sum = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
    console.log(
        `${tree.label}: dockview-core.js sha256 ${tree.sum}, ` +
            `${(bytes.length / 1024).toFixed(0)} KiB (${tree.root})`
    );
}
if (trees.length === 2 && trees[0].sum === trees[1].sum) {
    console.warn(
        'dockview: before and after have identical dockview-core bundles; ' +
            'check that each tree is built and that --before points at ' +
            'the right tree'
    );
}

// Each URL prefix serves one directory: the page, the setup module's folder
// and every tree, so trees anywhere on disk can be compared.
const mounts = {
    '/page/': join(REPO_ROOT, 'e2e/fixtures'),
    '/setup/': dirname(setupFile),
};
for (const { label, root } of trees) {
    mounts[`/${label}/`] = root;
}
const types = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
};

const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const prefix = Object.keys(mounts).find((p) => path.startsWith(p));
    const base = prefix && mounts[prefix];
    const file = base && resolve(base, path.slice(prefix.length));
    if (!file || !(file === base || file.startsWith(base + sep))) {
        res.writeHead(404).end();
        return;
    }
    if (!existsSync(file) || !statSync(file).isFile()) {
        res.writeHead(404).end();
        return;
    }
    res.writeHead(200, {
        'content-type': types[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
    });
    createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

mkdirSync(outDir, { recursive: true });
// PLAYWRIGHT_CHROMIUM_EXECUTABLE: a preinstalled Chromium, as in
// playwright.config.ts, when the repo's Playwright browser isn't installed.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const browser = await chromium
    .launch(executablePath ? { executablePath } : undefined)
    .catch((e) => {
        server.close();
        fail(
            `could not launch Chromium (${e.message.split('\n')[0]}). Run ` +
                '`yarn playwright install chromium`, or set ' +
                'PLAYWRIGHT_CHROMIUM_EXECUTABLE to a Chromium binary.'
        );
    });
const shots = [];
let failure;
try {
    const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: 2,
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    for (const theme of themes) {
        for (const { label } of trees) {
            const query = new URLSearchParams({
                root: `/${label}`,
                setup: `/setup/${basename(setupFile)}`,
            });
            if (theme) {
                query.set('theme', theme);
            }
            errors.length = 0;
            await page.goto(`${origin}/page/screenshot.html?${query}`);
            await page.waitForFunction(
                () => window.__shot.ready || window.__shot.error
            );
            const error = await page.evaluate(() => window.__shot.error);
            if (error || errors.length) {
                throw new Error(
                    `${label} ${theme || 'default'}: ${error ?? errors.join('; ')}`
                );
            }
            await page.waitForTimeout(wait);
            const file = join(
                outDir,
                `${name}-${theme || 'default'}-${label}.png`
            );
            await page.screenshot({ path: file });
            shots.push({ theme, label, file });
            console.log(file);
        }
    }
} catch (e) {
    failure = e.message;
} finally {
    await browser.close();
    server.close();
}
if (failure) {
    fail(failure);
}

// Markdown for the PR description: one row per theme, one column per tree.
// The leading "Case" column lets tables from several runs share one header.
const baseUrl = (args['base-url'] ?? 'BASE_URL').replace(/\/$/, '');
const rows = [
    `| Case | ${headings.join(' | ')} |`,
    `| --- | ${headings.map(() => '---').join(' | ')} |`,
    ...themes.map((theme) => {
        const cells = trees.map(({ label }) => {
            const shot = shots.find(
                (s) => s.theme === theme && s.label === label
            );
            return `<img src="${baseUrl}/${basename(shot.file)}" width="420">`;
        });
        const caseName = themes.length > 1 ? `${name} (${theme})` : name;
        return `| ${caseName} | ${cells.join(' | ')} |`;
    }),
];
console.log(`\n${rows.join('\n')}`);
if (!args['base-url']) {
    console.log(
        '\nReplace BASE_URL once the PNGs are committed and pushed: the ' +
            'raw.githubusercontent.com URL of their folder, pinned to that ' +
            'commit SHA (or re-run with --base-url).'
    );
}
