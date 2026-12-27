import { readdirSync, readFileSync } from 'fs';
import { join, relative, sep } from 'path';

/** DOM events a person causes. A listener for one of these is inventoried. */
export const INPUT_EVENTS: readonly string[] = [
    'keydown',
    'keyup',
    'keypress',
    'beforeinput',
    'input',
    'change',
    'click',
    'dblclick',
    'auxclick',
    'contextmenu',
    'mousedown',
    'mouseup',
    'mousemove',
    'mouseenter',
    'mouseleave',
    'mouseover',
    'mouseout',
    'pointerdown',
    'pointerup',
    'pointermove',
    'pointercancel',
    'pointerenter',
    'pointerleave',
    'pointerover',
    'pointerout',
    'touchstart',
    'touchmove',
    'touchend',
    'touchcancel',
    'wheel',
    'dragstart',
    'drag',
    'dragend',
    'dragenter',
    'dragover',
    'dragleave',
    'drop',
    'focus',
    'blur',
    'focusin',
    'focusout',
    'selectstart',
];

/**
 * Calls to the helpers that add input listeners whose event names live inside
 * the helper, so a call site adds listeners without naming an event. Each
 * call site is inventoried as well as the helper's own listeners.
 */
export const INPUT_HELPERS: readonly string[] = [
    // dismissableLayer.ts: Escape keydown, outside pointerdown, focusin
    'createDismissableLayer(',
    // dnd/pointer/longPress.ts: pointerdown, then contextmenu at the target
    'new LongPressDetector(',
    // dnd/pointer/pointerDragSource.ts and pointerDragController.ts
    'new PointerDragSource(',
    'new PointerDragController(',
    // dnd/backend.ts: drag sources, drop targets and forwarders
    '.createDragSource(',
    '.createDropTarget(',
    '.createDropForwarder(',
    // dnd/droptarget.ts: a drop target, through its DragAndDropObserver
    'new Droptarget(',
    // dockview/components/titlebar/groupDragSource.ts: a group drag source
    'new GroupDragSource(',
    // dockviewComponent.ts: an edge drop target, through .createDropTarget(
    '.createEdgeDropTarget(',
    // dnd/dnd.ts and dnd/dropForwarder.ts
    'new DragAndDropObserver(',
    'new Html5DropForwarder(',
    'new PointerDropForwarder(',
    // overlay/overlay.ts: resize handles; drag, shift+drag and raise on press
    'new Overlay(',
    '.setupDrag(',
    // scrollbar.ts: wheel and thumb drag
    'new Scrollbar(',
    // splitview/splitview.ts: sashes
    'new Splitview(',
    // dom.ts: focus and blur; selectstart during a drag
    'trackFocus(',
    'disableTextSelection(',
    // shadowDom.ts: listeners on each document and shadow root
    'bindDocumentListeners(',
    'bindShadowRootListeners(',
    // dockview/keybindingService.ts: shortcuts, and modes that get every key
    'keybindingService?.register(',
    'keybindingService?.enterMode(',
];

/** Why an occurrence of an input event name is not a row. */
export type OutOfScope = { readonly outOfScope: string };

export function out(reason: string): OutOfScope {
    return { outOfScope: reason };
}

/**
 * One occurrence of an input event name: the id of the row that covers it,
 * the ids of several rows when one listener serves them, or why it is out of
 * scope.
 */
export type InventoryEntry = string | readonly string[] | OutOfScope;

/** Entries by file (relative to the package's `src`), then by event or helper. */
export type Inventory = Readonly<
    Record<string, Readonly<Record<string, readonly InventoryEntry[]>>>
>;

function sourceFiles(dir: string): string[] {
    const files: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name !== '__tests__') {
                files.push(...sourceFiles(path));
            }
        } else if (/\.tsx?$/.test(entry.name) && !/\.d\.ts$/.test(entry.name)) {
            files.push(path);
        }
    }
    return files;
}

function stripComments(source: string): string {
    return source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
}

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Counts, per `file event`, the quoted input event names in the source under
 * `srcDir` (comments and `removeEventListener` calls excluded), and per
 * `file helper` the calls to each of {@link INPUT_HELPERS} (their
 * definitions excluded). A listener added directly names its event as a
 * literal (in the call, a `{ type: 'keydown' }` spec, or an array of event
 * names); one added through a helper shows up as a call to the helper.
 */
export function scanInputEvents(srcDir: string): Map<string, number> {
    const names = INPUT_EVENTS.join('|');
    const literal = new RegExp(`['"](${names})['"]`, 'g');
    const removal = new RegExp(
        `removeEventListener\\(\\s*['"](${names})['"]`,
        'g'
    );
    const helper = new RegExp(
        `(?<!function )(${INPUT_HELPERS.map(escapeRegExp).join('|')})`,
        'g'
    );
    const counts = new Map<string, number>();
    const count = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
    for (const path of sourceFiles(srcDir)) {
        const file = relative(srcDir, path).split(sep).join('/');
        const source = stripComments(readFileSync(path, 'utf8')).replace(
            removal,
            ''
        );
        for (const match of source.matchAll(literal)) {
            count(`${file} ${match[1]}`);
        }
        for (const match of source.matchAll(helper)) {
            count(`${file} ${match[1]}`);
        }
    }
    return counts;
}

/** The same `file event` counts, from the checked-in inventory. */
export function countInventory(inventory: Inventory): Map<string, number> {
    const counts = new Map<string, number>();
    for (const [file, events] of Object.entries(inventory)) {
        for (const [event, entries] of Object.entries(events)) {
            counts.set(`${file} ${event}`, entries.length);
        }
    }
    return counts;
}

/** The row ids the inventory names. */
export function rowsOf(inventory: Inventory): Set<string> {
    const rows = new Set<string>();
    for (const events of Object.values(inventory)) {
        for (const entries of Object.values(events)) {
            for (const entry of entries) {
                if (typeof entry === 'string') {
                    rows.add(entry);
                } else if (Array.isArray(entry)) {
                    for (const id of entry) {
                        rows.add(id);
                    }
                }
            }
        }
    }
    return rows;
}

/** `scan` and `inventory` as sorted `file event ×n` lines, for a diff. */
export function asLines(counts: Map<string, number>): string[] {
    return [...counts]
        .map(([key, n]) => `${key} ×${n}`)
        .sort((a, b) => a.localeCompare(b));
}
