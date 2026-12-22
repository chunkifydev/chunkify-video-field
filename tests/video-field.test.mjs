import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Window } from 'happy-dom';

const bundle = readFileSync(new URL('../dist/chunkify-video-field.js', import.meta.url), 'utf8');
const LINK = 'https://chunkify.test/upload/ulk_1';
const flush = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); };

function setup(t, { config = {}, attrs = {}, form = true } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-07T10:00:00Z') });
    const window = new Window({ url: 'https://site.test/post' });
    window.setTimeout = (...args) => setTimeout(...args);
    window.clearTimeout = id => clearTimeout(id);
    window.Date = Date;
    window.URL.createObjectURL = () => 'blob:preview';
    window.URL.revokeObjectURL = () => {};
    const requests = [], puts = [];
    const server = { sessions: 0, session: { status: 201 }, statuses: [], holdPut: false, completion: { asset_id: 'ast_new' } };
    class XHR {
        upload = {};
        open(method, url) { this.url = url; }
        setRequestHeader() {}
        getResponseHeader() { return null; }
        send(body) {
            puts.push(this);
            this.respond = () => {
                this.upload.onprogress?.({ lengthComputable: true, loaded: body.size, total: body.size });
                this.status = 200;
                this.onload();
            };
            if (!server.holdPut) queueMicrotask(this.respond);
        }
        abort() { this.onabort?.(); }
    }
    window.XMLHttpRequest = XHR;
    const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: new Headers(), json: async () => body });
    window.fetch = async (url, init = {}) => {
        const method = init.method ?? 'GET';
        requests.push({ method, url: String(url), body: init.body ? JSON.parse(init.body) : undefined });
        if (url === `${LINK}/config`) return reply(200, { data: config });
        if (url === `${LINK}/sessions`) {
            if (server.session.status !== 201) return reply(server.session.status, { error: { message: server.session.message } });
            return reply(201, { data: { upload_mode: 'single', upload_url: 'https://storage.test/file', completion_url: `https://chunkify.test/uploads/completion/tok${++server.sessions}`, expires_at: '2099-01-01T00:00:00Z' } });
        }
        if (String(url).includes('/uploads/completion/')) {
            return method === 'DELETE' ? reply(204) : reply(200, { data: { id: 'upl_1', status: 'completed', source_id: 'src_1', ...server.completion } });
        }
        if (String(url).endsWith('/status')) return reply(200, { status: server.statuses.shift() ?? 'processing' });
        return reply(404, {});
    };
    window.eval(bundle);
    const { document } = window;
    const host = form ? document.createElement('form') : document.createElement('div');
    document.body.append(host);
    const field = document.createElement('chunkify-video-field');
    field.setAttribute('name', 'video');
    field.setAttribute('upload-link', LINK);
    for (const [name, value] of Object.entries(attrs)) field.setAttribute(name, value);
    const events = [];
    for (const type of ['change', 'statechange', 'upload-error']) field.addEventListener(type, event => events.push(type));
    host.append(field);
    const choose = (file = new window.File(['abcdefghij'], 'clip.mp4', { type: 'video/mp4' })) => {
        const input = field.shadowRoot.querySelector('chunkify-uploader').shadowRoot.querySelector('input');
        Object.defineProperty(input, 'files', { configurable: true, value: [file] });
        input.dispatchEvent(new window.Event('change'));
    };
    const tick = async ms => { t.mock.timers.tick(ms); await flush(); };
    t.after(() => { field.remove(); window.happyDOM.abort(); });
    return {
        window, field, host, requests, puts, server, events, choose, tick,
        input: () => field.querySelector('input[type="hidden"]'),
        $: selector => field.shadowRoot.querySelector(selector),
        submit: () => { const event = new window.Event('submit', { cancelable: true }); host.dispatchEvent(event); return !event.defaultPrevented; },
        made: (method, part) => requests.filter(r => r.method === method && r.url.includes(part)),
    };
}

test('renders a named hidden input in the page DOM and starts empty', async t => {
    const h = setup(t, { attrs: { required: '' } });
    await flush();
    assert.equal(h.input().name, 'video');
    assert.equal(h.input().value, '');
    assert.equal(h.field.state, 'empty');
    assert.equal(h.field.validationMessage, 'Add a video.');
    assert.equal(h.input().parentNode, h.field);
});

