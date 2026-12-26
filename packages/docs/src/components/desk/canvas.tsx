import React from 'react';
import { useColorMode } from '@docusaurus/theme-common';

export type Draw = (
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    color: (name: string) => string
) => void;

/** Redraws after every render, and when the panel changes size. */
export function Canvas(props: { draw: Draw }) {
    const ref = React.useRef<HTMLCanvasElement>(null);
    const [size, setSize] = React.useState({ width: 0, height: 0 });
    // The colours come from CSS, so a change of theme needs a new drawing.
    useColorMode();

    React.useEffect(() => {
        const parent = ref.current.parentElement;
        const observer = new ResizeObserver(() =>
            setSize({ width: parent.clientWidth, height: parent.clientHeight })
        );
        observer.observe(parent);
        return () => observer.disconnect();
    }, []);

    React.useEffect(() => {
        const canvas = ref.current;
        const { width, height } = size;
        if (!width || !height) {
            return;
        }
        const ratio = window.devicePixelRatio || 1;
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        const context = canvas.getContext('2d');
        const style = getComputedStyle(canvas);
        context.scale(ratio, ratio);
        context.font = `11px ${style.fontFamily}`;
        context.textBaseline = 'middle';
        props.draw(context, width, height, (name) =>
            style.getPropertyValue(`--desk-${name}`).trim()
        );
    });

    return <canvas ref={ref} aria-hidden="true" />;
}

export function line(
    context: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number
) {
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
}

/** The nearest round number at or above a raw axis step. */
export function roundStep(raw: number): number {
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10]
        .map((multiple) => multiple * magnitude)
        .find((step) => step >= raw);
}
