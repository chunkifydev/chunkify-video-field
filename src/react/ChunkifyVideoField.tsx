import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { ChunkifyVideoField as VideoFieldElement, VideoFieldLabels, VideoFieldState, VideoFieldValueFormat } from '../chunkify-video-field';

export interface ChunkifyVideoFieldProps {
    /** The upload link URL created in the Chunkify dashboard. */
    uploadLink: string;
    /** The name the value is submitted under. */
    name?: string;
    /** An existing Asset ID or embed URL, for edit forms. */
    value?: string;
    required?: boolean;
    disabled?: boolean;
    /** Submit the Asset ID (default) or the embed URL. */
    valueFormat?: VideoFieldValueFormat;
    labels?: Partial<VideoFieldLabels>;
    /** Your own elements, each with the `slot` it replaces: `trigger`, `progress`, `message`, `remove`, `retry` or `processing`. */
    children?: React.ReactNode;

    /** Called with the new value when a video is uploaded or removed. */
    onChange?: (value: string, field: VideoFieldElement) => void;
    onStateChange?: (state: VideoFieldState) => void;
    onUploadProgress?: (progress: number) => void;
    onUploadError?: (error: { error: string; status: number }) => void;

    className?: string;
    style?: CSSProperties;
    id?: string;
}

export const ChunkifyVideoField = forwardRef<VideoFieldElement, ChunkifyVideoFieldProps>((props, forwarded) => {
    const ref = useRef<VideoFieldElement>(null);
    useImperativeHandle(forwarded, () => ref.current as VideoFieldElement);

    // Handlers are read through a ref so changing them never re-subscribes.
    const handlers = useRef(props);
    handlers.current = props;

    useEffect(() => {
        const field = ref.current;
        if (!field) return;
        const listeners: [string, (event: Event) => void][] = [
            ['change', () => handlers.current.onChange?.(field.value, field)],
            ['statechange', event => handlers.current.onStateChange?.((event as CustomEvent).detail.state)],
            ['upload-progress', event => handlers.current.onUploadProgress?.((event as CustomEvent).detail.progress)],
            ['upload-error', event => handlers.current.onUploadError?.((event as CustomEvent).detail)],
        ];
        for (const [type, listener] of listeners) field.addEventListener(type, listener);
        return () => { for (const [type, listener] of listeners) field.removeEventListener(type, listener); };
    }, []);

    // Set as properties: React 18 would otherwise write required="false" as a present attribute.
    useEffect(() => {
        if (!ref.current) return;
        ref.current.required = Boolean(props.required);
        ref.current.disabled = Boolean(props.disabled);
    }, [props.required, props.disabled]);

    useEffect(() => {
        if (ref.current && props.labels) ref.current.labels = props.labels;
    }, [props.labels]);

    useEffect(() => {
        // Only an outside change replaces the video; echoing the field's own value back is a no-op.
        if (ref.current && props.value !== undefined && props.value !== ref.current.value) ref.current.value = props.value;
    }, [props.value]);

    return React.createElement('chunkify-video-field', {
        ref,
        id: props.id,
        class: props.className,
        style: props.style,
        name: props.name,
        'upload-link': props.uploadLink,
        'value-format': props.valueFormat,
        suppressHydrationWarning: true,
    },
        // Rendered by React so the field adopts it rather than adding a node React does not know about.
        React.createElement('input', { type: 'hidden', 'data-chunkify-video-field': '', suppressHydrationWarning: true }),
        props.children);
});
ChunkifyVideoField.displayName = 'ChunkifyVideoField';

export interface ChunkifyVideoFieldHelperProps {
    className?: string;
    style?: React.CSSProperties;
}

const helper = (tag: string) => function Helper(props: ChunkifyVideoFieldHelperProps) {
    return React.createElement(tag, { class: props.className, style: props.style, suppressHydrationWarning: true });
};

/** The bar of your own `slot="progress"` element: as wide as the upload is far. */
export const ChunkifyVideoFieldProgressBar = helper('chunkify-video-field-progress-bar');
/** The percentage of your own `slot="progress"` element, such as "42%". */
export const ChunkifyVideoFieldProgressText = helper('chunkify-video-field-progress-text');
/** The field's current text, upload progress or an error, for your own `slot="message"` element. */
export const ChunkifyVideoFieldMessage = helper('chunkify-video-field-message');
