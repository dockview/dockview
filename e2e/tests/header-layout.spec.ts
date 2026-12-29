import { test, expect } from '@playwright/test';

/**
 * Every way of arranging a group's header keeps to the same rules: its parts
 * stay inside it, none covers another, and the content starts where it ends.
 */
const POSITIONS = ['top', 'bottom', 'left', 'right'] as const;
const MODES = {
  'one strip': '',
  'pinned row': '?pinned=separate-row',
  'wrapped tabs': '?overflow=wrap',
  'wrapped tabs and pinned row': '?overflow=wrap&pinned=separate-row',
};
const TAB_COUNTS = [4, 24];
const THEMES = ['abyss', 'abyssSpaced'];

for (const [theme, mode, position, count] of THEMES.flatMap((theme) =>
  Object.keys(MODES).flatMap((mode) =>
    POSITIONS.flatMap((position) =>
      TAB_COUNTS.map((count) => [theme, mode, position, count] as const),
    ),
  ),
)) {
  test(`${theme}: ${mode}, header on the ${position}, ${count} tabs`, async ({
    page,
  }) => {
    const query = MODES[mode as keyof typeof MODES] || '?';
    await page.goto(`/e2e/fixtures/index.html${query}&theme=${theme}`);
    await page.waitForFunction(() => (window as any).__ready === true);
    await page.evaluate(
      ([position, count]) => {
        const api = (window as any).__dockview;
        for (let i = 0; i < Number(count); i++) {
          api.addPanel({
            id: `panel ${i}`,
            component: 'default',
          });
        }
        api.panels[0].api.setPinned(true);
        api.panels[1].api.setPinned(true);
        api.panels[0].group.api.setHeaderPosition(position);
      },
      [position, count],
    );

    await expect(async () => {
      const problems = await page.evaluate((position) => {
        const group = document.querySelector('.dv-groupview')!;
        const header = group.querySelector('.dv-tabs-and-actions-container')!;
        const outer = header.getBoundingClientRect();
        const content = group
          .querySelector('.dv-content-container')!
          .getBoundingClientRect();
        const problems: string[] = [];
        const parts = [...header.children].map((element) => ({
          name: element.className.split(' ')[0],
          rect: element.getBoundingClientRect(),
          isEmpty: element.childElementCount === 0,
        }));
        const isRail = position === 'left' || position === 'right';
        for (const { name, rect } of parts) {
          if (
            rect.left < outer.left - 1 ||
            rect.right > outer.right + 1 ||
            rect.top < outer.top - 1 ||
            rect.bottom > outer.bottom + 1
          ) {
            problems.push(`${name} leaves the header`);
          }
        }
        // an actions container with nothing in it takes no room along the header
        problems.push(
          ...parts
            .filter(
              ({ name, rect, isEmpty }) =>
                isEmpty &&
                name.endsWith('-actions-container') &&
                (isRail ? rect.height : rect.width) > 1,
            )
            .map(({ name }) => `${name} is empty but takes room`),
        );
        parts.forEach((a, i) => {
          for (const b of parts.slice(i + 1)) {
            const x =
              Math.min(a.rect.right, b.rect.right) -
              Math.max(a.rect.left, b.rect.left);
            const y =
              Math.min(a.rect.bottom, b.rect.bottom) -
              Math.max(a.rect.top, b.rect.top);
            if (x > 1 && y > 1) {
              problems.push(`${a.name} covers ${b.name}`);
            }
          }
        });
        for (const tab of header.querySelectorAll('.dv-pinned-tab')) {
          const rect = tab.getBoundingClientRect();
          const row = tab.parentElement!.getBoundingClientRect();
          if (
            rect.left < row.left ||
            rect.right > row.right ||
            rect.top < row.top ||
            rect.bottom > row.bottom
          ) {
            problems.push('a pinned tab leaves its row');
          }
        }
        // wrapped tabs are all in view, others may scroll
        for (const tab of header.querySelectorAll(
          '.dv-tabs-container--wrap > .dv-tab:not(.dv-tab--pinned)',
        )) {
          const rect = tab.getBoundingClientRect();
          if (
            rect.left < outer.left - 1 ||
            rect.right > outer.right + 1 ||
            rect.top < outer.top - 1 ||
            rect.bottom > outer.bottom + 1
          ) {
            problems.push(`${tab.textContent} is cut off`);
          }
        }
        // the lines of tabs fill the header's depth
        const depth = (rects: DOMRect[]) =>
          isRail
            ? Math.max(...rects.map((r) => r.right)) -
              Math.min(...rects.map((r) => r.left))
            : Math.max(...rects.map((r) => r.bottom)) -
              Math.min(...rects.map((r) => r.top));
        const used = depth(
          [...header.querySelectorAll('.dv-tab, .dv-pinned-tab')]
            .map((tab) => tab.getBoundingClientRect())
            .filter((rect) => rect.width > 0),
        );
        const spare = (isRail ? outer.width : outer.height) - used;
        if (spare > 20) {
          problems.push(`${spare}px of the header is empty`);
        }
        const gap = {
          top: content.top - outer.bottom,
          bottom: outer.top - content.bottom,
          left: content.left - outer.right,
          right: outer.left - content.right,
        }[position as string]!;
        if (Math.abs(gap) > 1) {
          problems.push(`content is ${gap}px off the header`);
        }
        return problems;
      }, position);
      expect(problems).toEqual([]);
    }).toPass({ timeout: 2000 });
  });
}
