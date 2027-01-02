// Loaded before the stand-in document below, which its toasts cannot use
import "@/lib/context";

import { Skull } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    leadOf,
    markSeen,
    NEWS_MS,
    OPENING_MS,
    RANK,
    resetTop,
    SAME_MS,
    setTopItem,
    startTop,
    topFresh,
    type TopItem,
    topItems,
    topNews,
    topOpen,
    topUnseen,
} from "@/lib/topItems";

const item = (id: string, more: Partial<TopItem> = {}): TopItem => ({
    id,
    rank: RANK.note,
    Icon: Skull,
    text: id,
    ...more,
});
const put = (id: string, more?: Partial<TopItem>) =>
    setTopItem(id, item(id, more));
const lead = () => leadOf(topItems.get(), topNews.get())?.id;
const wait = (ms: number) => vi.advanceTimersByTime(ms);

/** As in a running game, with nothing said yet. */
const running = () => {
    startTop();
    wait(OPENING_MS + 1);
};

/** The phone in a pocket, or a sheet over the map. */
let visible = "visible";
let sheet = false;
const listeners: (() => void)[] = [];
const look = (state: string) => {
    visible = state;
    listeners.forEach((x) => x());
};

beforeEach(() => {
    vi.useFakeTimers();
    visible = "visible";
    sheet = false;
    vi.stubGlobal("document", {
        get visibilityState() {
            return visible;
        },
        querySelector: () => (sheet ? {} : null),
    });
    resetTop();
});

afterEach(() => {
    resetTop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("the row on top", () => {
    it("puts what waits for this player before what goes on", () => {
        put("endgame", { rank: RANK.endgame });
        put("check", { rank: RANK.check, tone: "ask" });
        put("start", { rank: RANK.request, quiet: true });
        expect(topItems.get().map((x) => x.id)).toEqual([
            "check",
            "endgame",
            "start",
        ]);
    });

    it("says nothing in words of what is only good to know", () => {
        put("start", { quiet: true });
        expect(lead()).toBeUndefined();
    });
});

describe("the news of the row", () => {
    it("are not what is there when the app opens", () => {
        put("endgame");
        startTop();
        wait(1000);
        put("location");
        expect(topNews.get()).toEqual([]);
        expect(topUnseen.get()).toEqual([]);
    });

    it("get the row for a moment, also while something else holds it", () => {
        put("answer", { rank: RANK.answer, tone: "ask" });
        running();
        put("start", { quiet: true });
        expect(lead()).toBe("start");
        wait(NEWS_MS);
        expect(lead()).toBe("answer");
        expect(topUnseen.get()).toEqual(["start"]);
    });

    it("come one after the other, but what went wrong at once", () => {
        running();
        put("a");
        put("b");
        expect(lead()).toBe("a");
        put("zone", { tone: "warn" });
        expect(lead()).toBe("zone");
        wait(NEWS_MS * 3);
        expect(topNews.get()).toEqual([]);
        expect(topUnseen.get()).toEqual(["a", "b", "zone"]);
    });

    it("wait while the phone is in a pocket", () => {
        running();
        visible = "hidden";
        put("a");
        wait(60_000);
        expect(topNews.get()).toEqual(["a"]);
        look("visible");
        wait(NEWS_MS * 2);
        expect(topNews.get()).toEqual([]);
        expect(topUnseen.get()).toEqual(["a"]);
    });

    it("wait while a sheet lies over the map", () => {
        running();
        sheet = true;
        put("a");
        wait(60_000);
        expect(lead()).toBe("a");
        sheet = false;
        wait(NEWS_MS / 2);
        expect(topNews.get()).toEqual(["a"]);
        wait(NEWS_MS);
        expect(topNews.get()).toEqual([]);
    });

    it("are no longer new once somebody looked", () => {
        running();
        put("a");
        put("b");
        markSeen("a");
        expect(topUnseen.get()).toEqual(["b"]);
        expect(lead()).toBe("b");
        topOpen.set(true);
        expect(topUnseen.get()).toEqual([]);
        expect(topFresh.get()).toEqual(["b"]);
        // In the list it is in full view already
        put("c");
        expect(topNews.get()).toEqual([]);
    });

    it("are not the same line with another time or drawn anew", () => {
        put("a");
        running();
        put("a", { end: "4:59" });
        setTopItem("a", null);
        put("a", { end: "4:58" });
        expect(topNews.get()).toEqual([]);
        setTopItem("a", null);
        wait(SAME_MS + 1);
        put("a");
        expect(topNews.get()).toEqual(["a"]);
    });

    it("are another thing in the same line, but not one less", () => {
        put("curse", { about: ["1"] });
        running();
        put("curse", { about: ["1", "2"] });
        expect(topNews.get()).toEqual(["curse"]);
        markSeen("curse");
        put("curse", { about: ["1"] });
        expect(topNews.get()).toEqual([]);
    });

    it("go with what they were about", () => {
        running();
        put("a");
        setTopItem("a", null);
        wait(SAME_MS);
        expect(topNews.get()).toEqual([]);
        expect(topUnseen.get()).toEqual([]);
    });

    it("are told at the next start if nobody saw them before", () => {
        put("old");
        put("curse", { about: ["1"] });
        running();
        visible = "hidden";
        put("missed");
        put("curse", { about: ["1", "2"] });
        // The phone closes the app and it opens again
        resetTop(true);
        visible = "visible";
        put("old");
        put("curse", { about: ["1", "2"] });
        put("missed");
        startTop();
        expect(topNews.get()).toEqual(["curse", "missed"]);
    });
});

it("keeps the closed list able to show a sheet which is in it", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { TopRow } = await import("@/components/game/Top");
    topOpen.set(false);
    const page = renderToStaticMarkup(
        createElement(TopRow, {
            clock: () => null,
            children: createElement("dialog"),
        }),
    );
    const list = page.match(/class="([^"]*)"><dialog/)![1].split(" ");
    // Without a box the open dialog is unseen and still blocks everything
    expect(list).not.toContain("hidden");
    expect(list).toEqual(
        expect.arrayContaining(["invisible", "[&amp;_dialog]:visible"]),
    );
});
