import { test, expect, Page } from '@playwright/test';

/**
 * Cross-window keyboard docking: the keyboard services attach their listeners to
 * each popout document and gate on `ownsElement`, so `Ctrl+M` docking can be
 * driven from *inside* a popped-out window — and its narration routes to that
 * window's live region. None of this is reachable in jsdom (the mock popout
 * shares the main document, so there is no second window to listen on).
 */
test.describe('cross-window keyboard docking', () => {
    const popout = async (page: Page, context) => {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => {
            (window as any).__dv.addPanel('alpha');
            (window as any).__dv.addPanel('beta'); // beta active, same group
        });
        const [win] = await Promise.all([
            context.waitForEvent('page'),
            page.evaluate(() => (window as any).__dv.popoutActiveGroup()),
        ]);
        await (win as Page).waitForLoadState();
        return win as Page;
    };

    test('Ctrl+M inside a popout narrates into the popout and Esc cancels there', async ({
        page,
        context,
    }) => {
        const win = await popout(page, context);

        // Activate + focus a panel in the popout, then arm keyboard docking
        // with a keystroke made *in the popout document*.
        await win.locator('.dv-test-panel').first().click();
        await win.keyboard.press('Control+m');

        // The keydown was seen by the popout's own listener (not the opener's),
        // passed the cross-document `ownsElement` gate, and the narration routed
        // to the popout's live region.
        await expect(win.locator('.dv-live-region')).toContainText(
            'Moving beta'
        );

        await win.keyboard.press('Escape');
        await expect(win.locator('.dv-live-region')).toHaveText(
            'Move cancelled.'
        );
    });

    test('the on-screen docking hint appears in the popout it was armed in, not the opener', async ({
        page,
        context,
    }) => {
        const win = await popout(page, context);

        await win.locator('.dv-test-panel').first().click();
        await win.keyboard.press('Control+m');

        // The narration routes to the popout (already covered above). The
        // visible on-screen hint must follow: a keyboard user working inside the
        // popout needs to see the guidance in the window they are looking at.
        await expect(win.locator('.dv-keyboard-docking-hint')).toContainText(
            'Moving beta'
        );
        // And it must NOT appear in the opener window.
        await expect(page.locator('.dv-keyboard-docking-hint')).toHaveCount(0);

        await win.keyboard.press('Escape');
    });

    test('a keyboard split committed inside a popout acts on the popout group', async ({
        page,
        context,
    }) => {
        const win = await popout(page, context);

        // Popping out leaves a placeholder group in the main grid, so capture
        // the starting count rather than assume it.
        const before = await page.evaluate(() =>
            (window as any).__dv.groupCount()
        );

        await win.locator('.dv-test-panel').first().click();
        await win.keyboard.press('Control+m'); // arm: target = own group
        await win.keyboard.press('Enter'); // choose this group -> edge phase
        await win.keyboard.press('ArrowLeft'); // left edge (split)
        await win.keyboard.press('Enter'); // commit

        // The split ran inside the popout's own gridview: beta is now its own
        // group, so the component reports exactly one more group than before.
        await expect
            .poll(() => page.evaluate(() => (window as any).__dv.groupCount()))
            .toBe(before + 1);
        await expect(win.locator('.dv-live-region')).toContainText('beta');
    });

    test('shortcuts work from an element created in the popout', async ({
        page,
        context,
    }) => {
        const win = await popout(page, context);
        // What a framework renders in a popout belongs to that window's
        // classes, not the opener's.
        await win.evaluate(() => {
            const button = document.createElement('button');
            button.id = 'created-in-popout';
            button.textContent = 'button';
            document.querySelector('.dv-content-container')!.append(button);
        });

        await win.locator('#created-in-popout').focus();
        await win.keyboard.press('Control+m');
        await expect(win.locator('.dv-live-region')).toContainText(
            'Moving beta'
        );
        await win.keyboard.press('Escape');
    });

    test("Esc in an app's own dialog in the popout is left to the app", async ({
        page,
        context,
    }) => {
        const win = await popout(page, context);
        await win.evaluate(() => {
            const dialog = document.createElement('div');
            dialog.setAttribute('role', 'dialog');
            dialog.innerHTML = '<input id="field">';
            document.querySelector('.dv-content-container')!.append(dialog);
            window.addEventListener('keydown', (event) => {
                if (event.key === 'Escape') {
                    dialog.dataset.escaped = '';
                }
            });
        });

        await win.locator('#field').focus();
        await win.keyboard.press('Escape');
        await expect(win.locator('[data-escaped]')).toHaveCount(1);
        await expect(win.locator('#field')).toBeFocused();
    });

    test('Esc in a floating group returns focus within its own window', async ({
        page,
        context,
    }) => {
        await page.goto('/e2e/fixtures/index.html');
        await page.waitForFunction(() => (window as any).__ready === true);
        await page.evaluate(() => {
            const dv = (window as any).__dv;
            dv.setupFloating();
            dv.addPanelAt('beta', 'right');
        });
        const [win] = await Promise.all([
            context.waitForEvent('page'),
            page.evaluate(() => (window as any).__dv.popoutActiveGroup()),
        ]);
        await win.waitForLoadState();

        const invoker = page.locator('.dv-tab', { hasText: 'main' });
        await invoker.focus();
        await win.bringToFront();
        await win.locator('.dv-tab').first().focus();
        await page.bringToFront();
        await page.locator('.dv-resize-container .dv-tab').first().focus();
        await page.keyboard.press('Escape');
        await expect(invoker).toBeFocused();
    });
});
