# Chunkify video field

`<chunkify-video-field>` is the `<input type="video">` that HTML never had: a video upload field for HTML and React forms. It uploads the selected video to Chunkify, shows it in the embed player, and submits its Asset ID with the rest of the form. It needs an upload link from the Chunkify dashboard and no server code.

```html
<script src="https://cdn.jsdelivr.net/npm/@chunkify/video-field@0.2.0"></script>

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
| `processing` | First frame with a spinner, or a video preview for [poster selection](#poster-selection) | Asset ID | allowed |
| `review` | The same frame, "Awaiting review" | Asset ID | allowed |
| `ready` | Embed player, or the local preview while poster selection is available | Asset ID | allowed |
| `error` | Message, Retry when it can help, remove | empty | blocked |
| `unavailable` | A saved video that can no longer play | unchanged | allowed |

- The value is held in a real `<input type="hidden">` inside the field, so form builders and scripts that read inputs directly collect it.
- The form can be submitted as soon as the upload completes. It never waits for processing.
- Removing a video uploaded in the field also deletes it from Chunkify. A saved value is only cleared.
- When the browser cannot decode the file, the field shows the file name and size instead of a frame.

## Poster selection

By default, Chunkify chooses the image viewers see before playback. To let your users pick a frame from their own video, change the upload link settings in the Chunkify dashboard.

1. Open **Video streaming → Upload links** and select the link your form uses.
2. Click **Settings** and turn on **Allow poster selection**.
3. Click **Save changes**. This applies to new uploads through that link.

### Built-in camera button

Use the same field as before with your upload link URL. The camera appears automatically, with no extra attributes or JavaScript.

```html
<chunkify-video-field
  name="video"
  upload-link="https://chunkify.dev/upload/ulk_…"
></chunkify-video-field>
```

Once the upload finishes, your users can scrub through the preview and click the camera to save the current frame. The camera turns into a spinner, then a white checkmark, then comes back so they can change their mind. The last saved frame is the poster. Choosing a poster is optional and leaves the form value unchanged.

Your users can save a poster during processing or after the video is ready, up to ten times within an hour of the upload, on the same page. Failed attempts don't count. After that, the field goes back to its usual step. The camera is unavailable after a reload, for videos held for review, or when the browser can't play the local file.

### Custom button and feedback

Use the same upload link and replace any of the three controls with your own HTML. Each omitted slot keeps its built-in appearance.

```html
<chunkify-video-field
  name="video"
  upload-link="https://chunkify.dev/upload/ulk_…"
>
  <button type="button" slot="poster-trigger">Use this frame as the cover</button>
  <span slot="poster-saving">Saving cover…</span>
  <span slot="poster-saved">Cover saved</span>
</chunkify-video-field>
```

To style the built-in controls with CSS, use `::part(poster-trigger)`, `::part(poster-saving)` and `::part(poster-saved)`.

## Attributes

| Attribute | Description |
| --- | --- |
| `upload-link` | The upload link URL from the Chunkify dashboard. |
| `name` | The name the value is submitted under. |
| `value` | An existing Asset ID or embed URL, for edit forms. |
| `value-format` | `id` (default) submits the Asset ID. `embed-url` submits the full embed URL. |
| `required` | Blocks submission until a video is uploaded. |
| `disabled` | Disables the field and leaves it out of the submission. |
| `player="off"` | Keeps the video's first frame once it is ready, instead of loading the player. See [Without the player](#without-the-player). |
| `label-*` | Replaces one of the field's texts, such as `label-add` or `label-hint`. See [Texts](#texts). |
| `preview` | Shows a step without uploading, while you style it: `uploading`, `processing`, `ready`, `error`, … |

Properties mirror the attributes (`uploadLink`, `valueFormat`, …). The field also exposes `state`, `asset` (the Asset ID whatever the value format), `embedUrl`, `file` (the chosen file's name, size, type, duration and poster) and `removeVideo()`.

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
| `filechange` | `{ file }` | The chosen file's details changed: a file was chosen, its poster is ready, or it was removed. |
| `poster-ready` | `{ poster_url }` | Chunkify saved the selected frame. The URL is included when available. |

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
| `media` | The frame that shows the video while it uploads and is processed. | Build your own card with the elements below. The player takes its place once the video is ready, unless `player="off"`. |
| `progress` | The progress bar and its text. | Use the two progress elements below inside it. |
| `message` | The text under the preview: upload progress and errors. | Put `<chunkify-video-field-message>` inside it for the text. |
| `remove` | The button that removes the video. | Clicking it removes the video. Placed at the top right of the preview unless your CSS moves it. |
| `retry` | The button shown when an upload can be retried. | Clicking it retries the upload. |
| `processing` | The spinner and text over the preview while the video is processed. | |
| `poster-trigger` | The camera button. | Saves the current frame. See [Poster selection](#poster-selection). |
| `poster-saving` | The spinner while the poster is being saved. | |
| `poster-saved` | The checkmark after the poster is saved. | Shown for one second. |

Use native elements such as `<button>`, so they keep their keyboard and accessibility support.

Seven elements carry the field's live values into your own markup. They have no styles of their own:

- `<chunkify-video-field-progress-bar>` is as wide as the upload is far, and announces itself as a progress bar.
- `<chunkify-video-field-progress-text>` contains the percentage, such as `42%`.
- `<chunkify-video-field-message>` contains the field's current text: the upload's progress, `Processing…`, or an error.
- `<chunkify-video-field-poster>` contains an image of the video's first frame. It has the `available` attribute while there is one. What you put inside it shows when there is none.
- `<chunkify-video-field-file-name>` contains the name of the chosen file.
- `<chunkify-video-field-file-size>` contains its size, such as `24.5 MB`.
- `<chunkify-video-field-duration>` contains the video's length, such as `0:32`. It is empty when the browser cannot read the file.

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

The player shown once the video is ready uses the Project's Player settings. To see a step while you style it, set the `preview` attribute: `preview="uploading"`, or `processing`, `error`, `ready`. A previewed step uses a sample file name and a placeholder image. Design tools can set `preview-poster` to an image URL, and `preview-player` to the page shown in place of the player.

In React, pass your elements as children of `<ChunkifyVideoField>`, each with its `slot`, and import `ChunkifyVideoFieldProgressBar`, `ChunkifyVideoFieldProgressText`, `ChunkifyVideoFieldMessage`, `ChunkifyVideoFieldPoster`, `ChunkifyVideoFieldFileName`, `ChunkifyVideoFieldFileSize` and `ChunkifyVideoFieldDuration` from `@chunkify/video-field/react`.

### Without the player

Set `player="off"` when a still image is enough, or when your page cannot load an iframe. The field uploads and submits the video as usual, and keeps showing its first frame once the video is ready.

To draw that frame yourself, put your own element in the `media` slot. It replaces the built-in frame at every step, so style each step with the field's `state` attribute. When it contains the message or a progress element, the built-in one under it is hidden:

```html
<chunkify-video-field name="video" upload-link="https://chunkify.dev/upload/ulk_..." player="off">
  <div slot="media" class="flex items-center gap-4 rounded-xl border border-zinc-200 p-3">
    <chunkify-video-field-poster class="grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-zinc-100 text-xs text-zinc-500 [&_img]:size-full [&_img]:object-cover">
      <span>Video</span>
    </chunkify-video-field-poster>
    <div class="min-w-0">
      <chunkify-video-field-file-name class="block truncate text-sm font-medium"></chunkify-video-field-file-name>
      <chunkify-video-field-message class="text-sm text-zinc-500 [[state=error]_&]:text-red-600"></chunkify-video-field-message>
      <span class="hidden text-sm text-green-700 [[state=ready]_&]:inline">Ready to send</span>
    </div>
  </div>
  <button slot="remove" type="button" class="right-3 top-1/2 -translate-y-1/2 text-sm underline">Remove</button>
