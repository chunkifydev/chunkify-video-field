# Chunkify video field

`<chunkify-video-field>` is a form field for videos. It uploads the selected video to Chunkify, shows it in the embed player, and submits its Asset ID with the rest of the form. It needs an upload link from the Chunkify dashboard and no server code.

```html
<script src="https://cdn.jsdelivr.net/npm/@chunkify/video-field"></script>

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

Properties mirror the attributes (`uploadLink`, `valueFormat`, …). The field also exposes `state`, `asset` (the Asset ID whatever the value format), `embedUrl`, `removeVideo()` and `labels`, which replaces any of the field's texts:

```js
document.querySelector('chunkify-video-field').labels = {
  add: 'Ajouter une vidéo',
  hint: 'ou glissez-déposez',
};
```

## Events

| Event | Detail | When |
| --- | --- | --- |
| `change` | – | The value changed: a video finished uploading or was removed. |
| `statechange` | `{ state }` | The field moved to another state. |
| `upload-progress` | `{ progress }` | Upload progress, from 0 to 100. |
| `upload-success` | `{ assetId, file }` | The upload completed. |
| `upload-error` | `{ error, status }` | The upload failed. |
| `ready` | `{ assetId }` | The video can play in the embed player. |

## Styling

The field inherits the page's font and text color and uses the accent color saved in the Project's player appearance. Override it with CSS custom properties:

```css
chunkify-video-field {
  --chunkify-video-field-accent: #7c3aed;
  --chunkify-video-field-radius: 8px;
  --chunkify-video-field-border-color: #d4d4d8;
  --chunkify-video-field-background: #fafafa;
  --chunkify-video-field-min-height: 200px; /* empty drop zone */
  --chunkify-video-field-max-height: 480px; /* preview and player */
  --chunkify-video-field-error-color: #dc2626;
}
```

Parts are exposed for finer control: `dropzone`, `label`, `hint`, `stage`, `embed`, `remove`, `progress`, `message` and `retry`.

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

Props: `uploadLink`, `name`, `value`, `valueFormat`, `required`, `disabled`, `labels`, `onChange`, `onStateChange`, `onUploadProgress`, `onUploadError`, `onReady`, `className`, `style` and `id`. A ref gives the underlying element.

## Upload link endpoints

The field talks to these endpoints. All are public and called without credentials.

| Request | Purpose |
| --- | --- |
| `GET {upload-link}/config` | The link's public settings: `accept`, `max_file_size_bytes`, `max_duration_seconds`, `review`, `turnstile_site_key` and `appearance`. |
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
