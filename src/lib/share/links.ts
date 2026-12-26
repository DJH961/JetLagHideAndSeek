/**
 * Links. Everything is in the URL fragment (never sent to a server), except
 * for the query parameters of old links, which are only read.
 */
import { compress } from "@/lib/utils";
import { type Question, questionSchema } from "@/maps/schema";

import { createSnapshot, loadSnapshot, ShareError } from "./api";
import { fromBase64Url } from "./crypto";
import {
    cleanQuestion,
    MapDataError,
    type MapState,
    parseMapState,
    serializeMapState,
} from "./mapState";

export const MAX_LINK_LENGTH = 8000;
const MAX_INFLATED_BYTES = 10 * 1024 * 1024;

/** The map doesn't fit in a link; offer it as a file instead. */
export class LinkTooLongError extends Error {
    constructor(readonly length: number) {
        super("This map is too large for a link. Share it as a file instead.");
        this.name = "LinkTooLongError";
    }
}

export interface AnswerLinkData {
    questionKey: number;
    answerId: string;
    label: string;
    questionHash: string;
}

export type ParsedLink =
    | { kind: "snapshot"; id: string; key: string }
    | { kind: "map"; data: string }
    | { kind: "question"; data: string }
    | { kind: "answer"; data: string }
    | { kind: "room"; id: string; key: string }
    /** `?hz=` (base64) and `?hzc=` (deflate) from older versions. */
    | { kind: "legacy"; encoding: "base64" | "deflate"; data: string }
    | { kind: "unsupported"; message: string }
    | { kind: "invalid"; message: string };

export type OpenedLink =
    | { kind: "map"; state: MapState }
    | { kind: "question"; question: Question }
    | ({ kind: "answer" } & AnswerLinkData)
    | { kind: "room"; id: string; key: string };

let baseUrl: string | null = null;

/** For tests; null uses the address of the page again. */
export const setLinkBaseUrl = (url: string | null) => {
    baseUrl = url;
};

const base = () =>
    baseUrl ??
    `${window.location.protocol}//${window.location.host}${window.location.pathname}`;

export async function createMapLink(state: MapState): Promise<string> {
    const text = serializeMapState(state);
    try {
        const { id, key } = await createSnapshot(JSON.parse(text));
        return `${base()}#s=${id}.${key}`;
    } catch (error) {
        if (!(error instanceof ShareError)) throw error;
    }
    const link = `${base()}#m=${await compress(text)}`;
    if (link.length > MAX_LINK_LENGTH) throw new LinkTooLongError(link.length);
    return link;
}

export const createQuestionLink = async (question: Question): Promise<string> =>
    `${base()}#q=${await compress(JSON.stringify(cleanQuestion(question)))}`;

export const createAnswerLink = async (
    questionKey: number,
    answerId: string,
    label: string,
    questionHash: string,
): Promise<string> =>
    `${base()}#a=${await compress(
        JSON.stringify({
            k: questionKey,
            i: answerId,
            l: label,
            h: questionHash,
        }),
    )}`;

export const createRoomLink = (id: string, key: string): string =>
    `${base()}#r=${id}.${key}`;

const DAMAGED = "This link is incomplete or damaged";

/** Null when the address carries nothing to share. */
export function parseLink(url: string): ParsedLink | null {
    let parsed: URL;
    try {
        parsed = new URL(url.trim(), "http://link.invalid/");
    } catch {
        return null;
    }

    const match = /^#([smqar])=(.*)$/.exec(parsed.hash);
    if (match) {
        const [, type, rest] = match;
        if (type === "s" || type === "r") {
            const pair = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{22})$/.exec(rest);
            if (!pair) return { kind: "invalid", message: DAMAGED };
            return {
                kind: type === "s" ? "snapshot" : "room",
                id: pair[1],
                key: pair[2],
            };
        }
        if (!/^[A-Za-z0-9_-]+$/.test(rest)) {
            return { kind: "invalid", message: DAMAGED };
        }
        const kind = ({ m: "map", q: "question", a: "answer" } as const)[
            type as "m" | "q" | "a"
        ];
        return { kind, data: rest };
    }

    const params = parsed.searchParams;
    const old = params.get("hz");
    if (old !== null) {
        return {
            kind: "legacy",
            encoding: "base64",
            data: old.replace(/ /g, "+"),
        };
    }
    const compressed = params.get("hzc");
    if (compressed !== null) {
        return { kind: "legacy", encoding: "deflate", data: compressed };
    }
    if (params.has("pb") || params.has("url")) {
        return {
            kind: "unsupported",
            message:
                "Pastebin and external-address links are no longer supported. Ask for a new link or a file.",
        };
    }
    return null;
}

/** `decompress` for untrusted input: size limit, and errors can be caught. */
async function inflate(text: string): Promise<string> {
    try {
        const stream = new DecompressionStream("deflate");
        const writer = stream.writable.getWriter();
        writer.write(fromBase64Url(text)).catch(() => {});
        writer.close().catch(() => {});

        const reader = stream.readable.getReader();
        const decoder = new TextDecoder();
        let result = "";
        let size = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return result + decoder.decode();
            size += value.byteLength;
            if (size > MAX_INFLATED_BYTES) {
                await reader.cancel();
                throw new MapDataError(DAMAGED);
            }
            result += decoder.decode(value, { stream: true });
        }
    } catch {
        throw new MapDataError(DAMAGED);
    }
}

const json = (text: string): any => {
    try {
        return JSON.parse(text);
    } catch {
        throw new MapDataError(DAMAGED);
    }
};

/**
 * Loads and checks what a link points to, without changing anything. Throws
 * with a readable message.
 */
export async function openLink(link: ParsedLink): Promise<OpenedLink> {
    switch (link.kind) {
        case "room":
            return link;
        case "snapshot":
            return {
                kind: "map",
                state: parseMapState(await loadSnapshot(link.id, link.key)),
            };
        case "map":
            return {
                kind: "map",
                state: parseMapState(await inflate(link.data)),
            };
        case "legacy": {
            let text: string;
            if (link.encoding === "deflate") text = await inflate(link.data);
            else {
                try {
                    text = atob(link.data);
                } catch {
                    throw new MapDataError(DAMAGED);
                }
            }
            return { kind: "map", state: parseMapState(text) };
        }
        case "question": {
            const result = questionSchema.safeParse(
                json(await inflate(link.data)),
            );
            if (!result.success) throw new MapDataError("Invalid question");
            return { kind: "question", question: result.data };
        }
        case "answer": {
            const data = json(await inflate(link.data));
            if (
                typeof data?.k !== "number" ||
                typeof data.i !== "string" ||
                typeof data.l !== "string" ||
                typeof data.h !== "string"
            ) {
                throw new MapDataError("Invalid answer");
            }
            return {
                kind: "answer",
                questionKey: data.k,
                answerId: data.i,
                label: data.l,
                questionHash: data.h,
            };
        }
        default:
            throw new MapDataError(link.message);
    }
}
