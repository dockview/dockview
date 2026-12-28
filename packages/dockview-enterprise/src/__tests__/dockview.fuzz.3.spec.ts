import '../index';
import {
    dockviewFuzzShard,
    findDockviewFuzzFailure,
} from './__test_utils__/dockviewFuzz';

const { title, seeds } = dockviewFuzzShard(3, 4);

describe('a layout stays sound through random API calls', () => {
    test(title, async () => {
        expect(await findDockviewFuzzFailure(seeds)).toBeUndefined();
    }, 120_000);
});
