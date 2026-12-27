import {
    bindDocumentListeners,
    bindShadowRootListeners,
    getActiveElement,
    DockviewCompositeDisposable as CompositeDisposable,
    DockviewGroupPanel,
    DockviewKeyBinding,
    DockviewKeybindings,
    KeyboardNavigationOptions,
    KeyCommand,
    KeyCommandModule,
    defineModule,
    eventOrigin,
    IKeyboardNavigationHost,
    IKeyboardNavigationService,
    type DockviewModule,
    isElement,
    isInPopover,
} from 'dockview';
import { readKeyboardNavigation } from './keyboardShared';

const DEFAULT_KEYMAP = {
    nextTab: 'ctrl+]',
    prevTab: 'ctrl+[',
    focusNextGroup: 'f6',
    focusPrevGroup: 'shift+f6',
    // Shift changes this key's `KeyboardEvent.key` on some layouts (US, UK).
    focusTabs: ['ctrl+shift+\\', 'ctrl+shift+|'],
    // A Ctrl-based combo that steers clear of OS/browser-reserved shortcuts
    // (unlike, say, `ctrl+shift+p`, which is Firefox's private-window key), and
    // whose key is unchanged by Shift so it matches reliably across keyboard
    // layouts. Rebindable via `keymap.togglePin`.
    togglePin: 'ctrl+shift+enter',
} satisfies Partial<DockviewKeybindings>;

/**
 * Keyboard navigation & focus management: operate the dock without a mouse.
 * Opt-in via `keyboardNavigation`, with a rebindable {@link DockviewKeybindings}
 * keymap.
 *
 * - **Switch tab** (`Ctrl+]` / `Ctrl+[`): cycle the focused group's tabs.
 * - **Focus group** (`F6` / `Shift+F6`): move focus to the next / previous
 *   group in sequence.
 * - **Focus the tab strip** (`Ctrl+Shift+\`): jump focus from panel content to
 *   the active group's tab strip (the strip's roving-tabindex takes over).
 * - **Toggle pin** (`Ctrl+Shift+Enter`): pin / unpin the active panel's tab.
 *   Inert unless the pinned-tabs feature is enabled.
 * - **Floating `Esc`**: `Esc` inside a floating group returns focus to the
 *   control that had it before entering the float (polite: bubble phase,
 *   respects `defaultPrevented`, so panel content keeps `Esc`).
 * - **Floating Tab-containment**: Tab wraps within the floating group so focus
 *   doesn't leak to the grid behind it.
 *
 * The shortcuts are key commands, which core dispatches. The floating-group
 * keys act on the element that has focus, so they are listened for here.
 */
