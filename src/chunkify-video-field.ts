import '@chunkify/uploader';
import type { ChunkifyUploader, UploadErrorDetail, UploadSession, UploadSuccessDetail } from '@chunkify/uploader';
import { icons, styles } from './styles';

export type VideoFieldState = 'empty' | 'uploading' | 'processing' | 'review' | 'ready' | 'error' | 'unavailable';
export type VideoFieldValueFormat = 'id' | 'embed-url';

export interface VideoFieldPalette { primary?: string; secondary?: string; accent?: string; }

/** The public settings of an upload link, returned by `GET {upload-link}/config`. */
export interface UploadLinkConfig {
    /** Accepted MIME types (`video/mp4`, `video/*`) or extensions (`.mov`). Defaults to any video. */
    accept?: string[];
    max_file_size_bytes?: number;
    max_duration_seconds?: number;
    /** Uploads stay private until approved, so the field does not wait for playback. */
    review?: boolean;
    /** Cloudflare Turnstile site key. When set, a token is sent with every session request. */
    turnstile_site_key?: string;
    appearance?: { mode?: 'auto' | 'light' | 'dark'; light?: VideoFieldPalette; dark?: VideoFieldPalette };
}

export interface VideoFieldLabels {
    add: string;
    hint: string;
    uploading: string;
    processing: string;
    review: string;
    remove: string;
    retry: string;
    unavailable: string;
    processingFailed: string;
    invalidType: string;
    tooLarge: string;
    tooLong: string;
    notConfigured: string;
    valueMissing: string;
    uploadPending: string;
    uploadFailed: string;
}

const defaultLabels: VideoFieldLabels = {
    add: 'Add video',
    hint: 'or drag and drop',
    uploading: 'Uploading…',
    processing: 'Processing…',
    review: 'Awaiting review',
    remove: 'Remove video',
    retry: 'Retry',
    unavailable: 'This video is unavailable.',
    processingFailed: 'This video could not be processed. Remove it and add another.',
    invalidType: 'Choose a video file.',
    tooLarge: 'This video is larger than the {limit} limit.',
    tooLong: 'This video is longer than the {limit} limit.',
    notConfigured: 'This field has no upload link.',
    valueMissing: 'Add a video.',
    uploadPending: 'Wait for the video to finish uploading.',
    uploadFailed: 'The video did not upload. Retry or remove it.',
};

const DEFAULT_ORIGIN = 'https://chunkify.dev';
const ASSET_ID = /ast_[A-Za-z0-9]+/;
const HEX_COLOR = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const VIDEO_EXTENSIONS = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|mpg|mpeg|ts|mts|m2ts|3gp|ogv|mxf)$/i;
const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** A failure the uploader reports without offering Retry. */
const rejection = (message: string) => ({ message, status: -2 });

