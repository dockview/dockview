// Runs the TypeScript 7 (native Go) compiler, installed under the alias
// `typescript7`. The root `typescript` dependency stays on 6.x because
// Angular's compiler, ng-packagr, vue-tsc, typedoc and ts-jest need its
// JavaScript compiler API, which TypeScript 7 does not ship. Both packages
// declare a `tsc` bin, so this resolves the 7.x one explicitly. `typescript7` is
// a devDependency of the packages that build with it (not of the root) so
// that the root `node_modules/.bin/tsc` stays on 6.x.
const { spawnSync } = require('child_process');

const path = require('path');

// Resolved from the package being built (the working directory), so a version
// installed under that package wins over a hoisted one. `exports` hides bin/,
// but package.json is exported.
const bin = path.join(
    path.dirname(
        require.resolve('typescript7/package.json', { paths: [process.cwd()] })
    ),
    'bin',
    'tsc'
);
const result = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], {
    stdio: 'inherit',
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