test('upload sets the Asset ID at completion, then swaps to the embed once playable', async t => {
    const h = setup(t);
    await flush();
    h.server.holdPut = true;
    h.choose(); await flush();
    assert.equal(h.field.state, 'uploading');
    assert.equal(h.input().value, '');
    assert.equal(h.submit(), false, 'submission is blocked while uploading');
    assert.deepEqual(h.made('POST', '/sessions')[0].body, { filename: 'clip.mp4', content_type: 'video/mp4', file_size_bytes: 10 });

    h.puts[0].respond(); await flush();
    assert.equal(h.field.state, 'processing');
    assert.equal(h.input().value, 'ast_new');
    assert.equal(h.submit(), true, 'submission never waits for processing');
    assert.equal(h.$('.embed').getAttribute('src'), null);

    h.server.statuses.push('processing', 'playable');
    await h.tick(1000);
    assert.equal(h.field.state, 'processing');
    await h.tick(2000);
    assert.equal(h.field.state, 'ready');
    assert.equal(h.$('.embed').getAttribute('src'), 'https://chunkify.test/embed/ast_new');
    assert.ok(h.events.includes('change') && h.events.includes('statechange'));
});

test('removing an uploaded video clears the value and deletes the upload', async t => {
    const h = setup(t);
    await flush();
    h.choose(); await flush();
    assert.equal(h.input().value, 'ast_new');
    h.$('.remove').click(); await flush();
    assert.equal(h.field.state, 'empty');
    assert.equal(h.input().value, '');
    assert.equal(h.made('DELETE', '/uploads/completion/tok1').length, 1);
    // The field accepts another video afterwards.
    h.choose(); await flush();
    assert.equal(h.field.state, 'processing');
});

test('a saved value starts from the embed and is not deleted when removed', async t => {
    const h = setup(t, { attrs: { value: 'ast_saved', 'value-format': 'embed-url' } });
    h.server.statuses.push('playable');
    await h.tick(0);
    assert.equal(h.field.state, 'ready');
    assert.equal(h.input().value, 'https://chunkify.test/embed/ast_saved');
    assert.equal(h.field.asset, 'ast_saved');
    h.$('.remove').click(); await flush();
    assert.equal(h.input().value, '');
    assert.equal(h.made('DELETE', '').length, 0);
});

test('a saved value that cannot play is kept and reported as unavailable', async t => {
    const h = setup(t, { attrs: { value: 'ast_gone' } });
    h.server.statuses.push('unavailable');
    await h.tick(0);
    assert.equal(h.field.state, 'unavailable');
    assert.equal(h.input().value, 'ast_gone');
});

test('files outside the link limits are refused before any session is created', async t => {
    const h = setup(t, { config: { accept: ['video/mp4'], max_file_size_bytes: 5 } });
    await flush();
    h.choose(new h.window.File(['abc'], 'song.mp3', { type: 'audio/mpeg' })); await flush();
    assert.equal(h.field.state, 'error');
    assert.equal(h.$('.message').textContent, 'Choose a video file.');
    assert.equal(h.$('.root').hasAttribute('data-retryable'), false);
    h.$('.remove').click(); await flush();
    h.choose(); await flush();
    assert.equal(h.$('.message').textContent, 'This video is larger than the 5 bytes limit.');
    assert.equal(h.made('POST', '/sessions').length, 0);
    assert.equal(h.submit(), false);
});

test('a refused session shows the link message; an overloaded one can be retried', async t => {
    const h = setup(t);
    await flush();
    h.server.session = { status: 403, message: 'This upload link is disabled.' };
    h.choose(); await flush();
    assert.equal(h.$('.message').textContent, 'This upload link is disabled.');
    assert.equal(h.$('.root').hasAttribute('data-retryable'), false);
    h.$('.remove').click(); await flush();

    h.server.session = { status: 503, message: 'Try again shortly.' };
    h.choose(); await flush();
    for (let i = 0; i < 3; i++) await h.tick(5000);
    assert.equal(h.field.state, 'error');
    assert.equal(h.$('.root').hasAttribute('data-retryable'), true);
    h.server.session = { status: 201 };
    h.$('.retry').click(); await flush();
    assert.equal(h.field.state, 'processing');
    assert.equal(h.input().value, 'ast_new');
});

