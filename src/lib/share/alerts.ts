/** The sounds and vibrations of the app; what they look like is the toasts'. */
import { persistentAtom } from "@nanostores/persistent";

import { type NoticeKind, VIBRATIONS } from "./notify";

const stored = <T>(key: string, value: T) =>
    persistentAtom<T>(key, value, {
        encode: JSON.stringify,
        decode: JSON.parse,
    });

export const alertSound = stored("alertSound", true);
export const alertVibrate = stored("alertVibrate", true);
/** What has rung already, so that no event does twice. */
const rung = stored<string[]>("noticesRung", []);

/** Notes as [Hz, start, length] in seconds; `info` is only felt. */
export const SOUNDS: Record<NoticeKind, [number, number, number][]> = {
    question: [
        [784, 0, 0.5],
        [1047, 0.13, 0.5],
        [1319, 0.26, 0.9],
    ],
    answer: [
        [1047, 0, 0.4],
        [1568, 0.16, 1.1],
    ],
    curse: [
        [587, 0, 0.5],
        [554, 0.2, 0.5],
        [415, 0.4, 1.2],
    ],
    warning: [
        ...[0, 0.15, 0.3, 0.6, 0.75].map((at): [number, number, number] => [
            1319,
            at,
            0.18,
        ]),
        [1319, 0.9, 0.3],
    ],
    info: [],
};

const RANK: Record<NoticeKind, number> = {
    warning: 4,
    question: 3,
    curse: 2,
    answer: 1,
    info: 0,
};

export const strongest = (kinds: NoticeKind[]) =>
    kinds.reduce<NoticeKind | null>(
        (best, kind) => (!best || RANK[kind] > RANK[best] ? kind : best),
        null,
    );

/* Sound */

/** A bell-like tone: the note, its octave and a short click of brightness. */
const render = (ctx: BaseAudioContext, kind: NoticeKind) => {
    const out = ctx.createDynamicsCompressor();
    out.threshold.value = -12;
    out.ratio.value = 8;
    out.connect(ctx.destination);
    const from = ctx.currentTime + 0.02;
    for (const [hz, at, length] of SOUNDS[kind]) {
        const start = from + at;
        for (const [type, times, level, last] of [
            ["triangle", 1, 0.45, length],
            ["sine", 2, 0.16, length * 0.6],
            ["sine", 4, 0.14, 0.09],
        ] as const) {
            const tone = ctx.createOscillator();
            const gain = ctx.createGain();
            tone.type = type;
            tone.frequency.value = hz * times;
            gain.gain.setValueAtTime(0.0001, start);
            // A quarter above the recipe; the compressor keeps it clean
            gain.gain.linearRampToValueAtTime(level * 1.25, start + 0.008);
            gain.gain.exponentialRampToValueAtTime(0.0001, start + last);
            tone.connect(gain).connect(out);
            tone.start(start);
            tone.stop(start + last);
        }
    }
};

let audio: AudioContext | null = null;

const context = () => {
    if (typeof window === "undefined") return null;
    const Context =
        window.AudioContext ?? (window as any).webkitAudioContext ?? null;
    if (!Context) return null;
    audio ??= new Context() as AudioContext;
    return audio;
};

/** iOS only plays what a tap has started once. */
export const unlockSound = () => {
    const events = ["pointerdown", "touchend", "keydown"];
    const unlock = () => {
        const ctx = context();
        if (!ctx || ctx.state === "running") return;
        void ctx.resume().catch(() => {});
        const source = ctx.createBufferSource();
        source.buffer = ctx.createBuffer(1, 1, 22050);
        source.connect(ctx.destination);
        source.start(0);
    };
    events.forEach((e) => window.addEventListener(e, unlock, true));
    return () =>
        events.forEach((e) => window.removeEventListener(e, unlock, true));
};

/** Gives up quietly where the phone won't let it play. */
const play = async (kind: NoticeKind) => {
    const ctx = context();
    if (!ctx || !SOUNDS[kind].length) return;
    if (ctx.state !== "running") {
        // Not waited for: a blocked one would play much later
        await Promise.race([
            ctx.resume().catch(() => {}),
            new Promise((done) => setTimeout(done, 200)),
        ]);
    }
    if ((ctx.state as string) === "running") render(ctx, kind);
};

/** The question sound as a WAV file, to be picked in the phone's settings. */
export async function soundFile(kind: NoticeKind = "question") {
    const rate = 44100;
    const length = Math.max(...SOUNDS[kind].map(([, at, l]) => at + l)) + 0.1;
    const ctx = new OfflineAudioContext(1, Math.ceil(length * rate), rate);
    render(ctx, kind);
    return wavOf((await ctx.startRendering()).getChannelData(0), rate);
}

/** 16 bit mono. */
export const wavOf = (samples: Float32Array, rate: number) => {
    const bytes = new DataView(new ArrayBuffer(44 + samples.length * 2));
    const text = (at: number, value: string) =>
        [...value].forEach((c, i) => bytes.setUint8(at + i, c.charCodeAt(0)));
    text(0, "RIFF");
    bytes.setUint32(4, 36 + samples.length * 2, true);
    text(8, "WAVEfmt ");
    bytes.setUint32(16, 16, true);
    bytes.setUint16(20, 1, true);
    bytes.setUint16(22, 1, true);
    bytes.setUint32(24, rate, true);
    bytes.setUint32(28, rate * 2, true);
    bytes.setUint16(32, 2, true);
    bytes.setUint16(34, 16, true);
    text(36, "data");
    bytes.setUint32(40, samples.length * 2, true);
    samples.forEach((s, i) =>
        bytes.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true),
    );
    return new Blob([bytes], { type: "audio/wav" });
};

/* One signal for what happens at the same moment */

/** Long enough for one sync to bring all it has. */
export const TOGETHER_MS = 150;

let waiting: { kind: NoticeKind; id?: string; check: boolean }[] = [];

/** What the service worker rang for while the app was closed. */
const pushed = async () => {
    try {
        const found = await (
            await caches.match(new URL("push-told", document.baseURI).href)
        )?.json();
        return (found ?? []) as string[];
    } catch {
        return [];
    }
};

const flush = async () => {
    const batch = waiting;
    waiting = [];
    const before = batch.some((b) => b.check) ? await pushed() : [];
    const said = rung.get();
    const due = batch.filter(
        ({ id, check }) =>
            !id || (!said.includes(id) && !(check && before.includes(id))),
    );
    const ids = due.flatMap((b) => (b.id ? [b.id] : []));
    if (ids.length) rung.set([...said, ...ids].slice(-200));
    const kind = strongest(due.map((b) => b.kind));
    if (!kind) return;
    if (alertVibrate.get()) navigator.vibrate?.(VIBRATIONS[kind]);
    if (alertSound.get()) await play(kind);
};

/**
 * Sound and vibration for one event. With an `id` only once; `fromPush` when
 * the service worker asks for it.
 */
export function signal(
    kind: NoticeKind,
    id?: string,
    { fromPush = false }: { fromPush?: boolean } = {},
) {
    // Undoing news has the same id as the news
    const own = id && kind === "info" ? `${id}:info` : id;
    if (!waiting.length) setTimeout(() => void flush(), TOGETHER_MS);
    waiting.push({ kind, id: own, check: !fromPush });
}
