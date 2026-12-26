import {
    dockviewSizingFuzzShard,
    expectDockviewSizingFuzzSound,
} from '../__test_utils__/dockviewSizingFuzz';

const { title, seeds } = dockviewSizingFuzzShard(2, 2);

describe('dockview sizing contracts hold through random operation sequences', () => {
    test(title, () => expectDockviewSizingFuzzSound(seeds));
});