test('an uploaded video that fails processing clears the value and blocks submission', async t => {
    const h = setup(t);
    await flush();
    h.choose(); await flush();
    h.server.statuses.push('unavailable');
    await h.tick(1000);
    assert.equal(h.field.state, 'error');
    assert.equal(h.input().value, '');
    assert.equal(h.submit(), false);
});

test('a link held for review does not wait for playback', async t => {
    const h = setup(t, { config: { review: true } });
    await flush();
    h.choose(); await flush();
    assert.equal(h.field.state, 'review');
    assert.equal(h.input().value, 'ast_new');
    await h.tick(60000);
    assert.equal(h.made('GET', '/status').length, 0);
    assert.equal(h.submit(), true);
});

test('a disabled field disables its input and ignores drops', async t => {
    const h = setup(t, { attrs: { disabled: '' } });
    await flush();
    assert.equal(h.input().disabled, true);
    assert.equal(h.$('.zone').disabled, true);
});

const click = (h, el) => {
    const event = new h.window.MouseEvent('click', { bubbles: true, composed: true, cancelable: true });
    el.dispatchEvent(event);
    return event;
};
const own = (h, tag, slot) => {
    const el = h.window.document.createElement(tag);
    el.slot = slot;
    h.field.append(el);
    return el;
};

test('an element in the trigger slot opens the file picker in place of the drop area', async t => {
    const h = setup(t);
    await flush();
    assert.equal(h.$('.root').hasAttribute('data-own-trigger'), false);
    const zone = own(h, 'div', 'trigger');
    const link = h.window.document.createElement('a');
    link.setAttribute('href', '#help');
    zone.append(link);
    await flush();
    assert.equal(h.$('.root').hasAttribute('data-own-trigger'), true);

    let opened = 0;
    h.$('chunkify-uploader').addEventListener('file-select-clicked', () => opened++);
    assert.equal(click(h, zone).defaultPrevented, true, 'the element does not submit its form');
    assert.equal(opened, 1);
    // A link inside the page's element keeps working.
    assert.equal(click(h, link).defaultPrevented, false);
    assert.equal(opened, 1);
    // Elements outside the action slots do nothing.
    click(h, own(h, 'span', ''));
    click(h, own(h, 'span', 'processing'));
    click(h, own(h, 'p', 'message'));
    assert.equal(opened, 1);

    h.field.setAttribute('disabled', '');
    click(h, zone);
    assert.equal(opened, 1);
});

test('elements in named slots replace the progress bar, the message and the remove button', async t => {
    const h = setup(t);
    await flush();
    const progress = own(h, 'div', 'progress');
    const bar = h.window.document.createElement('chunkify-video-field-progress-bar');
    const text = h.window.document.createElement('chunkify-video-field-progress-text');
    progress.append(bar, text);
    const message = h.window.document.createElement('chunkify-video-field-message');
    own(h, 'p', 'message').append(message);
    const remove = own(h, 'button', 'remove');

    h.field.setAttribute('preview', 'uploading');
    assert.equal(h.field.state, 'uploading');
    assert.equal(text.textContent, '40%');
    assert.equal(bar.style.width, '40%');
    assert.equal(bar.getAttribute('role'), 'progressbar');
    assert.equal(bar.getAttribute('aria-valuenow'), '40');
    assert.equal(message.textContent, 'Uploading… 40%');
    // A helper added later starts from the field's current values.
    const late = h.window.document.createElement('chunkify-video-field-progress-text');
    progress.append(late);
    assert.equal(late.textContent, '40%');

    h.field.setAttribute('preview', 'error');
    assert.equal(message.textContent, 'The video did not upload. Retry or remove it.');
    assert.equal(h.$('.live').textContent, 'The video did not upload. Retry or remove it.');

    // Clicking a slotted step element never opens the file picker.
    let opened = 0;
    h.$('chunkify-uploader').addEventListener('file-select-clicked', () => opened++);
    click(h, progress);
    click(h, remove);
    assert.equal(h.field.state, 'empty');
    assert.equal(h.$('.live').textContent, 'Video removed.');
    assert.equal(opened, 0);

    h.field.removeAttribute('preview');
    assert.equal(h.field.state, 'empty');
});

