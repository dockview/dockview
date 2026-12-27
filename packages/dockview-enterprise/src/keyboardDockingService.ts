import {
    DockviewCompositeDisposable as CompositeDisposable,
    DockviewIDisposable as IDisposable,
    Position,
    DockviewGroupPanel,
    DockviewKeybindings,
    IDockviewPanel,
    KeyCommand,
    KeyCommandModule,
    matchesBinding,
    resolveMessages,
    defineModule,
    AdvancedDnDModule,
    LiveRegionModule,
    IKeyboardNavigationHost,
    IKeyboardDockingService,
    type DockviewModule,
} from 'dockview';
import { KeyboardNavigationModule } from './keyboardNavigationService';
import { readKeyboardNavigation } from './keyboardShared';

/** Marks the dockview root element while a keyboard move is in progress. */
const KEYBOARD_MOVE_ATTRIBUTE = 'data-dv-kbd-moving';

type DockPhase = 'target' | 'edge';

interface MoveState {
    readonly source: IDockviewPanel;
    // Re-resolved against the live grid on each render/commit rather than held
    // as a fixed snapshot, so a group removed mid-move can't leave this
    // pointing at a disposed group.
    groups: DockviewGroupPanel[];
    groupIndex: number;
    phase: DockPhase;
    position: Position;
}

const EDGE_FROM_KEY: Record<string, Position> = {
    ArrowLeft: 'left',
    ArrowRight: 'right',
    ArrowUp: 'top',
    ArrowDown: 'bottom',
};

/** The default keys, by command id. */
const DEFAULT_KEYMAP = {
    focusGroupLeft: 'ctrl+shift+arrowleft',
    focusGroupRight: 'ctrl+shift+arrowright',
    focusGroupUp: 'ctrl+shift+arrowup',
    focusGroupDown: 'ctrl+shift+arrowdown',
    dock: 'ctrl+m',
    float: 'ctrl+shift+f',
} satisfies Partial<DockviewKeybindings>;

/**
 * Advanced keyboard control: drive the layout itself without a mouse. Opt-in
 * via `keyboardNavigation` (shared with the default navigation module).
 *
 * - **Spatial group focus** (`Ctrl+Shift+Arrows`): move focus to the visually
 *   adjacent group via the `adjacentGroupInDirection` geometry primitive.
 * - **Keyboard docking** (`Ctrl+M`): arms a two-phase move of the active panel
 *   with a live drop preview + screen-reader narration:
 *     1. Pick target: arrows cycle the groups (incl. the panel's own, so a tab
 *        can be split out); `Enter` selects one.
 *     2. Pick edge: arrows choose a split edge (left/right/top/bottom) or the
 *        centre (tab-into); `Enter` commits, `Escape` steps back.
 *   From the target phase, `Ctrl+Shift+F` floats the panel as a terminal
 *   action; `Escape` cancels.
 *
 * The shortcuts are key commands, which core dispatches. A move is a key mode:
 * it gets every key until it ends, and a host listener can't veto one.
 */
