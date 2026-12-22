import '@chunkify/uploader';
import type { ChunkifyUploader, UploadErrorDetail, UploadSession, UploadSuccessDetail } from '@chunkify/uploader';
import { icons, styles } from './styles';

export type VideoFieldState = 'empty' | 'uploading' | 'processing' | 'review' | 'ready' | 'error' | 'unavailable';
export type VideoFieldValueFormat = 'id' | 'embed-url';
export type VideoFieldPlayer = 'on' | 'off';

/** What the field knows about the video file chosen in it. */
export interface VideoFieldFile {
    name: string;
    /** Size in bytes. */
    size: number;
    type: string;
    /** Length in seconds, when the browser can read the file. */
    duration?: number;
    /** A still image of the video's first frame, when the browser can decode the file. */
    posterUrl?: string;
}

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
    ready: string;
    removed: string;
    player: string;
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
    ready: 'Video ready.',
    removed: 'Video removed.',
    player: 'Video player',
};

const labelAttribute = (key: string) => `label-${key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`;
const labelKeys = Object.keys(defaultLabels) as (keyof VideoFieldLabels)[];
const previewStates: VideoFieldState[] = ['empty', 'uploading', 'processing', 'review', 'ready', 'error', 'unavailable'];

const DEFAULT_ORIGIN = 'https://chunkify.dev';
const ASSET_ID = /ast_[A-Za-z0-9]+/;
/** Seconds into the local file where its still image is taken: a frame most browsers can decode without playing. */
const FIRST_FRAME = 0.001;
const VIDEO_EXTENSIONS = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|mpg|mpeg|ts|mts|m2ts|3gp|ogv|mxf)$/i;
const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** The still image a previewed step shows where a real upload has the video's first frame. */
const PREVIEW_POSTER = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
    + '<stop offset="0" stop-color="#d4d4d8"/><stop offset="1" stop-color="#a1a1aa"/></linearGradient></defs>'
    + '<rect width="320" height="180" fill="url(#g)"/><circle cx="160" cy="90" r="30" fill="#fff" fill-opacity=".85"/>'
    + '<path d="M151 75v30l25-15z" fill="#52525b"/></svg>');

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