test('texts come from label attributes, and the labels property wins over them', async t => {
    const h = setup(t, { attrs: { 'label-add': 'Upload your clip', 'label-value-missing': 'Please add a clip.', required: '' } });
    await flush();
    assert.equal(h.$('.add').textContent, 'Upload your clip');
    assert.equal(h.field.validationMessage, 'Please add a clip.');
    h.field.setAttribute('label-hint', 'or drop it here');
    assert.equal(h.$('.hint').textContent, 'or drop it here');
    h.field.labels = { add: 'Choisir' };
    assert.equal(h.$('.add').textContent, 'Choisir');
    assert.equal(h.$('.hint').textContent, 'or drop it here');
});

test('player="off" keeps the first frame once the video is ready, and loads the player when turned back on', async t => {
    const h = setup(t, { attrs: { player: 'off' } });
    await flush();
    h.choose(); await flush();
    h.server.statuses.push('playable');
    await h.tick(1000);
    assert.equal(h.field.state, 'ready');
    assert.equal(h.input().value, 'ast_new');
    assert.equal(h.$('.embed').getAttribute('src'), null, 'the player is not loaded');
    assert.ok(h.$('.root').hasAttribute('data-player-off'));
    assert.equal(h.$('.name').textContent, 'clip.mp4', 'the file stays shown in place of the player');

    h.field.removeAttribute('player');
    assert.equal(h.$('.embed').getAttribute('src'), 'https://chunkify.test/embed/ast_new');
    h.field.player = 'off';
    assert.equal(h.$('.embed').getAttribute('src'), null);
});

test('an element in the media slot replaces the frame, with the file name, poster and current text', async t => {
    const h = setup(t);
    await flush();
    const files = [];
    h.field.addEventListener('filechange', event => files.push(event.detail.file));
    const card = own(h, 'div', 'media');
    const name = h.window.document.createElement('chunkify-video-field-file-name');
    const poster = h.window.document.createElement('chunkify-video-field-poster');
    const message = h.window.document.createElement('chunkify-video-field-message');
    const size = h.window.document.createElement('chunkify-video-field-file-size');
    const duration = h.window.document.createElement('chunkify-video-field-duration');
    const fallback = h.window.document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    poster.append(fallback);
    card.append(poster, name, size, duration, message);
    await flush();
    assert.equal(h.field.file, null);
    assert.equal(poster.hasAttribute('available'), false);

    h.server.holdPut = true;
    h.choose(); await flush();
    assert.ok(h.$('.root').hasAttribute('data-own-media'));
    assert.ok(h.$('.root').hasAttribute('data-media-message'), 'the element carries the text, so the built-in one steps aside');
    assert.equal(h.$('.root').hasAttribute('data-media-progress'), false, 'the built-in progress bar stays');
    assert.equal(name.textContent, 'clip.mp4');
    assert.equal(size.textContent, '10 bytes');
    assert.equal(duration.textContent, '', 'empty until the browser has read the file');
    // The objects come from the page's window, so they are compared by content.
    assert.equal(JSON.stringify(h.field.file), '{"name":"clip.mp4","size":10,"type":"video/mp4"}');
    assert.equal(JSON.stringify(files.at(-1)), JSON.stringify(h.field.file));
    // A helper added later starts from the field's current file.
    const late = h.window.document.createElement('chunkify-video-field-file-name');
    card.append(late);
    assert.equal(late.textContent, 'clip.mp4');
    // The poster arrives from the field once the browser has decoded a frame.
    poster.src = 'blob:poster';
    assert.equal(poster.querySelector('img').getAttribute('src'), 'blob:poster');
    assert.ok(poster.hasAttribute('available'));
    assert.equal(fallback.style.display, 'none', 'what the page put inside steps aside for the image');
    poster.src = '';
    assert.equal(poster.querySelector('img'), null);
    assert.equal(fallback.style.display, '', 'and shows when the browser gives no image');

    h.puts[0].respond(); await flush();
    assert.equal(h.field.state, 'processing');
    assert.equal(message.textContent, 'Processing…');
    assert.ok(h.$('.root').hasAttribute('data-own-media'));

    // The player takes the element's place when the video is ready, unless it is off.
    h.server.statuses.push('playable');
    await h.tick(1000);
    assert.equal(h.field.state, 'ready');
    assert.equal(h.$('.root').hasAttribute('data-own-media'), false);
    assert.equal(message.textContent, '');
    h.field.setAttribute('player', 'off');
    assert.ok(h.$('.root').hasAttribute('data-own-media'));

    click(h, h.$('.remove'));
    assert.equal(h.field.state, 'empty');
    assert.equal(h.field.file, null);
    assert.equal(name.textContent, '');
    assert.equal(files.at(-1), null);

    // A previewed step shows a placeholder where an upload has the video's first frame.
    h.field.setAttribute('preview', 'uploading');
    assert.match(poster.querySelector('img').getAttribute('src'), /^data:image\/svg\+xml,/);
    assert.equal(name.textContent, 'video.mp4');
    assert.equal(size.textContent, '9.4 MB');
    assert.equal(duration.textContent, '0:32');
    // A design tool can give the preview its own image and a page to show as the player.
    h.field.setAttribute('preview-poster', 'https://site.test/sample.jpg');
    h.field.setAttribute('preview-player', 'https://site.test/player.html');
    assert.equal(poster.querySelector('img').getAttribute('src'), 'https://site.test/sample.jpg');
    assert.equal(h.$('.preview').getAttribute('poster'), 'https://site.test/sample.jpg');
    h.field.removeAttribute('player');
    h.field.setAttribute('preview', 'ready');
    assert.equal(h.$('.embed').getAttribute('src'), 'https://site.test/player.html');
    h.field.setAttribute('player', 'off');
    assert.equal(h.$('.embed').getAttribute('src'), null);
    h.field.removeAttribute('preview');
    assert.equal(poster.querySelector('img'), null);
    assert.equal(h.$('.preview').getAttribute('poster'), null);
});

