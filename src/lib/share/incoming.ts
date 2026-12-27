/** A link someone opened or pasted, waiting for the user to decide. */
import { persistentAtom } from "@nanostores/persistent";
import { atom } from "nanostores";

import { type OpenedLink, openLink, type ParsedLink, parseLink } from "./links";
import { MapDataError, parseMapState } from "./mapState";
import { room, roomStatus } from "./roomSession";

export type Incoming =
    | null
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; opened: OpenedLink };

export const incoming = atom<Incoming>(null);

/** Asked for once, when starting or joining a live room. */
export const roomName = persistentAtom<string>("roomName", "");

/** Changes with every link, so that a slow one can't replace a newer one. */
let latest = 0;

/**
 * An opened link, until it is joined or dismissed, so that a reload does not
 * lose it. This tab only, as it holds the room's key.
 */
const PENDING = "pendingLink";
const pending = (value?: string | null): string | null => {
    try {
        if (value === null) sessionStorage.removeItem(PENDING);
        else if (value) sessionStorage.setItem(PENDING, value);
        return sessionStorage.getItem(PENDING);
    } catch {
        // No storage, such as in some private windows
        return null;
    }
};

export const dismissIncoming = () => {
    latest++;
    pending(null);
    incoming.set(null);
};

const fail = (message: string) => incoming.set({ status: "error", message });

async function load(link: ParsedLink) {
    const mine = ++latest;
    incoming.set({ status: "loading" });
    try {
        const opened = await openLink(link);
        if (mine !== latest) return;
        const known =
            opened.kind === "room" &&
            room.get()?.id === opened.id &&
            roomStatus.get().state !== "gone";
        if (known) pending(null);
        // Many come back to the game through the invitation
        incoming.set(known ? null : { status: "ready", opened });
    } catch (error) {
        if (mine !== latest) return;
        const name = (error as Error)?.name;
        if (name === "ShareNotFoundError") {
            fail(
                "This link has expired or no longer exists. Ask for a new one.",
            );
        } else if (name === "ShareError") {
            fail(
                "Could not reach the sharing service. Check your connection and open the link again.",
            );
        } else if (name === "ShareUnavailableError") {
            fail("This version of the app cannot open short links.");
        } else {
            const detail =
                error instanceof MapDataError ? error.message : "It is damaged";
            fail(`Could not open this link. ${detail}. Ask for a new one.`);
        }
    }
}

/** For pasted text, which may hold words around the link. */
export function openText(text: string) {
    const url = /https?:\/\/\S+/.exec(text)?.[0] ?? text.trim();
    const link = url ? parseLink(url) : null;
    if (!link) {
        latest++;
        fail("This is not a link from this app. Copy the whole link.");
        return;
    }
    void load(link);
}

/** For a map exported as a file. */
export function openFileText(text: string) {
    latest++;
    try {
        incoming.set({
            status: "ready",
            opened: { kind: "map", state: parseMapState(text) },
        });
    } catch {
        fail("This file does not hold a map from this app.");
    }
}

/** Opens a link in the address bar and removes it, so a reload doesn't. */
export function openAddress() {
    const link = parseLink(window.location.href);
    if (!link) {
        const kept = incoming.get() === null ? pending() : null;
        const again = kept ? parseLink(kept) : null;
        if (again) void load(again);
        return;
    }
    pending(window.location.href);
    const url = new URL(window.location.href);
    url.hash = "";
    for (const name of ["hz", "hzc", "pb", "url"]) {
        url.searchParams.delete(name);
    }
    window.history.replaceState(window.history.state, "", url.toString());
    void load(link);
}