function formatBytes(bytes: number) {
    const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
    let value = bytes, unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
    return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function formatDuration(seconds: number) {
    if (seconds < 60) return `${Math.round(seconds)} s`;
    const minutes = seconds / 60;
    return minutes < 60 ? `${Math.round(minutes)} min` : `${(minutes / 60).toFixed(1).replace(/\.0$/, '')} h`;
}

interface Turnstile {
    render(container: HTMLElement, options: Record<string, unknown>): string;
    execute(container: HTMLElement | string): void;
    reset(id: string): void;
    remove(id: string): void;
}
let turnstileScript: Promise<Turnstile> | undefined;

function loadTurnstile(): Promise<Turnstile> {
    const api = () => (window as unknown as { turnstile?: Turnstile }).turnstile;
    turnstileScript ??= new Promise<Turnstile>((resolve, reject) => {
        if (api()) return resolve(api()!);
        const script = document.createElement('script');
        script.src = TURNSTILE_SRC;
        script.async = true;
        script.onload = () => api() ? resolve(api()!) : reject(new Error());
        script.onerror = () => reject(new Error());
        document.head.append(script);
    }).catch(error => { turnstileScript = undefined; throw error; });
    return turnstileScript;
}

const ElementBase = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

export class ChunkifyVideoField extends ElementBase {
    static formAssociated = true;
    static observedAttributes = ['name', 'value', 'upload-link', 'required', 'disabled', 'value-format'];

    private internals?: ElementInternals;
    private initialized = false;
    private _state: VideoFieldState = 'empty';
    private _labels: VideoFieldLabels = { ...defaultLabels };
    private assetId = '';
    private input!: HTMLInputElement;
    private uploader!: ChunkifyUploader;
    private root!: HTMLElement;
    private config?: UploadLinkConfig;
    private configRequest?: Promise<UploadLinkConfig | undefined>;
    /** The session of the video uploaded in this field, kept so removing it can delete the upload. */
    private session?: UploadSession;
    private previewUrl?: string;
    private metadata?: Promise<{ duration: number } | undefined>;
    private poll?: ReturnType<typeof setTimeout>;
    private pollAttempt = 0;
    private challenge?: { container: HTMLElement; id: string };
    private form?: HTMLFormElement | null;
    private formDisabled = false;
    private resetting = false;

    constructor() {
        super();
        this.attachShadow({ mode: 'open', delegatesFocus: true });
        try { this.internals = this.attachInternals?.(); } catch { /* Validation falls back to the submit listener. */ }
    }

    connectedCallback() {
        if (!this.initialized) {
            this.render();
            this.initialized = true;
            const initial = this.getAttribute('value');
            if (initial) this.setValue(initial, false);
        }
        this.adoptInput();
        this.writeValue(false);
        this.form = this.closest('form');
        this.form?.addEventListener('submit', this.onSubmit, true);
        this.sync();
        void this.loadConfig();
        if (this._state === 'processing') this.schedulePoll(0);
    }

    disconnectedCallback() {
        this.form?.removeEventListener('submit', this.onSubmit, true);
        this.form = undefined;
        clearTimeout(this.poll);
        this.removeChallenge();
    }

    attributeChangedCallback(name: string, previous: string | null, value: string | null) {
        if (!this.initialized || previous === value) return;
        if (name === 'value') {
            if ((value ?? '') !== this.value) this.setValue(value ?? '', false);
            return;
        }
        if (name === 'upload-link') {
            this.config = this.configRequest = undefined;
            void this.loadConfig();
        }
        if (name === 'value-format') this.writeValue(false);
        this.sync();
    }

    formResetCallback() { this.clear(false); }
    formDisabledCallback(disabled: boolean) { this.formDisabled = disabled; this.sync(); }

    /** The submitted value: the Asset ID, or the embed URL when `value-format="embed-url"`. Empty until a video is uploaded. */
    get value(): string {
        if (!this.assetId) return '';
        return this.valueFormat === 'embed-url' ? this.embedUrl : this.assetId;
    }
    set value(value: string) { this.setValue(value ?? '', false); }

    /** The Asset ID of the video, whatever the value format. */
    get asset(): string { return this.assetId; }
    get state(): VideoFieldState { return this._state; }
    get embedUrl(): string { return this.assetId ? `${this.embedOrigin}/embed/${this.assetId}` : ''; }

    get name(): string { return this.getAttribute('name') ?? ''; }
    set name(value: string) { this.setAttribute('name', value); }
    get uploadLink(): string { return this.getAttribute('upload-link') ?? ''; }
    set uploadLink(value: string) { this.setAttribute('upload-link', value); }
    get required(): boolean { return this.hasAttribute('required'); }
    set required(value: boolean) { this.toggleAttribute('required', Boolean(value)); }
    get disabled(): boolean { return this.hasAttribute('disabled'); }
    set disabled(value: boolean) { this.toggleAttribute('disabled', Boolean(value)); }
    get valueFormat(): VideoFieldValueFormat { return this.getAttribute('value-format') === 'embed-url' ? 'embed-url' : 'id'; }
    set valueFormat(value: VideoFieldValueFormat) { this.setAttribute('value-format', value); }

    /** Replaces any of the field's texts, for translation. */
    get labels(): VideoFieldLabels { return this._labels; }
    set labels(value: Partial<VideoFieldLabels>) {
        this._labels = { ...defaultLabels, ...value };
        if (this.initialized) { this.renderLabels(); this.sync(); }
    }

    get validity(): ValidityState | undefined { return this.internals?.validity; }
    get validationMessage(): string { return this.invalidReason(); }
    checkValidity(): boolean { return this.internals?.checkValidity?.() ?? !this.invalidReason(); }
    reportValidity(): boolean { return this.internals?.reportValidity?.() ?? !this.invalidReason(); }

    /** Removes the video. A video uploaded in this field is also deleted from Chunkify. */
    removeVideo() { this.clear(true); }

    private get embedOrigin(): string {
        const explicit = this.getAttribute('embed-origin');
        if (explicit) return explicit.replace(/\/+$/, '');
        if (!this.uploadLink) return DEFAULT_ORIGIN;
        try { return new URL(this.uploadLink, document.baseURI).origin; } catch { return DEFAULT_ORIGIN; }
    }

    private get isDisabled() { return this.disabled || this.formDisabled; }

    private $<T extends HTMLElement>(selector: string) { return this.shadowRoot!.querySelector<T>(selector)!; }

    private render() {
        this.shadowRoot!.innerHTML = `
            <style>${styles}</style>
            <chunkify-uploader drop>
                <div class="root" part="root" data-state="empty">
                    <button type="button" class="zone" part="dropzone">
                        ${icons.upload}
                        <span class="add" part="label"></span>
                        <span class="hint" part="hint"></span>
                    </button>
                    <div class="stage" part="stage">
                        <video class="preview" muted playsinline preload="metadata" tabindex="-1"></video>
                        <div class="tile">${icons.video}<span class="name"></span><span class="size"></span></div>
                        <iframe class="embed" part="embed" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen></iframe>
                        <div class="overlay"><span class="spinner"></span><span class="status"></span></div>
                        <button type="button" class="remove" part="remove">${icons.close}</button>
                    </div>
                    <div class="progress" part="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100"><div class="bar"></div></div>
                    <div class="message" part="message" role="status" aria-live="polite"></div>
                    <div class="actions"><button type="button" class="retry" part="retry"></button></div>
                </div>
            </chunkify-uploader>
            <slot name="challenge"></slot>
        `;
        this.root = this.$('.root');
        this.uploader = this.$<ChunkifyUploader>('chunkify-uploader');
        this.uploader.upload = file => this.createSession(file);
        this.renderLabels();

        this.$('.zone').addEventListener('click', event => {
            event.currentTarget!.dispatchEvent(new CustomEvent('file-select-clicked', { bubbles: true }));
        });
        this.$('.remove').addEventListener('click', () => this.clear(true));
        this.$('.retry').addEventListener('click', () => {
            this.setState('uploading');
            this.uploader.retry();
        });

        // A file dropped outside an active drop zone would otherwise replace the page.
        for (const type of ['dragover', 'drop']) this.addEventListener(type, event => event.preventDefault());
        // Only the empty field accepts a drop; the capture phase reaches the uploader's listeners first.
        const closed = () => this.isDisabled || this._state !== 'empty';
        for (const type of ['dragover', 'drop']) {
            this.uploader.addEventListener(type, event => {
                if (closed()) { event.preventDefault(); event.stopImmediatePropagation(); }
            }, true);
        }

        this.uploader.addEventListener('file-selected', event => this.onFileSelected((event as CustomEvent<{ file: File }>).detail.file));
        this.uploader.addEventListener('upload-progress', event => this.onProgress((event as CustomEvent<{ progress: number }>).detail.progress));
        this.uploader.addEventListener('upload-success', event => this.onSuccess((event as CustomEvent<UploadSuccessDetail>).detail));
        this.uploader.addEventListener('upload-error', event => this.onError((event as CustomEvent<UploadErrorDetail>).detail));
        // The uploader resets itself when it leaves the page, which aborts the transfer.
        this.uploader.addEventListener('upload-reset', () => {
            if (!this.resetting && (this._state === 'uploading' || this._state === 'error')) this.clear(false);
        });

        const preview = this.$<HTMLVideoElement>('.preview');
        preview.addEventListener('loadedmetadata', () => {
            if (preview.videoWidth && preview.videoHeight) {
                this.root.style.setProperty('--_ratio', `${preview.videoWidth} / ${preview.videoHeight}`);
                this.root.style.setProperty('--_ratio-number', String(preview.videoWidth / preview.videoHeight));
                this.root.dataset.preview = 'video';
            }
        });
        preview.addEventListener('error', () => { delete this.root.dataset.preview; });
    }

    private renderLabels() {
        const labels = this._labels;
        this.$('.add').textContent = labels.add;
        this.$('.hint').textContent = labels.hint;
        this.$('.retry').textContent = labels.retry;
        this.$('.remove').setAttribute('aria-label', labels.remove);
        this.$('.remove').title = labels.remove;
    }

    /** The hidden input lives in the page's own DOM so form libraries that read inputs directly collect it. */
    private adoptInput() {
        let input = this.querySelector<HTMLInputElement>(':scope > input[data-chunkify-video-field]');
        if (!input) {
            input = document.createElement('input');
            input.type = 'hidden';
            input.setAttribute('data-chunkify-video-field', '');
            this.append(input);
        }
        this.input = input;
    }

    /** Reflects the current state in the shadow DOM, the hidden input and form validation. */
    private sync() {
        if (!this.initialized || !this.input) return;
        const disabled = this.isDisabled;
        this.input.name = this.name;
        this.input.disabled = disabled;
        for (const button of this.shadowRoot!.querySelectorAll('button')) button.disabled = disabled;
        this.root.dataset.state = this._state;
        this.$('.status').textContent = this._state === 'review' ? this._labels.review : this._labels.processing;
        if (this._state === 'unavailable') this.$('.message').textContent = this._labels.unavailable;
        this.setAttribute('state', this._state);

        const reason = this.invalidReason();
        const anchor = this._state === 'empty' ? this.$('.zone') : this.$('.remove');
        try {
            if (reason) this.internals?.setValidity(this._state === 'empty' ? { valueMissing: true } : { customError: true }, reason, anchor);
            else this.internals?.setValidity({});
        } catch { /* Validation falls back to the submit listener. */ }
    }

    private invalidReason(): string {
        if (this.isDisabled) return '';
        if (this._state === 'uploading') return this._labels.uploadPending;
        if (this._state === 'error') return this._labels.uploadFailed;
        if (this._state === 'empty' && this.required) return this._labels.valueMissing;
        return '';
    }

    /** Blocks submission for forms that skip native validation (`novalidate`, scripted submits). */
    private onSubmit = (event: Event) => {
        const reason = this._state === 'uploading' || this._state === 'error' ? this.invalidReason() : '';
        if (!reason) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (this._state === 'uploading') this.$('.message').textContent = reason;
        this.$('.remove').focus();
    };

    private setState(state: VideoFieldState) {
        const changed = state !== this._state;
        this._state = state;
        this.sync();
        if (changed) this.dispatchEvent(new CustomEvent('statechange', { detail: { state } }));
    }

    private writeValue(notify: boolean) {
        if (!this.input) return;
        const changed = this.input.value !== this.value;
        this.input.value = this.value;
        // Dispatched from the input so listeners on the input, the field and the form all see it.
        if (changed && notify) this.input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    /** Shows a video that already exists, such as the saved value of an edit form. */
    private setValue(value: string, notify: boolean) {
        const assetId = value.match(ASSET_ID)?.[0] ?? '';
        if (!assetId) { this.clear(false, notify); return; }
        if (assetId === this.assetId) { this.writeValue(notify); return; }
        this.resetMedia();
        this.assetId = assetId;
        this.writeValue(notify);
        this.setState('processing');
        this.schedulePoll(0);
    }

    private clear(deleteUpload: boolean, notify = true) {
        const session = this.session;
        this.resetMedia();
        this.assetId = '';
        this.writeValue(notify);
        this.setState('empty');
        // Deleting is best effort: the page may be closing, and an unfinished session expires by itself.
        if (deleteUpload && session) {
            void fetch(session.completion_url, { method: 'DELETE', credentials: 'omit', keepalive: true }).catch(() => {});
        }
    }

    private resetMedia() {
        clearTimeout(this.poll);
        this.pollAttempt = 0;
        this.session = undefined;
        this.metadata = undefined;
        if (!this.initialized) return;
        this.resetUploader();
        const preview = this.$<HTMLVideoElement>('.preview');
        preview.removeAttribute('src');
        preview.load?.();
        if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
        this.previewUrl = undefined;
        this.$<HTMLIFrameElement>('.embed').removeAttribute('src');
        delete this.root.dataset.preview;
        delete this.root.dataset.retryable;
        this.root.style.removeProperty('--_ratio');
        this.root.style.removeProperty('--_ratio-number');
        this.$('.name').textContent = this.$('.size').textContent = this.$('.message').textContent = '';
        this.setProgress(0);
        this.removeChallenge();
    }

    private resetUploader() {
        this.resetting = true;
        try { this.uploader.reset(); } finally { this.resetting = false; }
    }

    private onFileSelected(file: File) {
        this.assetId = '';
        this.session = undefined;
        delete this.root.dataset.retryable;
        this.$('.name').textContent = file.name;
        this.$('.size').textContent = formatBytes(file.size);
        this.$('.message').textContent = this._labels.uploading;
        this.setProgress(0);

        // The browser shows the first frame when it can decode the file; the tile stays otherwise.
        const preview = this.$<HTMLVideoElement>('.preview');
        this.previewUrl = URL.createObjectURL(file);
        this.metadata = new Promise(resolve => {
            const done = (value?: { duration: number }) => {
                clearTimeout(timer);
                preview.removeEventListener('loadedmetadata', loaded);
                preview.removeEventListener('error', failed);
                resolve(value);
            };
            const loaded = () => done(Number.isFinite(preview.duration) ? { duration: preview.duration } : undefined);
            const failed = () => done();
            const timer = setTimeout(done, 3000);
            preview.addEventListener('loadedmetadata', loaded);
            preview.addEventListener('error', failed);
        });
        preview.src = `${this.previewUrl}#t=0.001`;

        this.setState('uploading');
        this.writeValue(true);
    }

    private setProgress(percent: number) {
        const value = Math.max(0, Math.min(100, Math.round(percent)));
        this.$('.bar').style.width = `${value}%`;
        this.$('.progress').setAttribute('aria-valuenow', String(value));
    }

    private onProgress(percent: number) {
        if (this._state !== 'uploading') return;
        this.setProgress(percent);
        this.$('.message').textContent = `${this._labels.uploading} ${Math.round(percent)}%`;
        this.dispatchEvent(new CustomEvent('upload-progress', { detail: { progress: percent } }));
    }

    private onSuccess(detail: UploadSuccessDetail) {
        const assetId = detail.data?.asset_id;
        if (!assetId) {
            this.onError({ error: 'The upload link did not create a video.', status: -1 });
            return;
        }
        this.assetId = assetId;
        this.writeValue(true);
        this.dispatchEvent(new CustomEvent('upload-success', { detail: { assetId, file: detail.file } }));
        if (this.config?.review) { this.setState('review'); return; }
        this.setState('processing');
        this.schedulePoll(1000);
    }

    private onError(detail: UploadErrorDetail) {
        this.root.toggleAttribute('data-retryable', this.uploader.hasAttribute('retryable'));
        this.$('.message').textContent = detail.error;
        this.setState('error');
        this.dispatchEvent(new CustomEvent('upload-error', { detail }));
    }

    private schedulePoll(delay: number) {
        clearTimeout(this.poll);
        if (!this.isConnected || !this.assetId) return;
        this.poll = setTimeout(() => void this.checkStatus(), delay);
    }

    /** Swaps the local preview for the embed player once the video can play. */
    private async checkStatus() {
        const assetId = this.assetId;
        let status: unknown;
        try {
            const response = await fetch(`${this.embedOrigin}/embed/${assetId}/status`, { credentials: 'omit', cache: 'no-store' });
            if (response.ok) {
                const body = await response.json();
                status = body?.data?.status ?? body?.status;
            }
        } catch { /* Keep waiting; the next attempt may reach the server. */ }
        if (assetId !== this.assetId || this._state !== 'processing') return;

        if (status === 'playable') {
            this.$<HTMLIFrameElement>('.embed').src = this.embedUrl;
            this.$<HTMLIFrameElement>('.embed').title = 'Video player';
            this.setState('ready');
            this.dispatchEvent(new CustomEvent('ready', { detail: { assetId } }));
        } else if (status === 'unavailable' && this.session) {
            // The video uploaded here was rejected or failed, so the form must not submit it.
            this.assetId = '';
            this.writeValue(true);
            this.resetUploader();
            this.onError({ error: this._labels.processingFailed, status: -1 });
        } else if (status === 'unavailable') {
            this.setState('unavailable');
        } else if (this.pollAttempt < 400) {
            this.schedulePoll(Math.min(2000 * 1.5 ** this.pollAttempt++, 15000));
        }
    }

    private loadConfig(): Promise<UploadLinkConfig | undefined> {
        const link = this.uploadLink;
        if (!link || !this.isConnected) return Promise.resolve(undefined);
        this.configRequest ??= fetch(`${link.replace(/\/+$/, '')}/config`, { credentials: 'omit' })
            .then(async response => {
                if (!response.ok) return undefined;
                const body = await response.json();
                const config: UploadLinkConfig = body?.data ?? body;
                if (link !== this.uploadLink) return undefined;
                this.config = config;
                this.applyConfig(config);
                return config;
            })
            .catch(() => undefined);
        return this.configRequest;
    }

    private applyConfig(config: UploadLinkConfig) {
        // The uploader has no accept option; its picker otherwise also offers audio files.
        const picker = this.uploader.shadowRoot?.querySelector<HTMLInputElement>('input[type="file"]');
        if (picker) picker.accept = config.accept?.length ? config.accept.join(',') : 'video/*';

        const appearance = config.appearance;
        const dark = appearance?.mode === 'dark' ||
            (appearance?.mode !== 'light' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches);
        const accent = (dark ? appearance?.dark : appearance?.light)?.accent;
        if (accent && HEX_COLOR.test(accent)) this.style.setProperty('--_project-accent', accent);
        else this.style.removeProperty('--_project-accent');
    }

    private accepts(file: File): boolean {
        const accept = this.config?.accept;
        if (!accept?.length) return file.type.startsWith('video/') || (!file.type && VIDEO_EXTENSIONS.test(file.name));
        return accept.some(rule => {
            rule = rule.trim().toLowerCase();
            if (rule.startsWith('.')) return file.name.toLowerCase().endsWith(rule);
            if (rule.endsWith('/*')) return file.type.startsWith(rule.slice(0, -1));
            return file.type === rule;
        });
    }

    /** Validates the file against the link's limits, then asks the upload link for an Upload session. */
    private async createSession(file: File): Promise<UploadSession> {
        const link = this.uploadLink.replace(/\/+$/, '');
        if (!link) throw rejection(this._labels.notConfigured);
        const config = await this.loadConfig();
        if (!this.accepts(file)) throw rejection(this._labels.invalidType);
        if (config?.max_file_size_bytes && file.size > config.max_file_size_bytes) {
            throw rejection(this._labels.tooLarge.replace('{limit}', formatBytes(config.max_file_size_bytes)));
        }
        if (config?.max_duration_seconds) {
            const metadata = await this.metadata;
            if (metadata && metadata.duration > config.max_duration_seconds) {
                throw rejection(this._labels.tooLong.replace('{limit}', formatDuration(config.max_duration_seconds)));
            }
        }
        const turnstileToken = config?.turnstile_site_key ? await this.solveChallenge(config.turnstile_site_key) : undefined;

        let response: Response;
        try {
            response = await fetch(`${link}/sessions`, {
                method: 'POST', credentials: 'omit',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    filename: file.name,
                    content_type: file.type || 'application/octet-stream',
                    file_size_bytes: file.size,
                    ...(turnstileToken ? { turnstile_token: turnstileToken } : {}),
                }),
            });
        } catch {
            throw { message: 'Could not reach the upload link. Check your connection, then retry.', status: 0 };
        }
        let body: any;
        try { body = await response.json(); } catch { /* Proxies may answer without JSON. */ }
        if (!response.ok) {
            const message = typeof body?.error?.message === 'string' ? body.error.message : `The upload could not start (${response.status}).`;
            // Only overload and server failures are worth retrying; the link's own refusals are final.
            const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
            throw { message, status: retryable ? response.status : -2 };
        }
        this.session = (body?.data ?? body) as UploadSession;
        return this.session;
    }

    /** Runs Cloudflare Turnstile in the page's own DOM, where its widget is supported, shown through a slot. */
    private async solveChallenge(siteKey: string): Promise<string> {
        let turnstile: Turnstile;
        try { turnstile = await loadTurnstile(); } catch {
            throw { message: 'The security check could not load. Check your connection, then retry.', status: 0 };
        }
        this.removeChallenge();
        const container = document.createElement('div');
        container.slot = 'challenge';
        this.append(container);
        return new Promise<string>((resolve, reject) => {
            const fail = () => reject({ message: 'The security check did not complete. Retry.', status: 0 });
            const id = turnstile.render(container, {
                sitekey: siteKey, appearance: 'interaction-only', execution: 'execute',
                callback: (token: string) => resolve(token),
                'error-callback': fail, 'timeout-callback': fail,
            });
            this.challenge = { container, id };
            turnstile.execute(container);
        }).finally(() => this.removeChallenge());
    }

    private removeChallenge() {
        if (!this.challenge) return;
        const { container, id } = this.challenge;
        this.challenge = undefined;
        try { (window as unknown as { turnstile?: Turnstile }).turnstile?.remove(id); } catch { /* Already removed. */ }
        container.remove();
    }
}

if (typeof window !== 'undefined' && !customElements.get('chunkify-video-field')) {
    customElements.define('chunkify-video-field', ChunkifyVideoField);
}

declare global {
    interface HTMLElementTagNameMap {
        'chunkify-video-field': ChunkifyVideoField;
    }
}
