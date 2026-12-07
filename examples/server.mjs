// A stand-in for Chunkify's upload link, storage and embed endpoints, for trying the field locally.
// Nothing is stored: uploads are counted and discarded, and "processing" lasts a few seconds.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.PORT ?? 4174);
const origin = `http://localhost:${port}`;
const processingMs = Number(process.env.PROCESSING_MS ?? 6000);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };

const links = {
    ulk_demo: { accept: ['video/*'], max_file_size_bytes: 2 * 1024 ** 3, max_duration_seconds: 600, appearance: { mode: 'auto', light: { accent: '#7c3aed' }, dark: { accent: '#a78bfa' } } },
    ulk_review: { accept: ['video/*'], review: true },
    ulk_small: { accept: ['video/mp4'], max_file_size_bytes: 1024 * 1024 },
    ulk_failing: { accept: ['video/*'] },
    ulk_slow: { accept: ['video/*'] },
};
const uploads = new Map(); // token -> { assetId, completedAt, deleted }
const assets = new Map(); // assetId -> { playableAt, unavailable }
assets.set('ast_existing', { playableAt: 0 });
let counter = 0;

const json = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
};
const read = req => new Promise(resolve => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => { size += chunk.length; if (size < 1e6) chunks.push(chunk); });
    req.on('end', () => resolve({ size, text: size < 1e6 ? Buffer.concat(chunks).toString() : '' }));
});

createServer(async (req, res) => {
    const url = new URL(req.url, origin);
    const path = url.pathname;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Expose-Headers', 'ETag');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    let match;

    if ((match = path.match(/^\/upload\/(ulk_\w+)\/config$/)) && req.method === 'GET') {
        return links[match[1]] ? json(res, 200, { data: links[match[1]] }) : json(res, 404, { error: { message: 'Upload link not found.' } });
    }
    if ((match = path.match(/^\/upload\/(ulk_\w+)\/sessions$/)) && req.method === 'POST') {
        await read(req);
        if (!links[match[1]]) return json(res, 404, { error: { message: 'This upload link is no longer available.' } });
        if (match[1] === 'ulk_failing') return json(res, 429, { error: { message: 'This form has reached its upload limit. Try again later.' } });
        const token = `tok${++counter}`;
        uploads.set(token, {});
        return json(res, 201, { data: {
            upload_mode: 'single', upload_url: `${origin}/storage/${token}${match[1] === 'ulk_slow' ? '?delay=8000' : ''}`,
            completion_url: `${origin}/uploads/completion/${token}`, expires_at: new Date(Date.now() + 3600e3).toISOString(),
        } });
    }
    if ((match = path.match(/^\/storage\/(\w+)$/)) && req.method === 'PUT') {
        const { size } = await read(req);
        console.log(`stored ${size} bytes for ${match[1]}`);
        await new Promise(resolve => setTimeout(resolve, Number(url.searchParams.get('delay') ?? 0)));
        res.writeHead(200, { ETag: '"mock"' });
        return res.end();
    }
    if ((match = path.match(/^\/uploads\/completion\/(\w+)$/))) {
        const upload = uploads.get(match[1]);
        if (!upload) return json(res, 404, { error: { message: 'Upload not found.' } });
        await read(req);
        if (req.method === 'DELETE') {
            if (upload.assetId) assets.delete(upload.assetId);
            uploads.delete(match[1]);
            console.log(`deleted upload ${match[1]} and ${upload.assetId ?? 'no asset'}`);
            res.writeHead(204);
            return res.end();
        }
        upload.assetId ??= `ast_mock${counter}`;
        if (!assets.has(upload.assetId)) assets.set(upload.assetId, { playableAt: Date.now() + processingMs });
        return json(res, 200, { data: { id: `upl_${match[1]}`, status: 'completed', source_id: `src_${match[1]}`, asset_id: upload.assetId } });
    }
    if ((match = path.match(/^\/embed\/(ast_\w+)\/status$/))) {
        const asset = assets.get(match[1]);
        return json(res, 200, { status: !asset ? 'unavailable' : Date.now() >= asset.playableAt ? 'playable' : 'processing' });
    }
    if ((match = path.match(/^\/embed\/(ast_\w+)$/))) {
        res.writeHead(200, { 'Content-Type': types['.html'] });
        return res.end(`<!doctype html><body style="margin:0;height:100vh;display:grid;place-items:center;background:#111;color:#fff;font:16px system-ui">▶ Embed player for ${match[1]}</body>`);
    }
    if (path === '/submit' && req.method === 'POST') {
        const { text } = await read(req);
        res.writeHead(200, { 'Content-Type': types['.html'] });
        return res.end(`<!doctype html><body style="font:16px system-ui;padding:2rem"><h1>Form submitted</h1><pre>${decodeURIComponent(text).replace(/[<&]/g, '')}</pre><a href="/">Back</a></body>`);
    }

    const file = normalize(join(root, path === '/' ? 'examples/index.html' : path));
    if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
    try {
        const body = await readFile(file);
        res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(body);
    } catch {
        res.writeHead(404);
        res.end('Not found');
    }
}).listen(port, '127.0.0.1', () => console.log(`Video field example: ${origin}`));
