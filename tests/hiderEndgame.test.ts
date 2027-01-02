import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import { distanceLabel } from "@/components/map/measure";
import { snapAfter, typingIn, watchTyping } from "@/components/PanelSheet";
import {
    disabledStations,
    hidingRadius,
    hidingRadiusUnits,
    questions,
} from "@/lib/context";
import { records, writeRecords } from "@/lib/game/ledger";
import { requestStations } from "@/lib/game/requests";
import { hider, INITIAL_HIDER, runningEndgame } from "@/lib/hider";
import {
    endgameMode,
    followPins,
    followSeekers,
    LOST_AFTER_MS,
    metresOutsideZone,
    setEndgameMode,
    setStation,
    startEndgame,
    stopEndgame,
} from "@/lib/hiderController";
import { zoneRadius } from "@/lib/zoneRadius";
import { determineBasis } from "@/maps/hiderAnswer";
import { questionSchema } from "@/maps/schema";
import { tidyStations } from "@/maps/stations";

const station = { id: "node/1", name: "Alpha", lat: 50, lng: 8 };
const radar = (key: number, data: object = {}) =>
    questionSchema.parse({
        id: "radius",
        key,
        data: { lat: 50, lng: 8.04, radius: 2, unit: "kilometers", ...data },
    });

beforeEach(() => {
    questions.set([]);
    hider.set({ ...INITIAL_HIDER, enabled: true, station });
});

/** A seeker in the zone, one elsewhere, and one who went quiet. */
const enter = () => followSeekers(["a"], new Set(["a"]));
const leave = () => followSeekers([], new Set(["a"]));
const silent = () => followSeekers([], new Set());

const wait = (seconds: number) => vi.advanceTimersByTime(seconds * 1000);
const ask = (key: number) => {
    questions.set([
        ...questions.get(),
        radar(key, { answered: false, submittedAt: Date.now() }),
    ]);
    wait(1);
};
const basis = (key: number) =>
    determineBasis(questions.get().find((q) => q.key === key)!, hider.get());

describe("the hider's endgame", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: 1_000_000 });
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("counts by when each question was asked, through a pass", () => {
        ask(1);
        enter();
        wait(1);
        ask(2);
        leave();
        wait(1);
        ask(3);
        expect([1, 2, 3].map(basis)).toEqual(["station", "spot", "station"]);
        // Again, and what was asked keeps its place
        enter();
        wait(1);
        expect([1, 2, 3].map(basis)).toEqual(["station", "spot", "station"]);
    });

    it("starts with a question asked in the zone, without any location", () => {
        const askAt = (key: number, lng: number) => {
            questions.set([
                ...questions.get(),
                radar(key, { answered: false, lng, submittedAt: Date.now() }),
            ]);
            followPins();
            wait(1);
        };
        askAt(1, 8.04);
        expect(runningEndgame(hider.get())).toBeNull();
        askAt(2, 8.001);
        expect(runningEndgame(hider.get())?.by).toBe("auto");
        // Nobody's location says otherwise, however long it takes
        wait(LOST_AFTER_MS / 1000 + 1);
        silent();
        expect(runningEndgame(hider.get())).not.toBeNull();
        // Seen elsewhere that long after it, they left
        leave();
        expect(runningEndgame(hider.get())).toBeNull();
        // Stopped by hand, the same question does not start it again
        askAt(3, 8.001);
        stopEndgame();
        followPins();
        expect(runningEndgame(hider.get())).toBeNull();
        askAt(4, 8.04);
        askAt(5, 8.001);
        expect(runningEndgame(hider.get())?.by).toBe("auto");
    });

    it("stays stopped while they stay, until they come back", () => {
        enter();
        stopEndgame();
        enter();
        expect(runningEndgame(hider.get())).toBeNull();
        leave();
        enter();
        expect(runningEndgame(hider.get())?.by).toBe("auto");
    });

    it("runs by hand without any location until stopped by hand", () => {
        startEndgame();
        leave();
        silent();
        expect(runningEndgame(hider.get())?.by).toBe("hand");
        stopEndgame();
        expect(runningEndgame(hider.get())).toBeNull();
        expect(hider.get().endgameStopped).toBe(false);
    });

    it("switches between auto, on and off", () => {
        const mode = () => endgameMode(hider.get());
        expect(mode()).toBe("auto");
        enter();
        expect(mode()).toBe("auto");
        const { from } = runningEndgame(hider.get())!;
        // The running one goes on, now until stopped by hand
        setEndgameMode("on");
        expect(mode()).toBe("on");
        expect(runningEndgame(hider.get())).toMatchObject({ from });
        setEndgameMode("auto");
        expect(runningEndgame(hider.get())).toMatchObject({ from, by: "auto" });
        setEndgameMode("off");
        expect(mode()).toBe("off");
        expect(runningEndgame(hider.get())).toBeNull();
        setEndgameMode("auto");
        enter();
        expect(runningEndgame(hider.get())?.by).toBe("auto");
        // Without seekers in the zone, auto ends one started by hand
        leave();
        setEndgameMode("on");
        setEndgameMode("auto");
        expect(runningEndgame(hider.get())).toBeNull();
    });

    it("waits a while for a seeker whose location went quiet", () => {
        enter();
        wait(60);
        silent();
        expect(runningEndgame(hider.get())).not.toBeNull();
        wait(LOST_AFTER_MS / 1000);
        silent();
        expect(runningEndgame(hider.get())).toBeNull();
    });

    it("keeps everything over a reload", () => {
        ask(1);
        enter();
        ask(2);
        const stored = JSON.parse(JSON.stringify(hider.get()));
        hider.set(stored);
        silent();
        expect([1, 2].map(basis)).toEqual(["station", "spot"]);
        expect(runningEndgame(hider.get())).not.toBeNull();
    });

    it("puts nothing into any record", () => {
        const before = JSON.stringify(records.get());
        enter();
        startEndgame();
        stopEndgame();
        expect(JSON.stringify(records.get())).toBe(before);
        setStation({ ...station, id: "node/2" });
        expect(hider.get().endgameInside).toEqual({});
    });
});

