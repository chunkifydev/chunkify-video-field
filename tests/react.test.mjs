import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { Window } from 'happy-dom';

// Bundle the React entry with React DOM, as an application would.
const { outputFiles } = await build({
    stdin: {
        contents: `import React from 'react';
            import { createRoot } from 'react-dom/client';
            import { flushSync } from 'react-dom';
            import { ChunkifyVideoField } from './src/react/index';
            export { React, createRoot, flushSync, ChunkifyVideoField };`,
        resolveDir: process.cwd(), loader: 'js',
    },
    bundle: true, write: false, format: 'iife', globalName: 'integration',
    define: { 'process.env.NODE_ENV': '"production"' },
});

test('the React wrapper renders the field, adopts its hidden input and reports changes', async t => {
    const window = new Window({ url: 'https://site.test/' });
    window.URL.createObjectURL = () => 'blob:preview';
    window.URL.revokeObjectURL = () => {};
    window.fetch = async url => ({
        ok: true, status: 200, headers: new Headers(),
        json: async () => String(url).endsWith('/status') ? { status: 'playable' } : { data: {} },
    });
    t.after(() => window.happyDOM.abort());
    window.eval(`${outputFiles[0].text}; window.integration = integration;`);
    const { React, createRoot, flushSync, ChunkifyVideoField } = window.integration;
    const container = window.document.createElement('form');
    window.document.body.append(container);
    const changes = [];
    const root = createRoot(container);
    const render = props => flushSync(() => root.render(React.createElement(ChunkifyVideoField, {
        uploadLink: 'https://chunkify.test/upload/ulk_1', name: 'video', onChange: value => changes.push(value), ...props,
    })));

    render({ required: true });
    await new Promise(resolve => setTimeout(resolve, 20));
    const field = container.querySelector('chunkify-video-field');
    const inputs = field.querySelectorAll('input[type="hidden"]');
    assert.equal(inputs.length, 1, 'the field adopts the input React rendered');
    assert.equal(inputs[0].name, 'video');
    assert.equal(field.required, true);
    assert.equal(field.getAttribute('upload-link'), 'https://chunkify.test/upload/ulk_1');

    render({ value: 'ast_saved' });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(inputs[0].value, 'ast_saved');
    assert.equal(field.state, 'ready');

    field.shadowRoot.querySelector('.remove').click();
    assert.deepEqual(changes, ['']);
    root.unmount();
});
