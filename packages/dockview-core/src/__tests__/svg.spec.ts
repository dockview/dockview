import {
    createChevronRightButton,
    createCloseButton,
    createExpandMoreButton,
    createPinButton,
} from '../svg';

test.each([
    createCloseButton,
    createPinButton,
    createExpandMoreButton,
    createChevronRightButton,
])('%p is hidden from assistive technology', (create) => {
    const svg = create();
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('focusable')).toBe('false');
});
