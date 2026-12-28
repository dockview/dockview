import '../../index';
import { appendFileSync } from 'fs';
import { generate, OPS, run, shrink, signature } from './dockFuzz';

const from = Number(process.env.FROM ?? 0);
const seconds = Number(process.env.SECS ?? 45);
const skip = (process.env.SKIP ?? '').split(',');
const opts = JSON.parse(process.env.OPTS ?? '{"reload":true,"undo":false}');

test('explore', async () => {
    const ops = Object.keys(OPS).filter((o) => !skip.includes(o));
    const end = Date.now() + seconds * 1000;
    const found = new Map<string, { n: number; example: string }>();
    let seed = from;
    for (; Date.now() < end; seed++) {
        const steps = generate(seed, 16, ops);
        const m = await run(steps, opts);
        if (!m) continue;
        const sig = signature(m);
        const hit = found.get(sig);
        if (hit) { hit.n++; continue; }
        const small = await shrink(steps, opts, sig);
        found.set(sig, { n: 1, example: `${await run(small, opts)}\n     ${small.map((s) => `${s.op}#${s.id}(${s.r.map((x) => x.toFixed(2))})`).join(' ')}` });
    }
    appendFileSync(process.env.OUT!, `seeds ${from}..${seed}\n` + [...found].sort((a, b) => b[1].n - a[1].n).map(([, v]) => `[${v.n}] ${v.example}`).join('\n') + '\n');
}, 600000);
