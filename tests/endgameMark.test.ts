import { describe, expect, it, vi } from "vitest";

// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import { guessedPhoto, markOfPhoto, markOfQuestion } from "@/lib/endgameMark";
import { type HiderState, INITIAL_HIDER } from "@/lib/hider";
import type { SearchState, StationSearch } from "@/lib/searchStation";
import { determineBasis } from "@/maps/hiderAnswer";
import { questionSchema } from "@/maps/schema";

const station = { id: "node/1", name: "Alpha", lat: 50, lng: 8 };
const radar = questionSchema.parse({
    id: "radius",
    key: 1,
    data: {
        lat: 50,
        lng: 8.04,
        radius: 2,
        unit: "kilometers",
        submittedAt: 1000,
    },
});
const inEndgame: HiderState = {
    ...INITIAL_HIDER,
    enabled: true,
    station,
    endgameSpans: [{ from: 500, to: 2000, by: "auto" }],
};
const mark = (
    state: HiderState,
    search: StationSearch | null = null,
    found: SearchState | null = null,
) => markOfQuestion(radar, state, 0.5, "kilometers", search, found);

const search: StationSearch = {
    stationId: "node/1",
    stopId: null,
    basis: {},
    hider: false,
};
const rows = (basis: ReturnType<typeof determineBasis>) =>
    ({ state: "ready", rows: [{ key: 1, basis }] }) as unknown as SearchState;

describe("the endgame mark of a hider", () => {
    it("follows the basis of the answer", () => {
        const states: HiderState[] = [
            inEndgame,
            {
                ...inEndgame,
                endgameSpans: [{ from: 1500, to: null, by: "auto" }],
            },
            { ...inEndgame, basisOverrides: { 1: "station" } },
            {
                ...inEndgame,
                endgameSpans: [],
                basisOverrides: { 1: "spot" },
            },
            { ...inEndgame, endgame: "off" },
            { ...inEndgame, endgameSpans: [], endgame: "on" },
        ];
        const bases = states.map((s) => determineBasis(radar, s));
        expect(bases).toEqual([
            "spot",
            "station",
            "station",
            "spot",
            "station",
            "spot",
        ]);
        expect(states.map((s) => mark(s))).toEqual(
            bases.map((b) => (b === "spot" ? "Endgame" : null)),
        );
    });

    it("goes by the time a photo was asked", () => {
        expect(markOfPhoto(1000, inEndgame)).toBe("Endgame");
        expect(markOfPhoto(2500, inEndgame)).toBeNull();
    });
});

describe("the endgame mark of a seeker", () => {
    // Left over on the phone from a round as a hider
    const seeker: HiderState = { ...inEndgame, enabled: false };

    it("shows nothing when only the hider is in the endgame", () => {
        expect(mark(seeker)).toBeNull();
        expect(mark(seeker, null, rows("spot"))).toBeNull();
        expect(mark(seeker, search, rows("station"))).toBeNull();
        expect(markOfPhoto(1000, seeker)).toBeNull();
    });

    it("guesses a photo by when it was asked", () => {
        const asked = [{ key: 1, at: 1000 }];
        const guess = (
            at: number,
            on: StationSearch | null,
            basis: "station" | "spot",
            shared: { id: string; at: number } | null = null,
        ) => guessedPhoto(at, on, rows(basis), shared, asked);
        expect(guess(1500, null, "spot")).toBeNull();
        expect(guess(1500, search, "station")).toBeNull();
        expect(guess(1500, search, "spot")).toBe("Endgame?");
        expect(guess(500, search, "spot")).toBeNull();
        const here = { id: "node/1", at: 1200 };
        expect(guess(1500, search, "station", here)).toBe("Endgame?");
        expect(guess(1100, search, "station", here)).toBeNull();
        expect(
            guess(1500, search, "station", { ...here, id: "node/2" }),
        ).toBeNull();
    });

    it("shows the guess of the own search as a question", () => {
        expect(mark(seeker, search, rows("spot"))).toBe("Endgame?");
    });
});
