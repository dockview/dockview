import '../index';
import {
    dockviewFuzzShard,
    findDockviewFuzzFailure,
} from './__test_utils__/dockviewFuzz';

const { title, seeds } = dockviewFuzzShard(1, 4);

describe(`a layout stays sound through random API calls, ${title}`, () => {
    // named by seed, so whatever fails says which
    test.each(seeds)('seed %i', async (seed) => {
        expect(await findDockviewFuzzFailure(seed)).toBeUndefined();
    }, 60_000);
});
