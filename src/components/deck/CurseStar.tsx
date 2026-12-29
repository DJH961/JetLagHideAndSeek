/** The purple star of a curse, with its ribbons, drawn anew for each frame. */
import { type CSSProperties, useEffect, useRef } from "react";

export const isCalm = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const part = (value: number) => Math.min(1, Math.max(0, value));
const easeOut = (value: number) => 1 - (1 - part(value)) ** 3;

const POINTS = 180;

/** After `t` seconds; it shrinks away from `off` seconds on. */
const starPath = (t: number, off: number) => {
    const left = 1 - part((t - off - 0.2) / 0.35);
    const long = easeOut(t / 0.35) * left;
    // First thin spikes, then arms
    const fat = easeOut((t - 0.1) / 0.45) * left;
    const inner = 12 * long + 225 * fat;
    const outer = 760 * long;
    let path = "";
    for (let i = 0; i < POINTS; i++) {
        const a = (i / POINTS) * 2 * Math.PI;
        const arm = Math.abs(Math.cos(2.5 * a)) ** (7 - 4.6 * fat);
        const wobble =
            fat * (9 * Math.sin(11 * a + 3 * t) + 6 * Math.sin(18 * a - 2 * t));
        const r = inner + (outer - inner) * arm + wobble;
        const turn = a + 0.26 * t - Math.PI / 2;
        path += `${i ? "L" : "M"}${(r * Math.cos(turn)).toFixed(1)} ${(r * Math.sin(turn)).toFixed(1)}`;
    }
    return `${path}Z`;
};

/** Three waves side by side, coming out from behind the card. */
const ribbonPath = (t: number, off: number) => {
    const length =
        270 * easeOut((t - 0.65) / 0.9) * (1 - part((t - off) / 0.25));
    if (length < 5) return "";
    let path = "";
    for (const row of [-1, 0, 1]) {
        for (let x = 60; x <= 60 + length; x += 12) {
            const y = row * 52 + 11 * Math.sin(x / 26 - 5 * t + row * 0.4);
            path += `${x === 60 ? "M" : "L"}${x} ${y.toFixed(1)}`;
        }
    }
    return path;
};

const RIBBONS = [35, 125, 215, 305];

export const CurseStar = ({ off = Infinity }: { off?: number }) => {
    const star = useRef<SVGPathElement>(null);
    const ribbons = useRef<SVGGElement>(null);
    useEffect(() => {
        const draw = (t: number) => {
            star.current?.setAttribute("d", starPath(t, off));
            const group = ribbons.current;
            if (!group) return;
            // They grow with the card which they come out from
            const size = 0.35 + 0.65 * easeOut((t - 0.65) / 0.9);
            group.setAttribute(
                "transform",
                `rotate(${t * 15}) scale(${size.toFixed(3)})`,
            );
            const path = ribbonPath(t, off);
            for (const el of group.querySelectorAll("path")) {
                el.setAttribute("d", path);
            }
        };
        if (isCalm()) {
            draw(Math.min(3, off));
            return;
        }
        // From the first frame, as the animations of the card do
        let start: number | undefined;
        let frame = requestAnimationFrame(function next(now) {
            start ??= now;
            draw((now - start) / 1000);
            frame = requestAnimationFrame(next);
        });
        return () => cancelAnimationFrame(frame);
    }, []);
    return (
        <svg
            aria-hidden
            className="jl-star"
            viewBox="-500 -500 1000 1000"
            preserveAspectRatio="xMidYMid slice"
        >
            <path
                ref={star}
                fill="#4c2c63"
                stroke="#81afc0"
                strokeWidth={28}
                strokeLinejoin="round"
            />
            <g ref={ribbons} fill="none" strokeWidth={30}>
                {RIBBONS.map((angle) => (
                    <g key={angle} transform={`rotate(${angle})`}>
                        <path stroke="#6b3d92" transform="translate(-7 -11)" />
                        <path stroke="#212f3d" />
                    </g>
                ))}
            </g>
        </svg>
    );
};

/** An outline as if torn by hand, in percent of the box. */
const torn = (seed: number, depth: number) => {
    let last = seed;
    const next = () => {
        last = (last * 16807) % 2147483647;
        return (last / 2147483647) * depth;
    };
    const steps = Array.from({ length: 24 }, (_, i) => 1.5 + (i / 23) * 97);
    const at = (x: number, y: number) => `${x.toFixed(2)}% ${y.toFixed(2)}%`;
    return `polygon(${[
        ...steps.map((s) => at(s, next())),
        ...steps.map((s) => at(100 - next(), s)),
        ...steps.map((s) => at(100 - s, 100 - next())),
        ...steps.map((s) => at(next(), 100 - s)),
    ].join()})`;
};

/** Two outlines, between which the paper flickers. */
export const tornEdges = {
    "--torn-1": torn(7, 1.3),
    "--torn-2": torn(91, 1.3),
} as CSSProperties;
export const tornLabel = { "--torn-2": torn(23, 7) } as CSSProperties;
