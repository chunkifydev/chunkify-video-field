# Chunkify video field

`<chunkify-video-field>` is a form field for videos. It uploads the selected video to Chunkify, shows it in the embed player, and submits its Asset ID with the rest of the form. It needs an upload link from the Chunkify dashboard and no server code.

```html
<script src="https://cdn.jsdelivr.net/npm/@chunkify/video-field@0.1.0"></script>

<form action="/posts" method="post">
  <input name="title">
  <chunkify-video-field
    name="video"
    upload-link="https://chunkify.dev/upload/ulk_…"
    required
  ></chunkify-video-field>
  <button>Publish</button>
</form>
```

The form receives `video=ast_…`. Show the video anywhere with:

```html
<iframe src="https://chunkify.dev/embed/ast_…" allowfullscreen></iframe>
```

## How it behaves

| State | The field shows | Submitted value | Form submission |
| --- | --- | --- | --- |
| `empty` | Add video button and drop zone | empty | blocked when `required` |
| `uploading` | First frame of the local file, progress bar, remove | empty | blocked |
| `processing` | The same frame with a spinner | Asset ID | allowed |
| `review` | The same frame, "Awaiting review" | Asset ID | allowed |
| `ready` | Embed player | Asset ID | allowed |
| `error` | Message, Retry when it can help, remove | empty | blocked |
| `unavailable` | A saved video that can no longer play | unchanged | allowed |

- The value is held in a real `<input type="hidden">` inside the field, so form builders and scripts that read inputs directly collect it.
- The form can be submitted as soon as the upload completes. It never waits for processing.
- Removing a video uploaded in the field also deletes it from Chunkify. A saved value is only cleared.
- When the browser cannot decode the file, the field shows the file name and size instead of a frame.

## Attributes

| Attribute | Description |
| --- | --- |
| `upload-link` | The upload link URL from the Chunkify dashboard. |
| `name` | The name the value is submitted under. |
| `value` | An existing Asset ID or embed URL, for edit forms. |
| `value-format` | `id` (default) submits the Asset ID. `embed-url` submits the full embed URL. |
| `required` | Blocks submission until a video is uploaded. |
| `disabled` | Disables the field and leaves it out of the submission. |
| `label-*` | Replaces one of the field's texts, such as `label-add` or `label-hint`. See [Texts](#texts). |
| `preview` | Shows a step without uploading, while you style it: `uploading`, `processing`, `ready`, `error`, … |

Properties mirror the attributes (`uploadLink`, `valueFormat`, …). The field also exposes `state`, `asset` (the Asset ID whatever the value format), `embedUrl` and `removeVideo()`.

### Texts

Every text the field shows can be replaced, for translation or wording. Use the attribute named after the text:

```html
<chunkify-video-field
  name="video"
  upload-link="https://chunkify.dev/upload/ulk_…"
  label-add="Upload your clip"
  label-hint="or drop it here"
  label-value-missing="Please add a clip."
></chunkify-video-field>
```

| Attribute | Default |
| --- | --- |
| `label-add`, `label-hint` | Add video · or drag and drop |
| `label-uploading`, `label-processing`, `label-review` | Uploading… · Processing… · Awaiting review |
| `label-remove`, `label-retry` | Remove video · Retry |
| `label-ready`, `label-removed`, `label-player` | Announced to screen readers: Video ready. · Video removed. · Video player |
| `label-value-missing`, `label-upload-pending`, `label-upload-failed` | Validation messages. |
| `label-invalid-type`, `label-too-large`, `label-too-long` | Refused files. `{limit}` is replaced by the link's limit. |
| `label-unavailable`, `label-processing-failed`, `label-not-configured` | Errors. |

The `labels` property sets several at once from JavaScript and wins over the attributes: `field.labels = { add: 'Upload your clip' }`.

## Events

| Event | Detail | When |
| --- | --- | --- |
| `change` | – | The value changed: a video finished uploading or was removed. |
| `statechange` | `{ state }` | The field moved to another state, such as `ready` when the video can play. |
| `upload-progress` | `{ progress }` | Upload progress, from 0 to 100. |
| `upload-error` | `{ error, status }` | The upload failed. |

Events are how your code reacts to the field: listen with `addEventListener`, or with the `on…` props in React.

```js
const field = document.querySelector('chunkify-video-field');
field.addEventListener('change', () => console.log('value', field.value));
field.addEventListener('upload-error', event => console.warn(event.detail.error));
```

## Customizing

There are two ways to change how the field looks. They combine freely.

### 1. Variables

The field inherits the page's font and text color, which is also its accent color. CSS custom properties adjust the built-in elements:

```css
chunkify-video-field {
  --chunkify-video-field-accent: #18181b;
  --chunkify-video-field-radius: 8px;
  --chunkify-video-field-border-color: #d4d4d8;
  --chunkify-video-field-background: #fafafa;
  --chunkify-video-field-min-height: 200px; /* empty drop area */
  --chunkify-video-field-max-height: 480px; /* preview and player */
  --chunkify-video-field-error-color: #dc2626;
}
```

