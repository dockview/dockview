import { createDismissableLayer } from '../dismissableLayer';
import { isElement, retargetInto } from '../dom';
import { addDisposableListener } from '../events';
import {
    CompositeDisposable,
    IDisposable,
    MutableDisposable,
} from '../lifecycle';
import { eventOrigin } from '../shadowDom';
import { IKeyCommandHost } from './moduleContracts';

type FocusRoot = Document | ShadowRoot;

/** Whether an iframe has focus in `root` or in an open shadow root below it. */
function isIframeFocused(root: FocusRoot): boolean {
    let element = root.activeElement;
    while (element?.shadowRoot?.activeElement) {
        element = element.shadowRoot.activeElement;
    }
    return element?.tagName === 'IFRAME';
}

/** Focus going into an iframe only blurs the window around it. Some browsers
 *  update `activeElement` after that event, so look at it a moment later. */
function onIframeFocus(
    win: Window,
    roots: readonly FocusRoot[],
    listener: () => void
): IDisposable {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return new CompositeDisposable(
        addDisposableListener(win, 'blur', () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                if (roots.some(isIframeFocused)) {
                    listener();
                }
            });
        }),
        { dispose: () => clearTimeout(timer) }
    );
}

/**
 * Calls `onLeave` when the user goes from the dock to somewhere else on the
 * page: a press or focus outside it, or focus in an iframe, whose keys never
 * reach the dock, even one inside a panel.
 *
 * Going to another of the dock's windows or to another application is not
 * leaving. Nor is focus on nothing, where a layout change can put it.
 */
export function watchFocusLeave(
    host: IKeyCommandHost,
    onLeave: () => void
): IDisposable {
    const { rootElement } = host;
    const mainWindow = rootElement.ownerDocument.defaultView ?? window;
    const popouts = new MutableDisposable();
    const watchPopouts = () => {
        const listeners = new CompositeDisposable();
        popouts.value = listeners;
        for (const win of host.getPopoutWindows()) {
            try {
                listeners.addDisposables(
                    onIframeFocus(win, [win.document], onLeave)
                );
            } catch {
                // a window that is closing can throw
            }
        }
    };
    watchPopouts();

    return new CompositeDisposable(
        popouts,
        host.onDidChangePopouts(watchPopouts),
        // Only the main window has anything in it that is not the dock's.
        createDismissableLayer({
            window: mainWindow,
            anchor: () => rootElement,
            escape: false,
            focusOut: true,
            capture: true,
            isInside: (event) => {
                const origin = eventOrigin(event, rootElement);
                return isElement(origin) && host.ownsElement(origin);
            },
            // A press on a part of the dock that can't take focus gives it to
            // a focusable element around the dock, if there is one.
            isFocusInside: (focused) =>
                host.ownsElement(focused) ||
                focused.contains(retargetInto(rootElement, focused)),
            onDismiss: onLeave,
        }),
        onIframeFocus(
            mainWindow,
            // a closed shadow root around the dock can't be entered from above
            [mainWindow.document, rootElement.getRootNode() as FocusRoot],
            onLeave
        )
    );
}
