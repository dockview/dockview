import {
    expectGridviewFuzzSound,
    gridviewFuzzShard,
} from '../__test_utils__/gridviewFuzz';

const { title, seeds } = gridviewFuzzShard(4, 4);

describe('gridview invariants hold through random operation sequences', () => {
    test(title, () => expectGridviewFuzzSound(seeds));
});