The field reflects what it is doing in two attributes your selectors can use: `state` (`empty`, `uploading`, `processing`, `review`, `ready`, `error`, `unavailable`) and `dragover`, present while a file is dragged over the empty field.

### 2. Your own elements

Put your own element inside the field, with the `slot` it replaces. Yours is part of your page, so your CSS or utility classes style it directly.

Your element in the `trigger`, `remove` or `retry` slot does what that slot is for when clicked. A file dropped anywhere on the empty field is accepted, whatever replaces the drop area.

```html
<chunkify-video-field name="video" upload-link="https://chunkify.dev/upload/ulk_...">
  <button slot="trigger" type="button" class="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800">
    Add a video
  </button>
</chunkify-video-field>
```

The slots:

| Slot | Replaces | Notes |
| --- | --- | --- |
| `trigger` | The drop area. | Clicking it opens the file picker. A link or control inside it keeps its own behavior. |
| `progress` | The progress bar and its text. | Use the two progress elements below inside it. |
| `message` | The text under the preview: upload progress and errors. | Put `<chunkify-video-field-message>` inside it for the text. |
| `remove` | The button that removes the video. | Clicking it removes the video. Placed at the top right of the preview unless your CSS moves it. |
| `retry` | The button shown when an upload can be retried. | Clicking it retries the upload. |
| `processing` | The spinner and text over the preview while the video is processed. | |

Use native elements such as `<button>`, so they keep their keyboard and accessibility support.

Three elements carry the field's live values into your own markup. They have no styles of their own:

- `<chunkify-video-field-progress-bar>` is as wide as the upload is far, and announces itself as a progress bar.
- `<chunkify-video-field-progress-text>` contains the percentage, such as `42%`.
- `<chunkify-video-field-message>` contains the field's current text, such as an error.

```html
<chunkify-video-field name="video" upload-link="https://chunkify.dev/upload/ulk_...">
  <button slot="trigger" type="button" class="w-full rounded-xl border-2 border-dashed border-zinc-300 px-6 py-10 text-sm font-medium [[dragover]_&]:border-black">
    Drop a video here, or click to choose
  </button>

  <div slot="progress" class="flex items-center gap-3">
    <div class="h-2 flex-1 overflow-hidden rounded-full bg-zinc-200">
      <chunkify-video-field-progress-bar class="h-full rounded-full bg-black transition-all"></chunkify-video-field-progress-bar>
    </div>
    <chunkify-video-field-progress-text class="text-sm tabular-nums"></chunkify-video-field-progress-text>
  </div>

  <button slot="remove" type="button" class="rounded-full bg-white/90 px-3 py-1 text-xs">Remove</button>
  <span slot="processing" class="text-sm">Preparing your video…</span>
</chunkify-video-field>
```

The player shown once the video is ready uses the Project's Player settings. To see a step while you style it, set the `preview` attribute: `preview="uploading"`, or `processing`, `error`, `ready`.

In React, pass your elements as children of `<ChunkifyVideoField>`, each with its `slot`, and import `ChunkifyVideoFieldProgressBar`, `ChunkifyVideoFieldProgressText` and `ChunkifyVideoFieldMessage` from `@chunkify/video-field/react`.

### Accessibility

The field is one tab stop per step and moves focus with the visitor: to the remove button when the drop area gives way to the preview, and back to the drop area when the video is removed. Each step is announced to screen readers, and the built-in progress bar reports its value. If you replace elements, use native ones such as `<button>` so they stay reachable from the keyboard.

## React

```tsx
import { ChunkifyVideoField } from '@chunkify/video-field/react';

<ChunkifyVideoField
  name="video"
  uploadLink="https://chunkify.dev/upload/ulk_…"
  required
  onChange={assetId => setVideo(assetId)}
/>
```

Props: `uploadLink`, `name`, `value`, `valueFormat`, `required`, `disabled`, `labels`, `onChange`, `onStateChange`, `onUploadProgress`, `onUploadError`, `className`, `style`, `id` and `children`. A ref gives the underlying element.

## Upload link endpoints

The field talks to these endpoints. All are public and called without credentials.

| Request | Purpose |
| --- | --- |
| `GET {upload-link}/config` | The link's public settings: `accept`, `max_file_size_bytes`, `max_duration_seconds`, `review` and `turnstile_site_key`. |
| `POST {upload-link}/sessions` | Creates an Upload session from `filename`, `content_type`, `file_size_bytes` and, when the link uses Turnstile, `turnstile_token`. Returns the session `@chunkify/uploader` consumes. |
| `POST {completion_url}` | Completes the upload and returns the `asset_id`. Sent by `@chunkify/uploader`. |
| `DELETE {completion_url}` | Deletes the upload and the Asset it created, when the video is removed. |
| `GET {origin}/embed/{asset_id}/status` | Returns `processing`, `playable` or `unavailable`. The field polls it to swap in the player. |

The transfer itself (single PUT or multipart, retries and completion) is done by [`@chunkify/uploader`](https://github.com/chunkifydev/chunkify-uploader), which the field bundles.

## Development

```bash
npm install
npm test
npm run example
```

`npm run example` serves `examples/index.html` with a stand-in for the upload link, storage and embed endpoints, so every state can be tried without a Chunkify account.