/** A length for people, such as "0:32" or "1:04:10". */
function formatClock(seconds: number) {
    const total = Math.max(0, Math.round(seconds));
    const hours = Math.floor(total / 3600), minutes = Math.floor((total % 3600) / 60), rest = String(total % 60).padStart(2, '0');
    return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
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
    static observedAttributes = ['name', 'value', 'upload-link', 'required', 'disabled', 'value-format', 'player', 'preview', 'preview-poster', 'preview-player', ...labelKeys.map(labelAttribute)];

    private internals?: ElementInternals;
    private initialized = false;
    private _state: VideoFieldState = 'empty';
    private _labels: VideoFieldLabels = { ...defaultLabels };
    private labelOverrides: Partial<VideoFieldLabels> = {};
    private _message = '';
    private previewing = false;
    private assetId = '';
    private input!: HTMLInputElement;
    private uploader!: ChunkifyUploader;
    private root!: HTMLElement;
    private config?: UploadLinkConfig;
    private configRequest?: Promise<UploadLinkConfig | undefined>;
    /** The session of the video uploaded in this field, kept so removing it can delete the upload. */
    private session?: UploadSession;
    private previewUrl?: string;
    private posterTimer?: ReturnType<typeof setTimeout>;
    private frameTimer?: ReturnType<typeof setTimeout>;
    private fileInfo?: VideoFieldFile;
    private metadata?: Promise<{ duration: number } | undefined>;
    private poll?: ReturnType<typeof setTimeout>;
    private pollAttempt = 0;
    private challenge?: { container: HTMLElement; id: string };
    private form?: HTMLFormElement | null;
    private formDisabled = false;
    private resetting = false;
    private _progress = 0;

    constructor() {
        super();
        this.attachShadow({ mode: 'open', delegatesFocus: true });
        try { this.internals = this.attachInternals?.(); } catch { /* Validation falls back to the submit listener. */ }
    }

    connectedCallback() {
        if (!this.initialized) {
            this.render();
            this.initialized = true;
            this.refreshLabels();
            const initial = this.getAttribute('value');
            if (initial) this.setValue(initial, false);
        }
        this.adoptInput();
        this.writeValue(false);
        this.form = this.closest('form');
        this.form?.addEventListener('submit', this.onSubmit, true);
        this.sync();
        void this.loadConfig();
        if (this.hasAttribute('preview')) this.showPreview();
        else if (this._state === 'processing') this.schedulePoll(0);
    }

    disconnectedCallback() {
        this.form?.removeEventListener('submit', this.onSubmit, true);
        this.form = undefined;
        this.clearPoster();
        clearTimeout(this.poll);
        this.removeChallenge();
    }

    attributeChangedCallback(name: string, previous: string | null, value: string | null) {
        if (!this.initialized || previous === value) return;
        if (name === 'value') {
            if ((value ?? '') !== this.value) this.setValue(value ?? '', false);
            return;
        }
        if (name.startsWith('preview')) { this.showPreview(); return; }
        if (name.startsWith('label-')) { this.refreshLabels(); return; }
        if (name === 'upload-link') {
            this.config = this.configRequest = undefined;
            void this.loadConfig();
        }
        if (name === 'value-format') this.writeValue(false);
        if (name === 'player' && this._state === 'ready') this.showPlayer();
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
    /** `off` keeps the video's first frame once it is ready, instead of loading the player. */
    get player(): VideoFieldPlayer { return this.getAttribute('player') === 'off' ? 'off' : 'on'; }
    set player(value: VideoFieldPlayer) { this.setAttribute('player', value); }
    /** The file chosen in this field, or `null` for an empty field or a saved value. */
    get file(): VideoFieldFile | null { return this.fileInfo ? { ...this.fileInfo } : null; }

    /**
     * The field's texts. Each one can be replaced for translation, with a `label-*` attribute
     * such as `label-add`, or through this property, which wins over the attributes.
     */
    get labels(): VideoFieldLabels { return this._labels; }
    set labels(value: Partial<VideoFieldLabels>) {
        this.labelOverrides = { ...value };
        this.refreshLabels();
    }

    private refreshLabels() {
        const fromAttributes: Partial<VideoFieldLabels> = {};
        for (const key of labelKeys) {
            const value = this.getAttribute(labelAttribute(key));
            if (value !== null) fromAttributes[key] = value;
        }
        this._labels = { ...defaultLabels, ...fromAttributes, ...this.labelOverrides };
        if (this.initialized) { this.renderLabels(); this.sync(); }
    }

    get validity(): ValidityState | undefined { return this.internals?.validity; }
    get validationMessage(): string { return this.invalidReason(); }
    checkValidity(): boolean { return this.internals?.checkValidity?.() ?? !this.invalidReason(); }
    reportValidity(): boolean { return this.internals?.reportValidity?.() ?? !this.invalidReason(); }

    /**
     * The `preview` attribute shows one of the field's states without uploading anything,
     * for design tools and style guides: `preview="uploading"`. Removing it returns to the real field.
     * `preview-poster` is the image shown as the video's first frame, and `preview-player` the page
     * shown in place of the player.
     */
    private showPreview() {
        if (!this.initialized) return;
        const requested = this.getAttribute('preview') as VideoFieldState | null;
        if (requested === null && !this.previewing) return;
        const state = requested && previewStates.includes(requested) ? requested : 'empty';
        this.previewing = requested !== null;
        this.resetMedia();
        this.assetId = '';
        if (state !== 'empty') {
            const poster = this.getAttribute('preview-poster');
            this.setFile({ name: 'video.mp4', size: 9_880_646, type: 'video/mp4', duration: 32, posterUrl: poster || PREVIEW_POSTER });
            this.$('.name').textContent = 'video.mp4';
            // A given image stands in for the first frame of the built-in frame too.
            if (poster) { this.$('.preview').setAttribute('poster', poster); this.root.dataset.preview = 'video'; }
        }
        if (state === 'processing' || state === 'review') this.setMessage(state === 'review' ? this._labels.review : this._labels.processing);
        if (state === 'uploading' || state === 'error') {
            this.setMessage(state === 'error' ? this._labels.uploadFailed : `${this._labels.uploading} 40%`);
            this.root.toggleAttribute('data-retryable', state === 'error');
            this.setProgress(state === 'error' ? 0 : 40);
        }
        this.setState(state);
        if (state === 'ready') this.showPlayer();
    }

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
                <div class="root" data-state="empty">
                    <button type="button" class="zone">
                        ${icons.upload}
                        <span class="add"></span>
                        <span class="hint"></span>
                    </button>
                    <slot name="trigger" class="trigger"></slot>
                    <div class="frame">
                        <div class="stage">
                            <video id="poster-preview" class="preview" muted playsinline preload="metadata" tabindex="-1"></video>
                            <div class="tile">${icons.video}<span class="details"><span class="name"></span><span class="size"></span></span></div>
                            <iframe class="embed" title="" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen></iframe>
                            <div class="overlay"><slot name="processing"><span class="spinner"></span><span class="status"></span></slot></div>
                        </div>
                        <slot name="media" class="media"></slot>
                        <div class="poster-tools" hidden></div>
                        <slot name="remove"><button type="button" class="remove">${icons.close}</button></slot>
                    </div>
                    <slot name="progress" class="progress-slot">
                        <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100"><div class="bar"></div></div>
                    </slot>
                    <slot name="message" class="message-slot"><div class="message"></div></slot>
                    <div class="actions"><slot name="retry"><button type="button" class="retry"></button></slot></div>
                </div>
            </chunkify-uploader>
            <slot name="challenge"></slot>
            <div class="live" role="status" aria-live="polite"></div>
        `;
        this.root = this.$('.root');
        this.uploader = this.$<ChunkifyUploader>('chunkify-uploader');
        this.uploader.upload = file => this.createSession(file);
        // Videos only from the first tap, before the link's settings arrive.
        this.applyConfig({});
        this.renderLabels();

        const open = () => {
            if (this.isDisabled || this._state !== 'empty') return;
            this.$('.trigger').dispatchEvent(new CustomEvent('file-select-clicked', { bubbles: true }));
        };
        this.$('.zone').addEventListener('click', open);
        // The page's own element in the trigger, remove or retry slot does what that slot is for.
        const slotActions: Record<string, () => void> = { trigger: () => open(), remove: () => remove(), retry: () => retry() };
        this.addEventListener('click', event => {
            if (event.target === this || !(event.target instanceof Element) || !this.contains(event.target)) return;
            let own: Element = event.target;
            while (own.parentElement && own.parentElement !== this) own = own.parentElement;
            const action = slotActions[own.getAttribute('slot') ?? ''];
            if (!action) return;
            // A link or control nested in the page's element keeps its own behavior.
            const control = event.target.closest('a[href], button, input, select, textarea, summary, label, [contenteditable]');
            if (control && control !== own && own.contains(control)) return;
            // A page's own button must not submit the form it sits in.
            event.preventDefault();
            action();
        });
        const retry = () => {
            if (this.isDisabled || this._state !== 'error') return;
            this.setState('uploading');
            this.uploader.retry();
        };
        const remove = () => { if (!this.isDisabled) this.clear(true); };
        // The page's own progress element says how far the upload is, so the built-in text steps aside.
        const progress = this.$<HTMLSlotElement>('.progress-slot');
        const trigger = this.$<HTMLSlotElement>('.trigger');
        const ownTrigger = () => this.root.toggleAttribute('data-own-trigger', (trigger.assignedElements?.().length ?? 0) > 0);
        trigger.addEventListener('slotchange', ownTrigger);
        ownTrigger();
        const ownProgress = () => this.root.toggleAttribute('data-own-progress', (progress.assignedElements?.().length ?? 0) > 0);
        progress.addEventListener('slotchange', ownProgress);
        ownProgress();
        // The page's own element in the media slot stands in for the built-in frame.
        this.$('.media').addEventListener('slotchange', () => this.sync());
        this.$('.remove').addEventListener('click', remove);
        this.$('.retry').addEventListener('click', retry);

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
        // The field carries the drag-over state itself, so the page's CSS can style its own drop area.
        if (typeof MutationObserver !== 'undefined') {
            new MutationObserver(() => this.toggleAttribute('dragover', this.uploader.hasAttribute('dragover')))
                .observe(this.uploader, { attributes: true, attributeFilter: ['dragover'] });
        }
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
                this.sync();
            }
        });
        preview.addEventListener('error', () => this.noFrame(this.fileInfo));
        // The first frame is on screen once either event fires, depending on the browser.
        for (const type of ['loadeddata', 'seeked']) preview.addEventListener(type, () => this.capturePoster(preview));
    }

    /** Shows the chosen file as a row when the browser gives no frame of it. */
    private noFrame(file?: VideoFieldFile) {
        clearTimeout(this.frameTimer);
        if (!file || file !== this.fileInfo || this.root.dataset.preview === 'video') return;
        this.root.dataset.preview = 'none';
        this.sync();
    }

    /** Keeps a still image of the video's first frame for the page's own elements. */
    private capturePoster(preview: HTMLVideoElement) {
        const file = this.fileInfo;
        if (!file || file.posterUrl || !preview.videoWidth || !preview.videoHeight) return;
        try {
            const scale = Math.min(1, 640 / preview.videoWidth);
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(preview.videoWidth * scale);
            canvas.height = Math.round(preview.videoHeight * scale);
            const context = canvas.getContext('2d');
            if (!context) return;
            context.drawImage(preview, 0, 0, canvas.width, canvas.height);
            canvas.toBlob(blob => {
                if (!blob || this.fileInfo !== file || file.posterUrl) return;
                file.posterUrl = URL.createObjectURL(blob);
                this.fileChanged();
            }, 'image/jpeg', 0.8);
        } catch { /* The built-in frame and the page's fallback remain. */ }
    }

    private setFile(file?: VideoFieldFile) {
        if (this.fileInfo?.posterUrl?.startsWith('blob:')) URL.revokeObjectURL(this.fileInfo.posterUrl);
        if (!file && !this.fileInfo) return;
        this.fileInfo = file;
        this.fileChanged();
    }

    /** Carries the file's details to the page's own elements and listeners. */
    private fileChanged() {
        const file = this.fileInfo;
        for (const helper of this.querySelectorAll<ChunkifyVideoFieldPoster>('chunkify-video-field-poster')) helper.src = file?.posterUrl ?? '';
        for (const helper of this.querySelectorAll<FileDetailElement>('chunkify-video-field-file-name, chunkify-video-field-file-size, chunkify-video-field-duration')) helper.show(file);
        this.dispatchEvent(new CustomEvent('filechange', { detail: { file: this.file } }));
    }

    /** Loads the player once the video is ready, unless the page turned it off. */
    private showPlayer() {
        if (this.root.hasAttribute('data-editing-poster')) return;
        const embed = this.$<HTMLIFrameElement>('.embed');
        const url = this.previewing ? this.getAttribute('preview-player') ?? '' : this.embedUrl;
        if (this.player === 'off' || !url) { embed.removeAttribute('src'); return; }
        if (embed.getAttribute('src') !== url) embed.src = url;
        embed.title = this._labels.player;
    }

    private renderLabels() {
        const labels = this._labels;
        this.$('.add').textContent = labels.add;
        this.$('.hint').textContent = labels.hint;
        this.$('.retry').textContent = labels.retry;
        this.$('.remove').setAttribute('aria-label', labels.remove);
        this.$('.remove').title = labels.remove;
        this.$('.progress').setAttribute('aria-label', labels.uploading);
        this.$<HTMLIFrameElement>('.embed').title = labels.player;
    }

    /** The page's own element in a slot, or the built-in one it replaces. */
    private control(slot: 'trigger' | 'remove' | 'retry', builtIn: string): HTMLElement {
        return this.querySelector<HTMLElement>(`:scope > [slot="${slot}"]`) ?? this.$(builtIn);
    }

    private setMessage(text: string) {
        this._message = text;
        this.$('.message').textContent = text;
        for (const helper of this.querySelectorAll('chunkify-video-field-message')) helper.textContent = text;
    }

    /** Tells assistive technology about a change that sighted users see. */
    private announce(text: string) { this.$('.live').textContent = text; }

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
        const tools = this.$('.poster-tools');
        tools.hidden = disabled || !tools.childElementCount || !['processing', 'ready'].includes(this._state) || this.root.dataset.preview !== 'video';
        // A cross-origin embed cannot tell the picker which frame is visible.
        // Leave the local file seekable for as long as this upload can set a poster.
        const editing = !tools.hidden;
        if (editing !== this.root.hasAttribute('data-editing-poster')) {
            this.root.toggleAttribute('data-editing-poster', editing);
            const preview = this.$<HTMLVideoElement>('.preview');
            preview.controls = editing;
            preview.tabIndex = editing ? 0 : -1;
            if (editing) this.$('.embed').removeAttribute('src');
            else {
                preview.pause?.();
                if (this._state === 'ready' && this.isConnected && this.assetId) this.showPlayer();
            }
        }
        for (const button of this.shadowRoot!.querySelectorAll('button')) button.disabled = disabled;
        this.root.dataset.state = this._state;
        this.root.toggleAttribute('data-player-off', this.player === 'off');
        // Without a frame the file is a row, at every step but the player's.
        this.root.toggleAttribute('data-row', this.root.dataset.preview === 'none' && !(this._state === 'ready' && this.player === 'on'));
        // The page's own media element shows at every step but the player's.
        const ownMedia = (this.$<HTMLSlotElement>('.media').assignedElements?.().length ?? 0) > 0;
        this.root.toggleAttribute('data-own-media', ownMedia && !(this._state === 'ready' && this.player === 'on'));
        // A media element that carries the text or the progress itself replaces the built-in ones.
        const inMedia = (selector: string) => ownMedia && Boolean(this.querySelector(`:scope > [slot="media"] ${selector}`));
        this.root.toggleAttribute('data-media-message', inMedia('chunkify-video-field-message'));
        this.root.toggleAttribute('data-media-progress', inMedia('chunkify-video-field-progress-bar, chunkify-video-field-progress-text'));
        this.$('.status').textContent = this._state === 'review' ? this._labels.review : this._labels.processing;
        if (this._state === 'unavailable' && this._message !== this._labels.unavailable) this.setMessage(this._labels.unavailable);
        this.setAttribute('state', this._state);

        const reason = this.invalidReason();
        const anchor = this._state === 'empty' ? this.control('trigger', '.zone') : this.control('remove', '.remove');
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
        if (this._state === 'uploading') this.setMessage(reason);
        this.control('remove', '.remove').focus();
    };

    /** The field's element that has focus, if any: in its shadow tree, or one of the page's own elements inside it. */
    private focusedElement() {
        const active = document.activeElement;
        return this.shadowRoot!.activeElement ?? (active && this.contains(active) ? active : null);
    }

    /** Focus follows the user to the step's main control, rather than being lost with a hidden or removed element. */
    private keepFocus(focused: Element | null) {
        if (!(focused instanceof HTMLElement) || (focused.isConnected && focused.getClientRects().length > 0)) return;
        if (this._state === 'empty') this.control('trigger', '.zone').focus();
        else if (this._state === 'error' && this.root.hasAttribute('data-retryable')) this.control('retry', '.retry').focus();
        else this.control('remove', '.remove').focus();
    }

    private setState(state: VideoFieldState) {
        const changed = state !== this._state, previous = this._state;
        // The element that had focus may be about to disappear with the step it belongs to.
        const focused = changed ? this.focusedElement() : null;
        this._state = state;
        this.sync();
        if (!changed) return;
        const texts: Partial<Record<VideoFieldState, string>> = {
            uploading: this._labels.uploading, processing: this._labels.processing, review: this._labels.review, ready: this._labels.ready,
            error: this._message, unavailable: this._labels.unavailable, empty: previous === 'empty' ? '' : this._labels.removed,
        };
        this.announce(texts[state] ?? '');
        this.keepFocus(focused);
        this.dispatchEvent(new CustomEvent('statechange', { detail: { state } }));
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
        this.setMessage(this._labels.processing);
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
        clearTimeout(this.frameTimer);
        this.pollAttempt = 0;
        this.session = undefined;
        this.metadata = undefined;
        if (!this.initialized) return;
        this.clearPoster();
        this.setFile();
        this.resetUploader();
        const preview = this.$<HTMLVideoElement>('.preview');
        preview.removeAttribute('src');
        preview.removeAttribute('poster');
        preview.load?.();
        if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
        this.previewUrl = undefined;
        this.$<HTMLIFrameElement>('.embed').removeAttribute('src');
        delete this.root.dataset.preview;
        delete this.root.dataset.retryable;
        this.root.style.removeProperty('--_ratio');
        this.root.style.removeProperty('--_ratio-number');
        this.$('.name').textContent = this.$('.size').textContent = '';
        this.setMessage('');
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
        this.setMessage(this._labels.uploading);
        this.setProgress(0);
        const info: VideoFieldFile = { name: file.name, size: file.size, type: file.type };
        this.setFile(info);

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
            const loaded = () => {
                const known = Number.isFinite(preview.duration);
                if (known && this.fileInfo === info) { info.duration = preview.duration; this.fileChanged(); }
                done(known ? { duration: preview.duration } : undefined);
            };
            const failed = () => done();
            const timer = setTimeout(done, 3000);
            preview.addEventListener('loadedmetadata', loaded);
            preview.addEventListener('error', failed);
        });
        preview.src = `${this.previewUrl}#t=${FIRST_FRAME}`;
        // Some browsers never give a frame: Safari on iOS, or any browser for a format it cannot decode.
        // The file then shows as a compact row instead of an empty frame.
        clearTimeout(this.frameTimer);
        this.frameTimer = setTimeout(() => this.noFrame(info), 700);

        this.setState('uploading');
        this.writeValue(true);
    }

    private setProgress(percent: number) {
        const value = Math.max(0, Math.min(100, Math.round(percent)));
        this.$('.bar').style.width = `${value}%`;
        this.$('.progress').setAttribute('aria-valuenow', String(value));
        // The page's own progress element follows the same value.
        this._progress = value;
        for (const helper of this.querySelectorAll<ChunkifyVideoFieldProgressBar | ChunkifyVideoFieldProgressText>('chunkify-video-field-progress-bar, chunkify-video-field-progress-text')) helper.value = value;
    }

    private onProgress(percent: number) {
        if (this._state !== 'uploading') return;
        this.setProgress(percent);
        this.setMessage(`${this._labels.uploading} ${Math.round(percent)}%`);
        this.dispatchEvent(new CustomEvent('upload-progress', { detail: { progress: percent } }));
    }

    /** Ends frame selection. After a save the still shows the saved frame; otherwise it returns to the first frame. */
    private clearPoster(saved?: number) {
        clearTimeout(this.posterTimer);
        const tools = this.$('.poster-tools');
        if (!tools.childElementCount) return;
        const focused = this.focusedElement();
        tools.replaceChildren();
        tools.hidden = true;
        if (this.root.hasAttribute('data-editing-poster')) this.sync();
        const preview = this.$<HTMLVideoElement>('.preview');
        if (saved !== undefined) this.showFrame(saved);
        else if (preview.currentTime > FIRST_FRAME) preview.currentTime = FIRST_FRAME;
        this.keepFocus(focused);
    }

    private showFrame(time: number) {
        const preview = this.$<HTMLVideoElement>('.preview');
        if (preview.currentTime !== time) preview.currentTime = time;
    }

    // Only upload completion can authorize an edit. A restored form value
    // or an Asset ID alone must never expose an editor.
    private async mountPosterPicker(detail: UploadSuccessDetail) {
        const session = (detail.data as { poster_session?: { expires_at: string; replacement_url: string; status_url: string } } | undefined)?.poster_session;
        if (!session?.replacement_url || !session.status_url || !this.previewUrl) return;
        const expires = Date.parse(session.expires_at);
        if (!Number.isFinite(expires) || expires <= Date.now()) return;

        const file = this.fileInfo;
        const tools = this.$('.poster-tools');
        if (!customElements.get('chunkify-poster-picker')) {
            // Load editing code only for eligible uploads, from the trusted origin.
            const url = DEFAULT_ORIGIN + '/assets/js/poster-picker/index.js?v=2';
            try {
                await import(/* webpackIgnore: true */ /* @vite-ignore */ url);
            } catch {
                if (this.fileInfo === file) this.announce('Could not load poster selection.');
                return;
            }
        }
        if (!this.isConnected || this.fileInfo !== file || this.assetId !== detail.data?.asset_id || expires <= Date.now()) return;
        const picker = document.createElement('chunkify-poster-picker') as HTMLElement & { session: typeof session };
        picker.setAttribute('for', 'poster-preview');
        picker.setAttribute('exportparts', 'trigger:poster-trigger,saving:poster-saving,saved:poster-saved');
        picker.session = session;
        for (const name of ['trigger', 'saving', 'saved']) {
            if (!this.querySelector(`:scope > [slot="poster-${name}"]`)) continue;
            const slot = document.createElement('slot');
            slot.name = 'poster-' + name;
            slot.slot = name;
            picker.append(slot);
        }
        // The video stays seekable while the poster saves, so keep the frame the user chose.
        let selected: number | undefined;
        let saved: number | undefined;
        picker.addEventListener('poster-select', event => {
            const time = (event as CustomEvent).detail?.time_seconds;
            if (typeof time === 'number' && Number.isFinite(time)) selected = time;
        });
        picker.addEventListener('poster-ready', event => {
            // The field announces the save itself, whatever the picker's event options.
            event.stopPropagation();
            if (!picker.isConnected || this.assetId !== detail.data?.asset_id) return;
            const { poster_url: url, replacements_remaining: remaining } = ((event as CustomEvent).detail ?? {}) as { poster_url?: string; replacements_remaining?: number };
            const preview = this.$<HTMLVideoElement>('.preview');
            saved = selected ?? preview.currentTime;
            // While the user can save another frame, leave the video where they are looking.
            if (!remaining) {
                // Let the picker show its checkmark before switching back to the embed.
                this.showFrame(saved);
                clearTimeout(this.posterTimer);
                this.posterTimer = setTimeout(() => this.clearPoster(saved), 1000);
            }
            if (url) preview.poster = url;
            // Page listeners run from here and may reset the field or replace its video.
            if (url && this.fileInfo) this.setFile({ ...this.fileInfo, posterUrl: url });
            if (picker.isConnected) this.dispatchEvent(new CustomEvent('poster-ready', { detail: { poster_url: url } }));
        });
        tools.replaceChildren(picker);
        this.posterTimer = setTimeout(() => this.clearPoster(saved), expires - Date.now());
        this.sync();
    }

    private onSuccess(detail: UploadSuccessDetail) {
        const assetId = detail.data?.asset_id;
        if (!assetId) {
            this.onError({ error: 'The upload link did not create a video.', status: -1 });
            return;
        }
        this.assetId = assetId;
        this.writeValue(true);
        if (this.config?.review) { this.setMessage(this._labels.review); this.setState('review'); return; }
        void this.mountPosterPicker(detail);
        this.setMessage(this._labels.processing);
        this.setState('processing');
        this.schedulePoll(1000);
    }

    private onError(detail: UploadErrorDetail) {
        const retryable = this.uploader.hasAttribute('retryable');
        this.root.toggleAttribute('data-retryable', retryable);
        // A transfer that broke off shows the field's own text, which the page can translate.
        // A refusal keeps its reason.
        this.setMessage(this.session && retryable ? this._labels.uploadFailed : detail.error);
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
            this.showPlayer();
            this.setMessage('');
            this.setState('ready');
        } else if (status === 'unavailable' && this.session) {
            // The video uploaded here was rejected or failed, so the form must not submit it.
            this.assetId = '';
            this.clearPoster();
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
        // A new attempt starts without the previous session, so a refusal keeps its own reason.
        this.session = undefined;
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

/** Follows the upload progress of the field it is placed in. It has no shadow DOM, so the page's CSS styles it. */
abstract class ProgressElement extends ElementBase {
    private _value = 0;

    get value(): number { return this._value; }
    set value(value: number) {
        this._value = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
        if (this.isConnected) this.show(this._value);
    }

    connectedCallback() {
        this._value = Number(this.closest('chunkify-video-field')?.shadowRoot?.querySelector('.progress')?.getAttribute('aria-valuenow') ?? this._value);
        this.show(this._value);
    }

    protected abstract show(value: number): void;
}

/** The bar of a page's own progress element: as wide as the upload is far. */
export class ChunkifyVideoFieldProgressBar extends ProgressElement {
    protected show(value: number) {
        // A custom element is inline by default, and an inline box has no width.
        if (!this.style.display && typeof getComputedStyle === 'function' && getComputedStyle(this).display === 'inline') this.style.display = 'block';
        this.style.width = `${value}%`;
        this.setAttribute('role', 'progressbar');
        this.setAttribute('aria-valuemin', '0');
        this.setAttribute('aria-valuemax', '100');
        this.setAttribute('aria-valuenow', String(value));
    }
}

/** The percentage of a page's own progress element, such as "42%". */
export class ChunkifyVideoFieldProgressText extends ProgressElement {
    protected show(value: number) { this.textContent = `${value}%`; }
}

/** The field's current text, upload progress or an error, inside a page's own `message` slot content. */
export class ChunkifyVideoFieldMessage extends ElementBase {
    connectedCallback() {
        this.textContent = this.closest('chunkify-video-field')?.shadowRoot?.querySelector('.message')?.textContent ?? '';
    }
}

/**
 * The first frame of the video chosen in the field, as an image. It has the `available` attribute while
 * there is one. What the page puts inside it shows when there is none, which is the case in some browsers.
 */
export class ChunkifyVideoFieldPoster extends ElementBase {
    private _src = '';

    get src(): string { return this._src; }
    set src(value: string) {
        this._src = value ?? '';
        if (this.isConnected) this.show();
    }

    connectedCallback() {
        this._src = this.closest<ChunkifyVideoField>('chunkify-video-field')?.file?.posterUrl ?? this._src;
        this.show();
    }

    private show() {
        let image = this.querySelector<HTMLImageElement>(':scope > img[data-chunkify-video-field]');
        this.toggleAttribute('available', Boolean(this._src));
        // Hidden through its style, since the hidden attribute does nothing on an SVG icon.
        for (const child of this.children) if (child !== image) (child as HTMLElement | SVGElement).style.display = this._src ? 'none' : '';
        if (!this._src) { image?.remove(); return; }
        if (!image) {
            image = document.createElement('img');
            image.setAttribute('data-chunkify-video-field', '');
            image.alt = '';
            this.prepend(image);
        }
        if (image.getAttribute('src') !== this._src) image.src = this._src;
    }
}

/** One detail of the video file chosen in the field, as text inside a page's own elements. Empty when unknown. */
abstract class FileDetailElement extends ElementBase {
    connectedCallback() { this.show(this.closest<ChunkifyVideoField>('chunkify-video-field')?.file); }
    show(file?: VideoFieldFile | null) { this.textContent = file ? this.text(file) : ''; }
    protected abstract text(file: VideoFieldFile): string;
}

/** The name of the chosen file, such as "clip.mp4". */
export class ChunkifyVideoFieldFileName extends FileDetailElement {
    protected text(file: VideoFieldFile) { return file.name; }
}

/** The size of the chosen file, such as "24.5 MB". */
export class ChunkifyVideoFieldFileSize extends FileDetailElement {
    protected text(file: VideoFieldFile) { return file.size ? formatBytes(file.size) : ''; }
}

/** The length of the chosen video, such as "0:32", when the browser can read the file. */
export class ChunkifyVideoFieldDuration extends FileDetailElement {
    protected text(file: VideoFieldFile) { return file.duration === undefined ? '' : formatClock(file.duration); }
}

if (typeof window !== 'undefined') {
    for (const [name, element] of [
        ['chunkify-video-field', ChunkifyVideoField],
        ['chunkify-video-field-message', ChunkifyVideoFieldMessage],
        ['chunkify-video-field-poster', ChunkifyVideoFieldPoster],
        ['chunkify-video-field-file-name', ChunkifyVideoFieldFileName],
        ['chunkify-video-field-file-size', ChunkifyVideoFieldFileSize],
        ['chunkify-video-field-duration', ChunkifyVideoFieldDuration],
        ['chunkify-video-field-progress-bar', ChunkifyVideoFieldProgressBar],
        ['chunkify-video-field-progress-text', ChunkifyVideoFieldProgressText],
    ] as const) {
        if (!customElements.get(name)) customElements.define(name, element);
    }
}

declare global {
    interface HTMLElementTagNameMap {
        'chunkify-video-field': ChunkifyVideoField;
        'chunkify-video-field-progress-bar': ChunkifyVideoFieldProgressBar;
        'chunkify-video-field-progress-text': ChunkifyVideoFieldProgressText;
        'chunkify-video-field-message': ChunkifyVideoFieldMessage;
        'chunkify-video-field-poster': ChunkifyVideoFieldPoster;
        'chunkify-video-field-file-name': ChunkifyVideoFieldFileName;
        'chunkify-video-field-file-size': ChunkifyVideoFieldFileSize;
        'chunkify-video-field-duration': ChunkifyVideoFieldDuration;
    }
}