test('a file the browser gives no frame of shows as a row, until the player takes its place', async t => {
    const h = setup(t);
    await flush();
    h.server.holdPut = true;
    h.choose(); await flush();
    assert.equal(h.$('.root').hasAttribute('data-row'), false, 'the frame waits a moment for the browser');
    await h.tick(700);
    assert.ok(h.$('.root').hasAttribute('data-row'));
    assert.equal(h.$('.name').textContent, 'clip.mp4');
    assert.equal(h.$('.size').textContent, '10 bytes');

    h.puts[0].respond(); await flush();
    assert.equal(h.field.state, 'processing');
    assert.ok(h.$('.root').hasAttribute('data-row'));
    assert.equal(h.$('.message').textContent, 'Processing…');

    h.server.statuses.push('playable');
    await h.tick(1000);
    assert.equal(h.field.state, 'ready');
    assert.equal(h.$('.root').hasAttribute('data-row'), false, 'the player has its own frame');
    h.field.setAttribute('player', 'off');
    assert.ok(h.$('.root').hasAttribute('data-row'), 'without the player the row stays');

    click(h, h.$('.remove'));
    assert.equal(h.$('.root').hasAttribute('data-row'), false);
});

function authorizePoster(h, lifetime = 3600000) {
    h.server.completion.poster_session = {
        id: 'pss_frame', width: 720, height: 1280, expires_at: new Date(Date.now() + lifetime).toISOString(),
        replacement_url: 'private', status_url: 'signed-status',
    };
    if (!h.window.customElements.get('chunkify-poster-picker')) h.window.customElements.define('chunkify-poster-picker', class extends h.window.HTMLElement {});
}

