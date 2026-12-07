import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';

// The bundle carries its own copy of @chunkify/uploader. A page may also load
// the uploader itself, and defining an element twice throws, so the bundled
// copy only defines the elements that are still missing.
const defineOnce = {
    name: 'define-once',
    setup(build) {
        build.onLoad({ filter: /@chunkify[\\/]uploader[\\/]dist[\\/].*\.m?js$/ }, async args => {
            const code = await readFile(args.path, 'utf8');
            return {
                contents: code.replace(/customElements\.define\(("[^"]+"),/g, 'customElements.get($1) || customElements.define($1,'),
                loader: 'js',
            };
        });
    },
};

const web = { entryPoints: ['src/chunkify-video-field.ts'], bundle: true, target: 'es2020', plugins: [defineOnce] };

await Promise.all([
    build({ ...web, format: 'esm', outfile: 'dist/chunkify-video-field.mjs' }),
    build({ ...web, format: 'cjs', outfile: 'dist/chunkify-video-field.cjs' }),
    build({ ...web, format: 'iife', minify: true, outfile: 'dist/chunkify-video-field.js' }),
    build({
        entryPoints: ['src/react/index.ts'], bundle: true, target: 'es2020', format: 'esm', plugins: [defineOnce],
        outfile: 'dist/react/index.js', external: ['react', 'react-dom', 'react/jsx-runtime'],
        banner: { js: "'use client';" },
    }),
]);
