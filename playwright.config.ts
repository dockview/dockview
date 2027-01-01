import { defineConfig, devices } from '@playwright/test';

/** Specs that drag, run on both drag backends (see `e2e/tests/dragModes.ts`). */
const DRAG_SPECS = [
    'always-panel-collapsed-edge',
    'auto-edge-groups',
    'close-empty-groups',
    'dnd-compass',
    'dnd-docking',
    'dnd-layout-edge',
    'drag-source-removed',
    'drop-lands-where-shown',
    'drop-position-resolver',
    'layout-history-drags',
    'multi-row-tabs',
    'painted-frames',
];

/**
 * Cross-window end-to-end harness. jsdom cannot model a second `document`
 * (the unit-test `setupMockWindow` mock reuses the main one), so popout /
 * cross-window behaviour — focus routing, per-window listeners, per-window
 * live regions — can only be verified in a real browser. This config drives a
 * static fixture page (built UMD bundles) in headless Chromium.
 *
 * Prerequisite: the UMD bundles must exist —
 *   yarn nx run-many -t build:bundle -p dockview-core dockview dockview-enterprise dockview-react
 * then `yarn test:e2e`. See e2e/README.md for the Vue one.
 */
export default defineConfig<{ dnd: 'pointer' | undefined }>({
    testDir: './e2e/tests',
    globalSetup: './e2e/globalSetup.ts',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    reporter: 'list',
    use: {
        baseURL: 'http://localhost:4321',
        headless: true,
        trace: 'on-first-retry',
        // Allow a pre-installed browser to be used when the CI image ships a
        // Chromium that does not match the version Playwright would download
        // (opt-in; no effect when the env var is unset).
        launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
            ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
            : undefined,
    },
    projects: [
        { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
        {
            name: 'chromium-pointer',
            testMatch: DRAG_SPECS.map((name) => `**/${name}.spec.ts`),
            use: { ...devices['Desktop Chrome'], dnd: 'pointer' },
        },
        // WebKit is opt-in (`PLAYWRIGHT_WEBKIT=1`, after
        // `yarn playwright install webkit`): a few behaviours are engine
        // specific — WebKit starts a text selection from a mousedown on a
        // `user-select: none` element unless it is also natively draggable,
        // which Chromium never does — and only reproduce there. Not every
        // spec passes on it: the HTML5-backend specs need a native drop
        // WebKit's automation does not complete.
        ...(process.env.PLAYWRIGHT_WEBKIT
            ? [{ name: 'webkit', use: { ...devices['Desktop Safari'] } }]
            : []),
    ],
    webServer: {
        // Zero-dependency static server over the repo root so the fixture can
        // load the built bundles and the popout target by absolute path.
        command: 'python3 -m http.server 4321',
        url: 'http://localhost:4321/e2e/fixtures/index.html',
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
    },
});
