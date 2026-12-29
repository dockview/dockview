import { Transaction } from '../transaction';

describe('Transaction', () => {
    let log: string[];
    let transaction: Transaction<string>;

    beforeEach(() => {
        log = [];
        transaction = new Transaction<string>({
            onDidBegin: (info) => log.push(`begin ${info}`),
            onDidCommit: (info) => log.push(`commit ${info}`),
        });
    });

    test('nested work is one transaction', () => {
        const outer = transaction.begin('outer');
        const inner = transaction.begin('inner');
        inner();
        expect(transaction.isOpen).toBe(true);
        outer();

        expect(transaction.isOpen).toBe(false);
        expect(log).toEqual(['begin outer', 'commit outer']);
    });

    test('overlapping work ends with the last and is described by the first', () => {
        const first = transaction.begin('first');
        const second = transaction.begin('second');
        first();
        expect(log).toEqual(['begin first']);
        second();

        expect(log).toEqual(['begin first', 'commit first']);
    });

    test('work begun by a hook joins the transaction', () => {
        const nested = new Transaction<string>({
            onDidBegin: (info) => {
                log.push(`begin ${info}`);
                if (info === 'outer') {
                    nested.begin('inner')();
                }
            },
        });
        nested.begin('outer')();

        expect(log).toEqual(['begin outer']);
    });

    test('beforeCommit runs the last call for each key, inside the transaction', () => {
        const [a, b] = [{}, {}];
        const commit = transaction.begin('x');
        transaction.beforeCommit(a, () => log.push('a1'));
        transaction.beforeCommit(b, () => {
            log.push(`b open=${transaction.isOpen}`);
            transaction.beforeCommit(a, () => log.push('a3'));
        });
        transaction.beforeCommit(a, () => log.push('a2'));
        commit();

        expect(log).toEqual(['begin x', 'a2', 'b open=true', 'a3', 'commit x']);
    });

    test('with none open both hooks run at once', () => {
        transaction.beforeCommit({}, () => log.push('before'));
        transaction.afterCommit(() => log.push('after'));

        expect(log).toEqual(['before', 'after']);
    });

    test('afterCommit runs one at a time, in order, each after the last is over', () => {
        const commit = transaction.begin('x');
        transaction.afterCommit(() => {
            log.push('1 starts');
            transaction.afterCommit(() => log.push('3'));
            transaction.begin('y')();
            log.push('1 ends');
        });
        transaction.afterCommit(() => log.push('2'));
        commit();

        expect(log).toEqual([
            'begin x',
            'commit x',
            '1 starts',
            'begin y',
            'commit y',
            '1 ends',
            '2',
            '3',
        ]);
    });

    test('an error is thrown on, but the rest still runs and it commits', () => {
        const fail = (message: string) => () => {
            throw new Error(message);
        };
        const commit = transaction.begin('x');
        transaction.beforeCommit({}, fail('before'));
        transaction.beforeCommit({}, () => log.push('before'));
        transaction.afterCommit(() => log.push('after'));

        expect(commit).toThrow('before');
        expect(log).toEqual(['begin x', 'before', 'commit x', 'after']);

        const again = transaction.begin('y');
        transaction.afterCommit(fail('after'));
        transaction.afterCommit(() => log.push('after 2'));
        expect(again).toThrow('after');
        expect(log.slice(4)).toEqual(['begin y', 'commit y', 'after 2']);
    });

    test('an error from onDidBegin leaves nothing open', () => {
        const failing = new Transaction<string>({
            onDidBegin: () => {
                throw new Error('begin');
            },
            onDidCommit: (info) => log.push(`commit ${info}`),
        });

        expect(() => failing.begin('x')).toThrow('begin');
        expect(failing.isOpen).toBe(false);
        expect(log).toEqual(['commit x']);
    });

    test('work that never ends is stopped with an error', () => {
        const again = () => transaction.beforeCommit(again, again);
        const commit = transaction.begin('x');
        again();

        expect(commit).toThrow('dockview: a change to the layout never ends');
        expect(transaction.isOpen).toBe(false);
        expect(log).toEqual(['begin x', 'commit x']);
    });

    test('nothing that waits runs after dispose', () => {
        const commit = transaction.begin('x');
        transaction.beforeCommit({}, () => log.push('before'));
        transaction.afterCommit(() => log.push('after'));
        transaction.dispose();
        commit();
        transaction.afterCommit(() => log.push('late'));

        expect(log).toEqual(['begin x', 'commit x']);
    });
});