test('authorized uploads expose a seekable video with custom poster controls during processing and playback', async t => {
    const h = setup(t);
    await flush();
    h.choose(); await flush();
    assert.equal(h.$('chunkify-poster-picker'), null);
    h.$('.remove').click(); await flush();
    authorizePoster(h);
    for (const name of ['poster-trigger', 'poster-saving', 'poster-saved']) {
        const custom = h.window.document.createElement('span');
        custom.slot = name;
        h.field.append(custom);
    }
    h.choose(); await flush();
    assert.equal(h.field.state, 'processing');
    const preview = h.$('.preview');
    Object.defineProperties(preview, { videoWidth: { value: 1280 }, videoHeight: { value: 720 } });
    preview.dispatchEvent(new h.window.Event('loadedmetadata'));
    assert.equal(h.$('.poster-tools').hidden, false);
    assert.equal(preview.controls, true);
    const picker = h.$('chunkify-poster-picker');
    assert.ok(picker);
    assert.equal(picker.getAttribute('for'), h.$('.preview').id);
    assert.equal(picker.session.id, 'pss_frame');
    assert.equal(h.$('.preview').controls, true);
    assert.equal(picker.querySelector('[slot="trigger"]').name, 'poster-trigger');
    assert.equal(picker.querySelector('[slot="saving"]').name, 'poster-saving');
    assert.equal(picker.querySelector('[slot="saved"]').name, 'poster-saved');
    assert.ok(!h.field.shadowRoot.innerHTML.includes('private'));
    h.server.statuses.push('playable');
    await h.tick(1000);
    assert.equal(h.field.state, 'ready');
    assert.equal(h.$('chunkify-poster-picker'), picker);
    assert.equal(h.$('.embed').getAttribute('src'), null);
    picker.dispatchEvent(new h.window.CustomEvent('poster-ready', { detail: { poster_url: 'https://cdn.test/new.jpg' } }));
    assert.equal(h.field.file.posterUrl, 'https://cdn.test/new.jpg');
    assert.equal(h.$('chunkify-poster-picker'), picker);
    await h.tick(1000);
    assert.equal(h.$('chunkify-poster-picker'), null);
    assert.equal(h.$('.preview').controls, false);
    assert.ok(h.$('.embed').getAttribute('src'));
    assert.equal(h.input().value, 'ast_new');
});

test('poster selection disappears at expiry and on reset', async t => {
    const h = setup(t);
    await flush();
    authorizePoster(h, 500);
    h.choose(); await flush();
    assert.ok(h.$('chunkify-poster-picker'));
    await h.tick(500);
    assert.equal(h.$('chunkify-poster-picker'), null);
    h.$('.remove').click(); await flush();
    h.server.completion.poster_session.expires_at = new Date(Date.now() + 2000).toISOString();
    h.choose(); await flush();
    assert.ok(h.$('chunkify-poster-picker'));
    h.$('.remove').click(); await flush();
    assert.equal(h.$('chunkify-poster-picker'), null);
    h.field.value = 'ast_saved';
    assert.equal(h.$('chunkify-poster-picker'), null);
});

async function editPoster(h, lifetime) {
    authorizePoster(h, lifetime);
    h.choose(); await flush();
    const preview = h.$('.preview');
    Object.defineProperties(preview, { videoWidth: { value: 1280 }, videoHeight: { value: 720 } });
    preview.dispatchEvent(new h.window.Event('loadedmetadata'));
    const picker = h.$('chunkify-poster-picker');
    assert.ok(picker);
    return { preview, picker };
}

test('the field announces a saved poster once, whatever the picker event options', async t => {
    const h = setup(t);
    await flush();
    const { picker } = await editPoster(h);
    const saved = [];
    h.field.addEventListener('poster-ready', event => saved.push(event.detail.poster_url));
    // An event that stays inside the field's shadow tree still reaches the page.
    picker.dispatchEvent(new h.window.CustomEvent('poster-ready', { detail: { poster_url: 'https://cdn.test/one.jpg' } }));
    assert.deepEqual(saved, ['https://cdn.test/one.jpg']);
    // One that crosses it is not announced twice.
    picker.dispatchEvent(new h.window.CustomEvent('poster-ready', { detail: { poster_url: 'https://cdn.test/two.jpg' }, bubbles: true, composed: true }));
    assert.deepEqual(saved, ['https://cdn.test/one.jpg', 'https://cdn.test/two.jpg']);
});

test('the camera stays after a save, and the last saved frame is kept once selection ends', async t => {
    const h = setup(t, { attrs: { player: 'off' } });
    await flush();
    const { preview, picker } = await editPoster(h, 5000);
    const saved = [];
    h.field.addEventListener('poster-ready', event => saved.push({ ...event.detail }));
    const save = (time, name, remaining) => {
        preview.currentTime = time;
        picker.dispatchEvent(new h.window.CustomEvent('poster-select', { detail: { time_seconds: time } }));
        // The user looks for another frame while the poster saves.
        preview.currentTime = time + 5;
        picker.dispatchEvent(new h.window.CustomEvent('poster-ready', { detail: { poster_url: `https://cdn.test/${name}.jpg`, replacements_remaining: remaining } }));
        assert.equal(preview.currentTime, time + 5, 'the video stays where the user is looking');
        assert.equal(h.field.file.posterUrl, `https://cdn.test/${name}.jpg`);
    };
    save(10, 'one', 9);
    await h.tick(1000);
    assert.ok(h.$('chunkify-poster-picker') === picker, 'the camera stays');
    assert.equal(preview.controls, true);
    save(20, 'two', 8);
    await h.tick(4000);
    assert.equal(h.$('chunkify-poster-picker'), null);
    assert.equal(preview.currentTime, 20);
    assert.deepEqual(saved, [{ poster_url: 'https://cdn.test/one.jpg' }, { poster_url: 'https://cdn.test/two.jpg' }]);
});

