import '../index';
import {
    dockviewFuzzShard,
    expectDockviewFuzzSound,
} from './__test_utils__/dockviewFuzz';

const { title, seeds } = dockviewFuzzShard(2, 4);

describe('a layout stays sound through random API calls', () => {
    test(title, () => expectDockviewFuzzSound(seeds), 120_000);
});
