import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { panel, panelSize } from "@/lib/appearance";
import { gameTab, openGameSetup, setGameTab } from "@/lib/gameTab";
import {
    back,
    keepPages,
    openPage,
    pageOf,
    panelPages,
    resetPages,
    startPhoneBack,
} from "@/lib/panelPages";

beforeEach(() => {
    panelPages.set({});
    panel.set("map");
    panelSize.set("half");
});

describe("pages of a panel", () => {
    it("opens the panel at a page and goes back to its first screen", () => {
        openPage("hider", "endgame");
        expect(panel.get()).toBe("hider");
        expect(panelSize.get()).toBe("half");
        openPage("hider", "zone");
        expect(panelPages.get().hider).toEqual(["endgame", "zone"]);
        back();
        expect(pageOf("hider")).toBe("endgame");
        back();
        expect(pageOf("hider")).toBeNull();
        back();
        expect(panel.get()).toBe("hider");
    });

    it("never has a page twice", () => {
        openPage("hider", "a");
        openPage("hider", "b");
        openPage("hider", "a");
        expect(panelPages.get().hider).toEqual(["a"]);
    });

    it("keeps the page of a closed panel, with its way back", () => {
        openPage("hider", "a");
        openPage("hider", "b");
        panel.set("map");
        back();
        panel.set("hider");
        expect(pageOf("hider")).toBe("b");
        back();
        expect(pageOf("hider")).toBe("a");
    });

    it("starts at the first screen when led there from elsewhere", () => {
        openPage("hider", "a");
        panel.set("questions");
        openPage("hider", "b", "full");
        expect(panelPages.get().hider).toEqual(["b"]);
        expect(panelSize.get()).toBe("full");
        openPage("hider");
        expect(pageOf("hider")).toBeNull();
    });

    it("keeps panels apart", () => {
        openPage("hider", "a");
        openPage("share", "players");
        back("hider");
        expect(pageOf("share")).toBe("players");
        resetPages("share");
        expect(pageOf("share")).toBeNull();
    });

    it("forgets pages which are gone", () => {
        openPage("share", "players");
        openPage("share", "one");
        openPage("share", "two");
        keepPages("share", ["players", "two"]);
        back();
        expect(pageOf("share")).toBe("players");
    });
});

describe("the parts of the Game panel", () => {
    it("are its pages", () => {
        openGameSetup();
        expect([panel.get(), panelSize.get()]).toEqual(["share", "full"]);
        expect(gameTab.get()).toBe("setup");
        back();
        expect(gameTab.get()).toBe("game");
        setGameTab("players");
        expect(pageOf("share")).toBe("players");
        openPage("share", "results");
        expect(gameTab.get()).toBe("game");
    });
});

describe("the phone's Back button", () => {
    /** A browser's history, which goes back later. */
    const browser = (first: unknown = null) => {
        let entries: unknown[] = [first];
        let at = 0;
        let heard: (event: unknown) => void = () => {};
        const go = (by: number) =>
            setTimeout(() => {
                if (at + by < 0) return;
                at += by;
                heard({ state: entries[at] });
            }, 5);
        const push = (state: unknown) => {
            entries = [...entries.slice(0, ++at), state];
        };
        vi.stubGlobal("window", {
            history: {
                get state() {
                    return entries[at];
                },
                pushState: push,
                replaceState: (state: unknown) => (entries[at] = state),
                go,
            },
            addEventListener: (_: string, f: typeof heard) => (heard = f),
            removeEventListener: () => (heard = () => {}),
        });
        return {
            at: () => at,
            back: async () => {
                go(-1);
                await vi.advanceTimersByTimeAsync(50);
            },
            openLink: () => {
                push(null);
                heard({ state: null });
            },
        };
    };
    const settle = () => vi.advanceTimersByTimeAsync(50);
    let stop = () => {};

    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => {
        stop();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("goes back a page, then closes the panel", async () => {
        const phone = browser();
        stop = startPhoneBack(() => false);
        openPage("share", "setup");
        openPage("share", "setup-size");
        await settle();
        expect(phone.at()).toBe(3);
        await phone.back();
        expect(pageOf("share")).toBe("setup");
        await phone.back();
        expect([panel.get(), pageOf("share")]).toEqual(["share", null]);
        await phone.back();
        // The next one leaves the app, as ever
        expect([panel.get(), phone.at()]).toEqual(["map", 0]);
    });

    it("follows the buttons of the app", async () => {
        const phone = browser();
        stop = startPhoneBack(() => false);
        openPage("share", "a");
        openPage("share", "b");
        await settle();
        back();
        await settle();
        expect(phone.at()).toBe(2);
        panel.set("map");
        await settle();
        expect(phone.at()).toBe(0);
        // Its pages are still there
        panel.set("share");
        await settle();
        await phone.back();
        expect([panel.get(), pageOf("share")]).toEqual(["share", null]);
    });

    it("closes a dialog first and stays on the page", async () => {
        const phone = browser();
        let open = true;
        stop = startPhoneBack(() => {
            const was = open;
            open = false;
            return was;
        });
        openPage("share", "a");
        await settle();
        await phone.back();
        expect([pageOf("share"), phone.at()]).toEqual(["a", 2]);
        await phone.back();
        expect(pageOf("share")).toBeNull();
    });

    it("takes a link with a hash for no way back", async () => {
        const phone = browser();
        stop = startPhoneBack(() => false);
        openPage("share", "a");
        await settle();
        phone.openLink();
        await settle();
        expect(pageOf("share")).toBe("a");
        await phone.back();
        expect([panel.get(), pageOf("share")]).toEqual(["share", null]);
        await phone.back();
        expect([panel.get(), phone.at()]).toEqual(["map", 0]);
    });

    it("starts anew after a reload", async () => {
        // Nothing to go back to in a restored tab
        browser({ panelDepth: 2 });
        stop = startPhoneBack(() => false);
        await vi.advanceTimersByTimeAsync(1100);
        expect(window.history.state).toEqual({ panelDepth: 0 });
        panel.set("share");
        await settle();
        expect(window.history.state).toEqual({ panelDepth: 1 });
    });
});