describe("switching stations", () => {
    it("changes at once outside of a game", () => {
        disabledStations.set([]);
        expect(requestStations({ off: ["node/1"] }, "Leave out")).toBe(
            "changed",
        );
        expect(disabledStations.get()).toEqual(["node/1"]);
    });
});

describe("station names", () => {
    const place = (id: string, name: string, lng: number, more = {}) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [lng, 49.619] },
        properties: { id, name, ...more },
    });
    const names = (list: any[]) =>
        tidyStations(list).map((x) => x.properties.name);
    const track = place("way/1", "A", 6.1343, { railway: "funicular" });

    it("drops a funicular track beside its station", () => {
        const real = place("node/2", "Pfaffenthal-Kirchberg", 6.1345);
        expect(names([track, real])).toEqual(["Pfaffenthal-Kirchberg"]);
        expect(names([track])).toEqual(["Funicular"]);
    });

    it("gives a lettered platform the name of its stop", () => {
        const stop = place("node/3", "Hamilius", 6.1301);
        expect(names([place("node/4", "B", 6.13), stop])).toEqual([
            "Hamilius",
            "Hamilius",
        ]);
        expect(names([place("node/4", "B", 6.2), stop])[0]).toBe("B");
    });
});

describe("the panel and the ruler", () => {
    it("snaps from full to half on a short pull or a flick", () => {
        expect(snapAfter(true, 30, 0, 700)).toBe("half");
        expect(snapAfter(true, 12, 0.8, 700)).toBe("half");
        expect(snapAfter(true, 12, 0, 700)).toBeNull();
        expect(snapAfter(true, 500, 0, 700)).toBe("map");
        expect(snapAfter(false, 60, 0, 700)).toBe("map");
        expect(snapAfter(false, -60, 0, 700)).toBe("full");
    });

    it("words distances", () => {
        expect(distanceLabel(850, false)).toBe("850 m");
        expect(distanceLabel(1240, false)).toBe("1.24 km");
        expect(distanceLabel(1609.344, true)).toBe("1.00 mi");
        expect(distanceLabel(30, true)).toBe("98 ft");
    });
});

describe("a curse which changes the zones", () => {
    const curse = (zoneFactor: number) => ({
        id: "c",
        name: "Home",
        at: 1,
        until: null,
        blocks: false,
        zoneFactor,
    });

    it("counts while it lasts and leaves the setting alone", () => {
        hidingRadius.set(500);
        hidingRadiusUnits.set("meters");
        const offMap = () =>
            metresOutsideZone(
                {
                    ...hider.get(),
                    spot: { ...station, lng: 8.01, updatedAt: 0 },
                },
                zoneRadius.get(),
                "meters",
            );
        expect(offMap()).toBeGreaterThan(0);
        writeRecords({ "q:curse-c": curse(1.5) });
        expect(zoneRadius.get()).toBe(750);
        expect(offMap()).toBe(0);
        expect(hidingRadius.get()).toBe(500);
        writeRecords({ "q:curse-c": { ...curse(1.5), liftedAt: 2 } });
        expect(zoneRadius.get()).toBe(500);
        writeRecords({ "q:curse-c": curse(0.5) });
        expect(zoneRadius.get()).toBe(250);
        writeRecords({ "q:curse-c": null });
    });
});

describe("the keyboard of a text field", () => {
    const field = { hidden: false, shown: true };
    const input = {
        matches: () => true,
        closest: (to: string) => (to === "[hidden]" && field.hidden) || null,
        getClientRects: () => (field.shown ? [1] : []),
    } as unknown as Element;
    const sheet = { contains: () => true } as unknown as Element;

    it("counts only a field which is there and seen", () => {
        expect(typingIn(input, sheet)).toBe(true);
        expect(typingIn(null, sheet)).toBe(false);
        field.hidden = true;
        expect(typingIn(input, sheet)).toBe(false);
        field.hidden = false;
        field.shown = false;
        expect(typingIn(input, sheet)).toBe(false);
        field.shown = true;
    });

    it("ends when the field is removed without a blur", () => {
        vi.useFakeTimers();
        let changed = () => {};
        vi.stubGlobal(
            "MutationObserver",
            class {
                constructor(run: () => void) {
                    changed = run;
                }
                observe() {}
                disconnect() {}
            },
        );
        const page = {
            activeElement: input as Element | null,
            body: {},
            addEventListener: () => {},
            removeEventListener: () => {},
        };
        const seen: boolean[] = [];
        const stop = watchTyping(
            page as unknown as Document,
            () => sheet,
            (typing) => seen.push(typing),
        );
        expect(seen.at(-1)).toBe(true);
        page.activeElement = null;
        changed();
        vi.advanceTimersByTime(100);
        // Changes of the page do not put it off
        changed();
        vi.advanceTimersByTime(200);
        expect(seen.at(-1)).toBe(false);
        stop();
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });
});