export class KeyboardDockingService
    extends CompositeDisposable
    implements IKeyboardDockingService
{
    private _move: MoveState | null = null;
    private _mode: IDisposable | undefined;
    private _preview: IDisposable | undefined;
    /** On-screen hint mirroring the SR narration during an armed move. */
    private _hint: HTMLElement | undefined;

    constructor(private readonly host: IKeyboardNavigationHost) {
        super();

        this.addDisposables({ dispose: () => this._exit() });

        const keyCommands = host.keyCommandService;
        if (keyCommands) {
            this.addDisposables(keyCommands.register(this._createCommands()));
        }
    }

    private _createCommands(): KeyCommand[] {
        const command = (
            id: keyof typeof DEFAULT_KEYMAP,
            run: () => void,
            isEnabled = () => true
        ): KeyCommand => ({
            id,
            keys: DEFAULT_KEYMAP[id],
            isEnabled: () => this._enabled && isEnabled(),
            run,
        });
        return [
            command(
                'dock',
                () => this._enterMoveMode(),
                () => this._canMove()
            ),
            command('focusGroupLeft', () =>
                this._focusGroupInDirection('left')
            ),
            command('focusGroupRight', () =>
                this._focusGroupInDirection('right')
            ),
            command('focusGroupUp', () => this._focusGroupInDirection('up')),
            command('focusGroupDown', () =>
                this._focusGroupInDirection('down')
            ),
        ];
    }

    private get _enabled(): boolean {
        return !!readKeyboardNavigation(this.host.options);
    }

    private get _messages() {
        return resolveMessages(this.host.options.messages);
    }

    // --- spatial focus ---

    private _focusGroupInDirection(
        direction: 'left' | 'right' | 'up' | 'down'
    ): void {
        const current = this.host.activeGroup;
        if (!current) {
            return;
        }
        // Geometry lives on the host as the shared `adjacentGroupInDirection`
        // primitive (also public on the api), so mouse and keyboard navigation
        // agree on what "the group to the left" is.
        this._focusGroup(
            this.host.adjacentGroupInDirection(current, direction)
        );
    }

    private _focusGroup(target: DockviewGroupPanel | undefined): void {
        if (!target) {
            return;
        }
        target.api.setActive();
        target.model.focusContent();
    }

    private _restoreFocus(): void {
        this.host.activeGroup?.model.focusContent();
    }

    // --- keyboard docking (move mode) ---

    /** The groups a panel can be moved to: a hidden one can't show the
     *  preview. */
    private _targets(): DockviewGroupPanel[] {
        return this.host.groups.filter((group) => group.api.isVisible);
    }

    private _canMove(): boolean {
        return !!this.host.activePanel && this._targets().length > 0;
    }

    private _enterMoveMode(): void {
        const source = this.host.activePanel;
        if (!source) {
            return;
        }
        const groups = this._targets();
        // Start on the panel's own group so a single group of tabs can still
        // split a tab out via the edge phase.
        const groupIndex = Math.max(0, groups.indexOf(source.group));
        this._move = {
            source,
            groups,
            groupIndex,
            phase: 'target',
            position: 'center',
        };
        this._mode = this.host.keyCommandService?.enterMode({
            onKey: (e) => this._onMoveKey(e),
            onCancel: () => this._cancelMove(),
        });
        this.host.rootElement.setAttribute(KEYBOARD_MOVE_ATTRIBUTE, '');
        this._render();
    }

    private _onMoveKey(e: KeyboardEvent): void {
        if (!this._enabled) {
            // Turned off during the move: end it, and leave the key to the page.
            this._exit();
            return;
        }
        const move = this._move!;

        if (e.key === 'Escape') {
            this._onEscapeKey(e, move);
        } else if (e.key === 'Enter') {
            this._onEnterKey(e, move);
        } else if (move.phase === 'target') {
            this._onTargetPhaseKey(e, move);
        } else {
            this._onEdgePhaseKey(e, move);
        }
    }

    private _onEscapeKey(e: KeyboardEvent, move: MoveState): void {
        this._consume(e);
        if (move.phase === 'edge') {
            move.phase = 'target';
            move.position = 'center';
            this._render();
        } else {
            this._abortMove();
        }
    }

    private _onEnterKey(e: KeyboardEvent, move: MoveState): void {
        this._consume(e);
        if (move.phase === 'target') {
            move.phase = 'edge';
            move.position = 'center';
            this._render();
        } else {
            this._commit();
        }
    }

    private _onTargetPhaseKey(e: KeyboardEvent, move: MoveState): void {
        // Float is a terminal action from the target phase: pull the moving
        // panel out into a new floating group instead of docking it.
        const floatKeys = this.host.keyCommandService?.keysOf({
            id: 'float',
            keys: DEFAULT_KEYMAP.float,
        });
        if (matchesBinding(e, floatKeys)) {
            this._consume(e);
            this._float();
            return;
        }
        const n = move.groups.length;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
            this._consume(e);
            move.groupIndex = (move.groupIndex + 1) % n;
            this._render();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
            this._consume(e);
            move.groupIndex = (move.groupIndex - 1 + n) % n;
            this._render();
        }
    }

    private _onEdgePhaseKey(e: KeyboardEvent, move: MoveState): void {
        const edge = EDGE_FROM_KEY[e.key];
        if (edge) {
            this._consume(e);
            move.position = edge;
            this._render();
        } else if (e.key === ' ' || e.key === 'c' || e.key === 'C') {
            this._consume(e);
            move.position = 'center';
            this._render();
        }
    }

    /**
     * Re-resolve the targeted group against the *live* grid. A group can be
     * removed or hidden between arm-time and now (auto-close timer, programmatic
     * `removeGroup`, collaborative edit); re-reading the groups and clamping
     * the index keeps the move pointing at a real, shown group instead of
     * a stale snapshot entry. Returns `undefined` when no groups remain.
     */
    private _resolveTargetGroup(): DockviewGroupPanel | undefined {
        const move = this._move!;
        move.groups = this._targets();
        if (move.groups.length === 0) {
            return undefined;
        }
        move.groupIndex = Math.min(
            Math.max(move.groupIndex, 0),
            move.groups.length - 1
        );
        return move.groups[move.groupIndex];
    }

    private _cancelMove(): void {
        this._exit();
        this.host.announce(this._messages.moveCancelled());
    }

    /** Cancel from within the dock, which keeps focus. */
    private _abortMove(): void {
        this._cancelMove();
        this._restoreFocus();
    }

    private _render(): void {
        const move = this._move!;
        const group = this._resolveTargetGroup();
        if (!group) {
            // every candidate group was removed mid-move, so bail out cleanly
            this._abortMove();
            return;
        }
        this._clearPreview();
        // A locked target refuses this landing (`_commit`), so don't preview it.
        if (group.model.acceptsUserDrop(move.position)) {
            this._preview = this.host.showDropPreview(group, move.position);
        }

        const name = group.activePanel?.title ?? group.id;
        const m = this._messages;
        const message =
            move.phase === 'target'
                ? m.movePickTarget(
                      this._label(move.source),
                      name,
                      move.groupIndex + 1,
                      move.groups.length
                  )
                : m.movePickEdge(move.position, name);
        // The same guidance goes to assistive tech (LiveRegion) and to the
        // on-screen hint, so sighted keyboard users see the arrows/Enter/Escape
        // affordance the narration describes.
        this.host.announce(message);
        this._showHint(message);
    }

    private _commit(): void {
        const move = this._move!;
        const group = this._resolveTargetGroup();
        if (!group) {
            this._abortMove();
            return;
        }
        const position = move.position;
        const source = move.source;
        const name = group.activePanel?.title ?? group.id;
        const m = this._messages;
        // A locked group refuses the move; stay in move mode to pick again.
        if (!group.model.acceptsUserDrop(position)) {
            this.host.announce(m.moveNotAllowed());
            this._showHint(m.moveNotAllowed());
            return;
        }
        this._exit();
        try {
            this.host.dockPanel(source, group, position);
            this.host.announce(
                m.moveCommitted(this._label(source), name, position)
            );
        } catch {
            this.host.announce(m.moveNotAllowed());
        }
        // The move re-renders the grid; pull focus back into the dock so the
        // keymap keeps working without a click.
        this._restoreFocus();
    }

    private _float(): void {
        const source = this._move!.source;
        const m = this._messages;
        try {
            this.host.floatPanel(source);
        } catch {
            // Refused; stay in move mode to pick a target, as for a locked group.
            this.host.announce(m.moveNotAllowed());
            this._showHint(m.moveNotAllowed());
            return;
        }
        this._exit();
        this.host.announce(m.moveFloated(this._label(source)));
        // Floating re-renders the grid; pull focus back into the dock.
        this._restoreFocus();
    }

    private _exit(): void {
        this._clearPreview();
        this._hideHint();
        this._move = null;
        this._mode?.dispose();
        this._mode = undefined;
        this.host.rootElement.removeAttribute(KEYBOARD_MOVE_ATTRIBUTE);
    }

    private _clearPreview(): void {
        try {
            this._preview?.dispose();
        } catch {
            // the previewed group may already have been disposed (removed
            // mid-move), which can throw from its drop-target teardown
        }
        this._preview = undefined;
    }

    /**
     * Show a visible on-screen hint carrying the same guidance the LiveRegion
     * speaks. `aria-hidden` because the LiveRegion already announces it (avoids
     * a double read); it is a purely visual affordance. Styleable via
     * `.dv-keyboard-docking-hint`.
     */
    private _showHint(text: string): void {
        if (!this._hint) {
            const mainDoc = this.host.rootElement.ownerDocument;
            // Mount the hint in the window that currently has focus, so a move
            // armed inside a popout shows its guidance in that popout, not the
            // opener (mirrors how announcements route to the focused window's
            // live region).
            const doc = this._focusedDocument();
            // In the main window scope the hint to the dock shell (a positioned
            // ancestor). A popout exposes no shell handle, so anchor it to that
            // window's body; the hint is `position: absolute; bottom`, so it
            // lands at the foot of whichever window armed the move.
            const parent = doc === mainDoc ? this.host.rootElement : doc.body;
            this._hint = doc.createElement('div');
            this._hint.className = 'dv-keyboard-docking-hint';
            this._hint.setAttribute('aria-hidden', 'true');
            parent.appendChild(this._hint);
        }
        this._hint.textContent = text;
    }

    /** The document of the window that currently has focus (a popout, if a
     *  keydown was made there), falling back to the main window. */
    private _focusedDocument(): Document {
        for (const win of this.host.getPopoutWindows()) {
            try {
                if (win.document.hasFocus()) {
                    return win.document;
                }
            } catch {
                // A closing / cross-origin window can throw on access; ignore.
            }
        }
        return this.host.rootElement.ownerDocument;
    }

    private _hideHint(): void {
        this._hint?.remove();
        this._hint = undefined;
    }

    private _consume(e: KeyboardEvent): void {
        e.preventDefault();
        e.stopPropagation();
    }

    private _label(panel: IDockviewPanel): string {
        return panel.title ?? panel.id;
    }
}

export const KeyboardDockingModule: DockviewModule<IKeyboardNavigationHost> =
    defineModule<'keyboardDockingService', IKeyboardNavigationHost>({
        name: 'KeyboardDocking',
        serviceKey: 'keyboardDockingService',
        create: (host) => new KeyboardDockingService(host),
        // KeyboardNavigationModule applies the keymap to this module's commands.
        dependsOn: [
            AdvancedDnDModule,
            LiveRegionModule,
            KeyCommandModule,
            KeyboardNavigationModule,
        ],
    });
