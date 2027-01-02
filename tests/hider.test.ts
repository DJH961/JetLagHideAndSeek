import { describe, expect, it, vi } from "vitest";

import {
    customStations,
    includeDefaultStations,
    useCustomStations,
} from "@/lib/context";
import { type HiderState, INITIAL_HIDER } from "@/lib/hider";
import {
    determineBasis,
    determineHiderAnswer,
    isInHidingZone,
    isStationRuledOut,
    questionHash,
} from "@/maps/hiderAnswer";
import { questionSchema } from "@/maps/schema";

const station = { id: "node/1", name: "Alpha", lat: 50, lng: 8 };
/** About 1.1 km east of the station. */
const away = { lat: 50, lng: 8.0155, updatedAt: 0 };

const state = (patch: Partial<HiderState> = {}): HiderState => ({
    ...INITIAL_HIDER,
    station,
    ...patch,
});

const radius = (data: Record<string, unknown> = {}) =>
    questionSchema.parse({
        id: "radius",
        key: 7,
        data: { lat: 50, lng: 8.04, radius: 2, unit: "kilometers", ...data },
    });

const answer = (question: any, hiderState: HiderState) =>
    determineHiderAnswer(question, hiderState, 0.5, "kilometers");

describe("hider", () => {
    it("knows the hiding zone", () => {
        expect(isInHidingZone(away, station, 1.2, "kilometers")).toBe(true);
        expect(isInHidingZone(away, station, 500, "meters")).toBe(false);
    });

    it("switches to the spot in the endgame", () => {
        const basis = (question: any, patch: Partial<HiderState> = {}) =>
            determineBasis(question, state(patch), 0.5, "kilometers");

        expect(basis(radius())).toBe("station");
        // Asked from inside the zone, whatever the app knows of the seekers
        expect(basis(radius({ lng: 8.001 }))).toBe("spot");
        expect(basis(radius(), { endgame: "on" })).toBe("spot");
        expect(basis(radius({ lng: 8.001 }), { endgame: "off" })).toBe(
            "station",
        );
        expect(basis(radius(), { basisOverrides: { 7: "spot" } })).toBe("spot");
        expect(
            basis(radius(), {
                endgame: "on",
                basisOverrides: { 7: "station" },
            }),
        ).toBe("station");

        const thermometer = (latB: number) =>
            questionSchema.parse({
                id: "thermometer",
                data: { latA: 50, lngA: 8, latB, lngB: 8 },
            });
        // Forward only, from when it began
        const on = {
            endgameSpans: [{ from: 1000, to: null, by: "auto" as const }],
        };
        expect(basis(radius({ submittedAt: 999 }), on)).toBe("station");
        expect(basis(radius({ submittedAt: 1000 }), on)).toBe("spot");
        expect(basis(thermometer(50.1), on)).toBe("spot");
        expect(basis(radius(), { ...on, seenAt: { 7: 999 } })).toBe("station");
    });

    it("takes the spot for a pin in the zone, unless told otherwise", () => {
        const basis = (data: any, patch: Partial<HiderState> = {}) =>
            determineBasis(radius(data), state(patch), 0.5, "kilometers");
        expect(basis({ lng: 8.001 })).toBe("spot");
        expect(basis({ lng: 8.04 })).toBe("station");
        expect(basis({ lng: 8.001 }, { endgame: "off" })).toBe("station");
        expect(
            basis({ lng: 8.001 }, { basisOverrides: { 7: "station" } }),
        ).toBe("station");
    });

    it("answers from the station or spot, with numbers", async () => {
        await expect(answer(radius(), state())).resolves.toMatchObject({
            status: "ok",
            answerId: "no",
            label: "Outside",
            basis: "station",
            reason: "Your station is 2.87 km away, radius 2 km.",
            closeCall: false,
        });
        await expect(
            answer(radius(), state({ endgame: "on", spot: away })),
        ).resolves.toMatchObject({ answerId: "yes", basis: "spot" });
    });

    it("flags close calls", async () => {
        const distance = 2.8695;
        await expect(
            answer(radius({ radius: distance + 0.03 }), state()),
        ).resolves.toMatchObject({ answerId: "yes", closeCall: true });
        await expect(
            answer(radius({ radius: distance + 0.3 }), state()),
        ).resolves.toMatchObject({ answerId: "yes", closeCall: false });
    });

    it("never guesses", async () => {
        await expect(
            answer(radius(), state({ endgame: "on" })),
        ).resolves.toMatchObject({ status: "unknown", basis: "spot" });
        await expect(
            answer(radius(), state({ station: null })),
        ).resolves.toMatchObject({ status: "unknown", basis: "station" });

        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                throw new TypeError("offline");
            }),
        );
        const tentacles = questionSchema.parse({
            id: "tentacles",
            data: { lat: 50.5, lng: 8.5, locationType: "library" },
        });
        const result = await answer(tentacles, state());
        expect(result).toMatchObject({ status: "unknown" });
        expect((result as any).message).toContain("Could not");

        const controller = new AbortController();
        controller.abort();
        await expect(
            determineHiderAnswer(
                tentacles,
                state(),
                0.5,
                "kilometers",
                controller.signal,
            ),
        ).rejects.toThrow("aborted");
    });

    it("uses the hider's own station for name questions", async () => {
        useCustomStations.set(true);
        includeDefaultStations.set(false);
        customStations.set([
            { id: "node/2", name: "Bravo", lat: 50, lng: 8.04 },
            { id: "node/1", name: "Alpha", lat: 50, lng: 8 },
        ]);
        const ask = (type: string) =>
            questionSchema.parse({
                id: "matching",
                data: { lat: 50, lng: 8.04, type },
            });
        const hiding = state({
            station: { ...station, name: "Alphaville" },
            endgame: "on",
        });

        await expect(
            answer(ask("same-length-station"), hiding),
        ).resolves.toMatchObject({ answerId: "different", basis: "station" });
        const show = ask("same-length-station");
        (show.data as any).lengthComparison = "same";
        await expect(answer(show, hiding)).resolves.toMatchObject({
            answerId: "longer",
            basis: "station",
        });
        await expect(
            answer(ask("same-first-letter-station"), hiding),
        ).resolves.toMatchObject({ answerId: "different" });
        useCustomStations.set(false);
    });

    it("hashes content but not looks or the answer", () => {
        const hash = questionHash(radius());
        expect(
            questionHash(
                radius({
                    within: false,
                    answered: false,
                    color: "red",
                    collapsed: true,
                    drag: false,
                }),
            ),
        ).toBe(hash);
        expect(questionHash(radius({ radius: 3 }))).not.toBe(hash);
    });

    it("rules out stations whose zone is gone", () => {
        const area = (west: number) => ({
            type: "Feature" as const,
            properties: {},
            geometry: {
                type: "Polygon" as const,
                coordinates: [
                    [
                        [west, 49.9],
                        [8.1, 49.9],
                        [8.1, 50.1],
                        [west, 50.1],
                        [west, 49.9],
                    ],
                ],
            },
        });
        const out = (x: any) =>
            isStationRuledOut(station, x, 0.5, "kilometers");
        expect(out(area(8.005))).toBe(false);
        expect(out(area(8.01))).toBe(true);
        expect(out(null)).toBe(true);
    });
});