</chunkify-video-field>
```

The poster and the file's duration come from your user's browser. Safari on iPhone and iPad gives neither, and no browser reads every format, so put a fallback inside the poster element, such as an icon. The built-in frame does the same by itself: without a first frame it shows the file as a row, with its name and size. A saved `value` has no file, so its poster and file name are empty. On a page that edits an earlier submission, show the saved video with an [embed](https://chunkify.dev/docs/integration/embed) and leave the field empty: a new upload gives your form the Asset ID that replaces the old one.

From JavaScript, `field.file` returns the same details: `{ name, size, type, duration, posterUrl }`, or `null`. Listen to `filechange` to follow them. In React, use the `player` and `onFileChange` props.

### Accessibility

The field is one tab stop per step and moves focus with your user: to the remove button when the drop area gives way to the preview, and back to the drop area when the video is removed. Each step is announced to screen readers, and the built-in progress bar reports its value. If you replace elements, use native ones such as `<button>` so they stay reachable from the keyboard.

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

Props: `uploadLink`, `name`, `value`, `valueFormat`, `required`, `disabled`, `labels`, `onChange`, `onStateChange`, `onUploadProgress`, `onUploadError`, `onFileChange`, `onPosterReady`, `className`, `style`, `id` and `children`. A ref gives the underlying element.

## Upload link endpoints

The field talks to these endpoints. All are public and called without credentials.

| Request | Purpose |
| --- | --- |
| `GET {upload-link}/config` | The link's public settings: `accept`, `max_file_size_bytes`, `max_duration_seconds`, `review` and `turnstile_site_key`. |
| `POST {upload-link}/sessions` | Creates an Upload session from `filename`, `content_type`, `file_size_bytes` and, when the link uses Turnstile, `turnstile_token`. Returns the session `@chunkify/uploader` consumes. |
| `POST {completion_url}` | Completes the upload and returns the `asset_id` and an optional `poster_session`. Sent by `@chunkify/uploader`. |
| `DELETE {completion_url}` | Deletes the upload and the Asset it created, when the video is removed. |
| `GET {origin}/embed/{asset_id}/status` | Returns `processing`, `playable` or `unavailable`. The field polls it to swap in the player. |

The transfer itself (single PUT or multipart, retries and completion) is done by [`@chunkify/uploader`](https://github.com/chunkifydev/chunkify-uploader), which the field bundles.

When an upload includes a poster session, the field loads the picker from `https://chunkify.dev`. The picker uses the session's signed URLs to save the frame and check its status automatically.

## Development

```bash
npm install
npm test
npm run example
```

`npm run example` serves `examples/index.html` with a stand-in for the upload link, storage and embed endpoints, so every state can be tried without a Chunkify account.
