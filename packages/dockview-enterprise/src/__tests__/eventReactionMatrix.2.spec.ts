import '../index';
import {
    eventReactionShard,
    findReactionProblems,
} from './__test_utils__/eventReactions';

const { title, operations } = eventReactionShard(2, 4);

describe(`a listener that changes the layout, ${title}`, () => {
    test.each(operations)('as an app does: %s', async (operation) => {
        expect(await findReactionProblems(operation)).toEqual([]);
    }, 60_000);
});
