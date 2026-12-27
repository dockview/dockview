import {
    expectGridviewFuzzSound,
    gridviewSizingFuzzShard,
} from '../__test_utils__/gridviewFuzz';

const { title, seeds } = gridviewSizingFuzzShard(1, 4);

describe('gridview sizing contracts hold through random operation sequences', () => {
    test(title, () => expectGridviewFuzzSound(seeds, { sizing: true }));
});
