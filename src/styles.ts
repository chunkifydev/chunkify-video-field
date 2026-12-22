export const styles = `
:host {
    display: block;
    font: inherit;
    color: inherit;
    --_accent: var(--chunkify-video-field-accent, currentColor);
    --_radius: var(--chunkify-video-field-radius, 12px);
    --_border: var(--chunkify-video-field-border-color, color-mix(in srgb, currentColor 25%, transparent));
    --_muted: color-mix(in srgb, currentColor 65%, transparent);
}
:host([hidden]) { display: none; }
chunkify-uploader { display: block; }
.root { display: flex; flex-direction: column; gap: 8px; }
button { font: inherit; color: inherit; cursor: pointer; }
button:disabled { cursor: not-allowed; opacity: .6; }
button:focus-visible { outline: 2px solid var(--_accent); outline-offset: 2px; }

.zone {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
    width: 100%; min-height: var(--chunkify-video-field-min-height, 160px); padding: 24px 16px; box-sizing: border-box;
    border: 1.5px dashed var(--_border); border-radius: var(--_radius);
    background: var(--chunkify-video-field-background, transparent);
    transition: border-color .15s, background-color .15s;
}
.zone:hover:not(:disabled), chunkify-uploader[dragover] .zone {
    border-color: var(--_accent);
    background: color-mix(in srgb, var(--_accent) 8%, transparent);
}
.zone svg { width: 28px; height: 28px; color: var(--_accent); }
/* The page's own elements keep their natural size and place; page CSS overrides these. */
::slotted([slot="trigger"]), ::slotted([slot="retry"]) { align-self: flex-start; }
::slotted([slot="remove"]) { position: absolute; top: 8px; right: 8px; }
::slotted([slot="media"]) { display: block; }
.add { font-weight: 600; }
.hint { font-size: .875em; color: var(--_muted); }

.frame {
    position: relative;
    /* Portrait videos narrow the frame rather than letterboxing it. */
    width: min(100%, calc(var(--chunkify-video-field-max-height, 480px) * var(--_ratio-number, 1.7778)));
}
/* The page's own media element takes the width its page gives it. */
.root[data-own-media] .frame { width: 100%; }
.stage {
    position: relative; overflow: hidden;
    aspect-ratio: var(--_ratio, 16 / 9);
    border-radius: var(--_radius); background: #000; color: #fff;
}
.preview, .embed, .tile, .overlay { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
.preview { object-fit: contain; }
.tile {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
    padding: 16px; box-sizing: border-box; text-align: center; background: #18181b;
}
.tile svg { width: 32px; height: 32px; opacity: .7; }
/* The file's icon and name give way to the processing overlay rather than showing through it. */
.root:is([data-state="processing"], [data-state="review"]):not([data-row]) .tile > * { visibility: hidden; }
.details { display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 0; max-width: 100%; }
.tile .name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* The browser gave no frame of the file: a compact row with its name and size stands in for the frame. */
.root[data-row] .frame { width: 100%; }
.root[data-row] .stage {
    aspect-ratio: auto; color: inherit; border: 1px solid var(--_border);
    background: var(--chunkify-video-field-background, transparent);
}
.root[data-row] .tile {
    position: static; flex-direction: row; justify-content: flex-start; gap: 12px;
    height: auto; padding: 12px 48px 12px 14px; background: transparent; text-align: left;
}
.root[data-row] .tile svg { width: 24px; height: 24px; flex: none; color: var(--_accent); }
.root[data-row] .details { align-items: flex-start; gap: 0; }
.root[data-row] .tile .size { color: var(--_muted); opacity: 1; }
.root[data-row] .remove { top: 50%; transform: translateY(-50%); }
.tile .size { font-size: .875em; opacity: .7; }
.overlay {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
    background: rgb(0 0 0 / .55); font-weight: 500;
}
.spinner {
    width: 28px; height: 28px; border-radius: 50%;
    border: 3px solid rgb(255 255 255 / .3); border-top-color: #fff;
    animation: spin .8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2.4s; } }
.remove {
    position: absolute; top: 8px; right: 8px; width: 32px; height: 32px; padding: 0;
    display: flex; align-items: center; justify-content: center;
    border: 0; border-radius: 50%; background: rgb(0 0 0 / .7); color: #fff;
}
.remove:hover:not(:disabled) { background: rgb(0 0 0 / .9); }
.remove:focus-visible { outline-color: #fff; }
.remove svg { width: 16px; height: 16px; }
/* Over the page's own media element or the file's row, the button is a small, quiet mark in the page's text color. */
.root:is([data-own-media], [data-row]) .remove { width: 24px; height: 24px; background: transparent; color: var(--_muted); }
.root:is([data-own-media], [data-row]) .remove:hover:not(:disabled) { background: color-mix(in srgb, currentColor 12%, transparent); color: inherit; }
.root:is([data-own-media], [data-row]) .remove:focus-visible { outline-color: var(--_accent); }
.root:is([data-own-media], [data-row]) .remove svg { width: 12px; height: 12px; }
/* A finger needs a larger target than a mouse pointer. */
@media (pointer: coarse) {
    .remove, .root:is([data-own-media], [data-row]) .remove { width: 44px; height: 44px; }
    .remove svg { width: 20px; height: 20px; }
    .root:is([data-own-media], [data-row]) .remove svg { width: 16px; height: 16px; }
    .retry { min-height: 44px; }
}

.progress { height: 4px; border-radius: 2px; overflow: hidden; background: color-mix(in srgb, currentColor 15%, transparent); }
.bar { width: 0; height: 100%; background: var(--_accent); transition: width .2s; }
.message { font-size: .875em; color: var(--_muted); }
.root[data-state="error"] .message, .root[data-state="unavailable"] .message {
    color: var(--chunkify-video-field-error-color, #dc2626);
}
.poster-tools > chunkify-poster-picker { top:8px; right:46px; z-index:2; max-width:calc(100% - 54px); }
@media (pointer:coarse) {
    .poster-tools > chunkify-poster-picker { right:58px; max-width:calc(100% - 66px); }
}
.root[data-editing-poster] :is(.tile,.embed,.media) { display:none !important; }
.root[data-editing-poster] .stage, .root[data-editing-poster] .stage .preview { display:block !important; }
.root[data-editing-poster] .overlay {
    inset:8px auto auto 8px; width:auto; height:auto; max-width:calc(100% - 120px); box-sizing:border-box;
    flex-direction:row; gap:6px; padding:6px 8px; border-radius:10px; font-size:12px; pointer-events:none;
}
.root[data-editing-poster] .spinner { width:12px; height:12px; border-width:2px; }
.actions { display: flex; gap: 8px; }
.live { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.actions button {
    padding: 6px 12px; border: 1px solid var(--_border); border-radius: calc(var(--_radius) / 2); background: transparent;
}

/* One section per state. */
.root[data-state="empty"] :is(.frame, .progress, .message, .message-slot, .actions),
.root[data-own-media] .stage,
.root:not([data-own-media]) .media,
.root[data-own-media][data-media-message] :is(.message, .message-slot),
.root[data-own-media][data-media-progress] :is(.progress, .progress-slot),
.root:not([data-state="empty"]) :is(.zone, .trigger),
.root[data-own-trigger] .zone,
.root:not([data-state="uploading"]) :is(.progress, .progress-slot),
.root[data-own-progress][data-state="uploading"] :is(.message, .message-slot),
.root:not([data-state="error"]) .actions,
.root:is([data-state="processing"], [data-state="review"]):not([data-row]) :is(.message, .message-slot),
.root[data-state="ready"] :is(.message, .message-slot),
.root[data-row] .overlay,
.root[data-state="ready"]:not([data-player-off]) :is(.preview, .tile),
.root[data-state="ready"] .overlay,
.root:not([data-state="ready"]) .embed,
.root[data-player-off] .embed,
.root:not(:is([data-state="processing"], [data-state="review"])) .overlay,
.root[data-state="review"] .spinner,
.root[data-preview="video"] .tile,
.root:not([data-preview="video"]) .preview,
.root:not([data-retryable]) .actions { display: none; }
`;

export const icons = {
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};