test('focus moves to the field when poster selection ends', async t => {
    const h = setup(t);
    await flush();
    let { picker } = await editPoster(h, 2000);
    picker.tabIndex = 0;
    picker.focus();
    picker.dispatchEvent(new h.window.CustomEvent('poster-ready', { detail: { poster_url: 'https://cdn.test/new.jpg' } }));
    await h.tick(1000);
    assert.ok(!h.$('chunkify-poster-picker'), 'poster selection ended');
    assert.ok(h.field.shadowRoot.activeElement === h.$('.remove'), 'focus is on Remove');

    h.$('.remove').click(); await flush();
    h.server.completion.poster_session.expires_at = new Date(Date.now() + 500).toISOString();
    h.choose(); await flush();
    picker = h.$('chunkify-poster-picker');
    picker.tabIndex = 0;
    picker.focus();
    await h.tick(500);
    assert.ok(!h.$('chunkify-poster-picker'), 'poster selection ended');
    assert.ok(h.field.shadowRoot.activeElement === h.$('.remove'), 'focus is on Remove');
});

test('without the player the still returns to the first frame unless a frame was saved', async t => {
    const h = setup(t, { attrs: { player: 'off' } });
    await flush();
    let { preview, picker } = await editPoster(h, 500);
    preview.currentTime = 20;
    await h.tick(500);
    assert.ok(!h.$('chunkify-poster-picker'), 'poster selection ended');
    assert.equal(preview.currentTime, 0.001);

    h.$('.remove').click(); await flush();
    h.server.completion.poster_session.expires_at = new Date(Date.now() + 5000).toISOString();
    ({ preview, picker } = await editPoster(h));
    preview.currentTime = 20;
    picker.dispatchEvent(new h.window.CustomEvent('poster-select', { detail: { time_seconds: 20 } }));
    // The user keeps seeking while the poster saves.
    preview.currentTime = 35;
    picker.dispatchEvent(new h.window.CustomEvent('poster-ready', { detail: { poster_url: 'https://cdn.test/new.jpg' } }));
    assert.equal(preview.currentTime, 20);
    preview.currentTime = 40;
    await h.tick(1000);
    assert.ok(!h.$('chunkify-poster-picker'), 'poster selection ended');
    assert.equal(preview.currentTime, 20);
});

test('a page that resets the field when the poster changes gets a clean field', async t => {
    const h = setup(t);
    await flush();
    const { preview, picker } = await editPoster(h);
    const saved = [];
    h.field.addEventListener('poster-ready', () => saved.push('poster-ready'));
    h.field.addEventListener('filechange', () => { if (h.field.file?.posterUrl === 'https://cdn.test/new.jpg') h.$('.remove').click(); }, { once: true });
    picker.dispatchEvent(new h.window.CustomEvent('poster-ready', { detail: { poster_url: 'https://cdn.test/new.jpg' } }));
    await flush();
    assert.equal(h.field.state, 'empty');
    assert.equal(preview.getAttribute('poster'), null);
    assert.deepEqual(saved, []);

    h.server.completion.poster_session.expires_at = new Date(Date.now() + 5000).toISOString();
    h.choose(); await flush();
    const next = h.$('chunkify-poster-picker');
    assert.ok(next);
    await h.tick(1000);
    assert.ok(h.$('chunkify-poster-picker') === next, 'the earlier save does not end the next selection');
});

test('review does not expose a frame selector', async t => {
    const h = setup(t, { config: { review: true } });
    await flush();
    authorizePoster(h);
    h.choose(); await flush();
    assert.equal(h.field.state, 'review');
    assert.equal(h.$('chunkify-poster-picker'), null);
});
