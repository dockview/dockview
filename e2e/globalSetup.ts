import path from 'node:path';
import { build } from 'rolldown';

/** Bundles the React fixture, from the built packages like the others. */
export default async function globalSetup(): Promise<void> {
    const fixtures = path.join(__dirname, 'fixtures');
    await build({
        input: path.join(fixtures, 'react.tsx'),
        platform: 'browser',
        transform: { define: { 'process.env.NODE_ENV': '"production"' } },
        output: { file: path.join(fixtures, '.build/react.js'), format: 'iife' },
    });
}
