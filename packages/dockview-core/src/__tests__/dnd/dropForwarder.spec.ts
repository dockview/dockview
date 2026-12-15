import { fireEvent } from '@testing-library/dom';
import {
    Html5DropForwarder,
    IForwardedDropTarget,
    PointerDropForwarder,
} from '../../dnd/dropForwarder';
import { PointerDragController } from '../../dnd/pointer/pointerDragController';
import { IPointerDropTargetHandle } from '../../dnd/pointer/types';
import {
    createOffsetDragEnterEvent,
    createOffsetDragOverEvent,
} from '../__test_utils__/utils';

function fakeTarget<E>(element: HTMLElement) {
    const calls: string[] = [];
    const target: IForwardedDropTarget<E> = {
        contains: (node) => element.contains(node),
        forwardDragOver: () => calls.push('over'),
        forwardDragLeave: () => calls.push('leave'),
        forwardDrop: () => calls.push('drop'),
    };
    return { target, calls };
}

describe('Html5DropForwarder', () => {
    // A container with two children; points left of 50 belong to `a`.
    function setup() {
        const container = document.createElement('div');
        const aEl = document.createElement('div');
        const bEl = document.createElement('div');
        const aChild = document.createElement('span');
        aEl.append(aChild);
        container.append(aEl, bEl);
        const a = fakeTarget<DragEvent>(aEl);
        const b = fakeTarget<DragEvent>(bEl);
        const forwarder = new Html5DropForwarder(container, (x) =>
            x < 50 ? a.target : x < 100 ? b.target : undefined
        );
        return { container, aEl, aChild, bEl, a, b, forwarder };
    }

    test('passes on the drags that land on the container itself', () => {
        const { container, a, b, forwarder } = setup();
        fireEvent(
            container,
            createOffsetDragEnterEvent({ clientX: 10, clientY: 0 })
        );
        fireEvent(
            container,
            createOffsetDragOverEvent({ clientX: 20, clientY: 0 })
        );
        expect(a.calls).toEqual(['over', 'over']);

        // a new owner: the old one is left first
        fireEvent(
            container,
            createOffsetDragOverEvent({ clientX: 60, clientY: 0 })
        );
        expect(a.calls).toEqual(['over', 'over', 'leave']);
        expect(b.calls).toEqual(['over']);

        // a point nobody owns leaves the last owner
        fireEvent(
            container,
            createOffsetDragOverEvent({ clientX: 120, clientY: 0 })
        );
        expect(b.calls).toEqual(['over', 'leave']);
        forwarder.dispose();
    });

    test('a move into the owner itself is not a leave; into another child is', () => {
        const { container, aChild, bEl, a, forwarder } = setup();
        fireEvent(
            container,
            createOffsetDragOverEvent({ clientX: 10, clientY: 0 })
        );
        fireEvent.dragEnter(aChild);
        expect(a.calls).toEqual(['over']);

        fireEvent(
            container,
            createOffsetDragOverEvent({ clientX: 10, clientY: 0 })
        );
        fireEvent.dragEnter(bEl);
        expect(a.calls).toEqual(['over', 'over', 'leave']);
        forwarder.dispose();
    });

    test('a drop goes to the owner; leaving the container leaves it', () => {
        const { container, a, b, forwarder } = setup();
        fireEvent(
            container,
            createOffsetDragOverEvent({ clientX: 10, clientY: 0 })
        );
        fireEvent.drop(container);
        expect(a.calls).toEqual(['over', 'drop']);

        fireEvent(
            container,
            createOffsetDragOverEvent({ clientX: 60, clientY: 0 })
        );
        fireEvent.dragLeave(container);
        expect(b.calls).toEqual(['over', 'leave']);

        // events on children are not the container's
        fireEvent.drop(container.firstElementChild!);
        expect(b.calls).toEqual(['over', 'leave']);
        forwarder.dispose();
    });
});

describe('PointerDropForwarder', () => {
    function capture() {
        const controller = PointerDragController.getInstance();
        let handle: IPointerDropTargetHandle | undefined;
        const spy = jest
            .spyOn(controller, 'registerTarget')
            .mockImplementation((h) => {
                handle = h;
                return { dispose: () => undefined };
            });
        return { handle: () => handle!, restore: () => spy.mockRestore() };
    }

    test('passes on moves, leaves and drops to the owner of the point', () => {
        const { handle, restore } = capture();
        try {
            const el = document.createElement('div');
            const a = fakeTarget<any>(el);
            const b = fakeTarget<any>(el);
            const forwarder = new PointerDropForwarder(el, (x) =>
                x < 50 ? a.target : b.target
            );
            const at = (x: number) => ({ clientX: x, clientY: 0 }) as any;
            handle().handleDragOver(at(10));
            handle().handleDragOver(at(60));
            handle().handleDrop(at(60));
            expect(a.calls).toEqual(['over', 'leave']);
            expect(b.calls).toEqual(['over', 'drop']);

            handle().handleDragOver(at(10));
            handle().handleDragLeave();
            expect(a.calls).toEqual(['over', 'leave', 'over', 'leave']);
            forwarder.dispose();
        } finally {
            restore();
        }
    });

    test('stops hit-testing at a point some target owns, else as asked', () => {
        const { handle, restore } = capture();
        try {
            const el = document.createElement('div');
            const a = fakeTarget<any>(el);
            let transparent = true;
            const forwarder = new PointerDropForwarder(
                el,
                (x) => (x < 50 ? a.target : undefined),
                () => transparent
            );
            expect(handle().isHitTestTransparent!(10, 0)).toBe(false);
            expect(handle().isHitTestTransparent!(80, 0)).toBe(true);
            transparent = false;
            expect(handle().isHitTestTransparent!(80, 0)).toBe(false);
            forwarder.dispose();
        } finally {
            restore();
        }
    });
});
