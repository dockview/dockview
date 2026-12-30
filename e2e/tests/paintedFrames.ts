import { expect, type Page } from '@playwright/test';

/**
 * Run `action`, checking every frame painted until the layout has been still
 * for a few of them: each group in the main window must show its active panel,
 * and that panel must fill the group's content area. Catches what a check of
 * the settled layout cannot, such as a panel missing for a single frame.
 *
 * The page must expose its dockview as `window.__dockview`, and each panel's
 * content must be a `.dv-test-panel` whose text is the panel's id.
 */
export async function expectPaintedInEveryFrame(
    page: Page,
    action: () => Promise<unknown>
): Promise<void> {
    await page.evaluate(() => {
        const w = window as any;
        const problems: string[] = [];
        const state = { frames: 0, still: 0, last: '', stop: false, problems };
        w.__painted = state;

        const read = () => {
            const boxes: string[] = [];
            const contents = Array.from(
                document.querySelectorAll<HTMLElement>('.dv-test-panel')
            );
            for (const group of w.__dockview.groups) {
                const id = group.activePanel?.id;
                const area = group.element.querySelector(
                    '.dv-content-container'
                );
                if (!id || !area || group.element.ownerDocument !== document) {
                    continue;
                }
                const a = area.getBoundingClientRect();
                if (
                    !area.checkVisibility({ visibilityProperty: true }) ||
                    a.width < 1 ||
                    a.height < 1
                ) {
                    continue; // collapsed, or behind a maximized group
                }
                const rect = (r: DOMRect) =>
                    [r.x, r.y, r.width, r.height].map(Math.round).join();
                boxes.push(`${id}@${rect(a)}`);

                const content = contents.find((el) => el.textContent === id);
                if (!content?.checkVisibility({ visibilityProperty: true })) {
                    problems.push(`frame ${state.frames}: ${id} not shown`);
                    continue;
                }
                const c = content.getBoundingClientRect();
                if (
                    Math.abs(c.x - a.x) > 1 ||
                    Math.abs(c.y - a.y) > 1 ||
                    Math.abs(c.width - a.width) > 1 ||
                    Math.abs(c.height - a.height) > 1
                ) {
                    problems.push(
                        `frame ${state.frames}: ${id} at ${rect(c)}, ` +
                            `its group's content area at ${rect(a)}`
                    );
                }
            }
            return boxes.join(' ');
        };

        // A resize observer runs after a frame's callbacks and layout, right
        // before its paint. The newest one runs last.
        const probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;height:1px;visibility:hidden';
        document.body.appendChild(probe);
        const observer = new ResizeObserver(() => {
            const now = read();
            state.still = now === state.last ? state.still + 1 : 0;
            state.last = now;
            state.frames++;
        });
        observer.observe(probe);
        const onFrame = () => {
            if (state.stop) {
                observer.disconnect();
                probe.remove();
                return;
            }
            probe.style.width = `${1 + (state.frames % 2)}px`;
            requestAnimationFrame(onFrame);
        };
        requestAnimationFrame(onFrame);
    });

    await action();

    const problems = await page.evaluate(async () => {
        const state = (window as any).__painted;
        const from = state.frames;
        while (state.frames < from + 5 || state.still < 5) {
            await new Promise(requestAnimationFrame);
        }
        state.stop = true;
        return state.problems as string[];
    });
    expect(problems).toEqual([]);
}