export class KeyboardNavigationService
    extends CompositeDisposable
    implements IKeyboardNavigationService
{
    /** By document: focus can't be moved to another window. */
    private readonly _lastNonFloatFocus = new WeakMap<Document, HTMLElement>();

    constructor(private readonly host: IKeyboardNavigationHost) {
        super();

        // Remember the last control focused anywhere in this dock (outside any
        // float) so Esc inside a floating group can return focus to its
        // invoking control. Observe-only; it never consumes.
        const onFocusIn = (e: Event): void => {
            const t = eventOrigin(e, this.host.rootElement);
            if (
                isElement(t) &&
                this.host.ownsElement(t) &&
                !isInPopover(t) &&
                !this._floatAround(t)
            ) {
                this._lastNonFloatFocus.set(t.ownerDocument, t);
            }
        };
        // A dock inside a shadow root: focus moves within the root never reach
        // the document, so track them on the root too. `onFocusIn` is
        // idempotent, so an event seen by both listeners is harmless.
        const shadowFocus = bindShadowRootListeners(
            () => host.rootElement,
            [{ type: 'focusin', handler: onFocusIn, capture: true }]
        );
        // Focus entering the root from outside does reach the document, so
        // re-check the root there (before any intra-root move) in case the
        // dock was mounted into a shadow root after construction.
        const onDocumentFocusIn = (e: Event): void => {
            shadowFocus.sync();
            onFocusIn(e);
        };

        // Esc-from-float restore runs in the bubble phase and respects
        // defaultPrevented, so panel content that uses Esc keeps priority.
        const onEscape = (e: Event): void =>
            this._onFloatingEscape(e as KeyboardEvent);
        // The float's Tab trap also runs in the bubble phase, so a field
        // that uses Tab itself (a code editor indenting) prevents it first.
        // Content that stops the event's propagation opts out too: no phase
        // runs after content handlers and before the browser moves focus.
        const onTab = (e: Event): void =>
            this._onFloatingTab(e as KeyboardEvent);

        const keyCommands = host.keyCommandService;
        if (keyCommands) {
            this.addDisposables(
                keyCommands.useKeymap((id) => this._keysFor(id)),
                keyCommands.register(this._createCommands())
            );
        }

        this.addDisposables(
            shadowFocus,
            bindDocumentListeners(host, [
                { type: 'focusin', handler: onDocumentFocusIn, capture: true },
                { type: 'keydown', handler: onEscape, capture: false },
                { type: 'keydown', handler: onTab, capture: false },
            ])
        );
    }

    private _createCommands(): KeyCommand[] {
        const command = (
            id: keyof typeof DEFAULT_KEYMAP,
            run: () => void,
            inTextFields = false
        ): KeyCommand => ({
            id,
            keys: DEFAULT_KEYMAP[id],
            inTextFields,
            isEnabled: () => !!this._nav,
            run,
        });
        return [
            // These work from a text field too, so focus can always leave it.
            command('focusNextGroup', () => this._cycleGroup(false), true),
            command('focusPrevGroup', () => this._cycleGroup(true), true),
            command('nextTab', () => this._switchTab(false)),
            command('prevTab', () => this._switchTab(true)),
            command('focusTabs', () => this._focusTabs()),
            command('togglePin', () => this._togglePin()),
        ];
    }

    /** A mode, such as a keyboard move, gets every key while it runs. */
    private get _isModeActive(): boolean {
        return this.host.keyCommandService?.isModeActive ?? false;
    }

    private _onFloatingEscape(e: KeyboardEvent): void {
        if (
            !this._nav ||
            this._isModeActive ||
            e.defaultPrevented ||
            e.key !== 'Escape'
        ) {
            return;
        }
        const target = eventOrigin(e, this.host.rootElement);
        if (!isElement(target)) {
            return;
        }
        // Only when focus is inside one of *this* dock's floating groups
        // (in any window).
        const float = this._floatAround(target);
        if (!float) {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        this._returnFocusFromFloat(float);
    }

    /** Trap Tab within a floating group so focus doesn't leak to the grid
     *  behind it (the float is non-modal, but its Tab order should be). */
    private _onFloatingTab(e: KeyboardEvent): void {
        if (
            !this._nav ||
            this._isModeActive ||
            e.defaultPrevented ||
            e.key !== 'Tab'
        ) {
            return;
        }
        this._trapFloatTab(e);
    }

    /**
     * Keep Tab inside the floating group that holds focus: at the last tabbable
     * Tab wraps to the first, at the first Shift+Tab wraps to the last. No-op
     * outside a float.
     */
    private _trapFloatTab(e: KeyboardEvent): void {
        const target = eventOrigin(e, this.host.rootElement);
        if (!isElement(target)) {
            return;
        }
        const float = this._floatAround(target);
        if (!float) {
            return;
        }
        // Always manage Tab inside a float, never only at the boundary: focus
        // often sits on non-tabbable plumbing (the content container, which is
        // tabindex="-1"), and the browser's default Tab from there escapes to
        // the grid behind. Drive the cursor through the float's tabbables
        // ourselves and swallow the default so it can't leak out.
        e.preventDefault();
        const tabbables = this._tabbables(float);
        if (tabbables.length === 0) {
            return;
        }
        const active = getActiveElement(float);
        const index = active ? tabbables.indexOf(active as HTMLElement) : -1;
        const n = tabbables.length;
        const step = e.shiftKey ? -1 : 1;
        let next = index === -1 && e.shiftKey ? n : index;
        // A control that is hidden, such as one in a hidden group, doesn't take
        // focus: go on to the next one that does.
        for (let i = 0; i < n; i++) {
            next = (next + step + n) % n;
            if (this._tryFocus(tabbables[next])) {
                return;
            }
        }
    }

    private _tryFocus(element: HTMLElement): boolean {
        element.focus();
        const root = element.getRootNode() as Document | ShadowRoot;
        return root.activeElement === element;
    }

    private _tabbables(root: Element): HTMLElement[] {
        const nodes = root.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), ' +
                'select:not([disabled]), textarea:not([disabled]), [tabindex]'
        );
        // tabIndex >= 0 keeps naturally-focusable controls and roving anchors
        // (the active tab) while dropping tabindex="-1" plumbing (content
        // containers, inactive tabs).
        return Array.from(nodes).filter((el) => el.tabIndex >= 0);
    }

    /** The floating group of this dock that `element` is in. Not by its role:
     *  panel content can have dialogs of its own. */
    private _floatAround(element: Element): Element | undefined {
        const float = element.closest('.dv-resize-container');
        return float && this.host.ownsElement(float) ? float : undefined;
    }

    private _returnFocusFromFloat(float: Element): void {
        const prev = this._lastNonFloatFocus.get(float.ownerDocument);
        if (
            prev &&
            prev.isConnected &&
            this.host.ownsElement(prev) &&
            // it can have moved to another window or into a float since
            prev.ownerDocument === float.ownerDocument &&
            !this._floatAround(prev) &&
            this._tryFocus(prev)
        ) {
            return;
        }
        // Invoking control is gone or hidden, so fall back to a grid group's content.
        this.host.groups
            .find((g) => g.api.location.type === 'grid' && g.api.isVisible)
            ?.model.focusContent();
    }

    private get _nav(): KeyboardNavigationOptions | undefined {
        return readKeyboardNavigation(this.host.options);
    }

    /** Covers the commands of other modules too. */
    private _keysFor(id: string): DockviewKeyBinding | undefined {
        return this._nav?.keymap?.[id as keyof DockviewKeybindings];
    }

    // --- navigation (uses the public group API + the adjacentGroup primitive) ---

    private _focusTabs(): void {
        // Jump from panel content to the active group's tab strip; the
        // tablist's own roving-tabindex handler takes over from there.
        this.host.activeGroup?.model.focusActiveTab();
    }

    private _togglePin(): void {
        // Inert unless the pinned-tabs feature is enabled; the binding is dead
        // weight without it. (`setPinned` is itself gated in core, but guarding
        // here also skips the needless refocus below when nothing can change.)
        if (!this.host.options.pinnedTabs?.enabled) {
            return;
        }
        const panel = this.host.activePanel;
        if (!panel) {
            return;
        }
        panel.api.setPinned(!panel.api.isPinned);
        // Pinning re-orders the strip (pinned-first), which can strand focus on
        // <body>; return it to the active content.
        this.host.activeGroup?.model.focusContent();
    }

    private _switchTab(reverse: boolean): void {
        const group = this.host.activeGroup;
        if (!group) {
            return;
        }
        if (reverse) {
            group.model.moveToPrevious();
        } else {
            group.model.moveToNext();
        }
        // Keep DOM focus inside the dock: switching hides the previously
        // focused content, which would otherwise drop focus to <body> and
        // leave the keymap unable to see the next key.
        group.model.focusContent();
    }

    private _cycleGroup(reverse: boolean): void {
        const current = this.host.activeGroup;
        const target = current
            ? this.host.adjacentGroup(current, reverse)
            : this.host.groups.find((g) => g.api.isVisible);
        this._focusGroup(target);
    }

    private _focusGroup(target: DockviewGroupPanel | undefined): void {
        if (!target) {
            return;
        }
        target.api.setActive();
        target.model.focusContent();
    }
}

export const KeyboardNavigationModule: DockviewModule<IKeyboardNavigationHost> =
    defineModule<'keyboardNavigationService', IKeyboardNavigationHost>({
        name: 'KeyboardNavigation',
        options: ['keyboardNavigation'],
        serviceKey: 'keyboardNavigationService',
        create: (host) => new KeyboardNavigationService(host),
        dependsOn: [KeyCommandModule],
    });
