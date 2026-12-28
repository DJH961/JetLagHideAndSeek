// @vitest-environment node
import * as turf from "@turf/turf";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/maps/reference", () => ({ findReference: vi.fn(async () => null) }));

import { answerPreviews, startAnswerPreviews } from "@/lib/answerPreviews";
import {
    hidingRadius,
    hidingRadiusUnits,
    mapGeoJSON,
    questionFinishedMapData,
    questions,
    trainStations,
} from "@/lib/context";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import { mapOverlays } from "@/lib/mapOverlays";
import {
    assumedBefore,
    chain,
    clearAssumptions,
    offerAnswer,
    triedAnswers,
} from "@/lib/share/manualAnswers";
import { room } from "@/lib/share/roomSession";
import { scenario } from "@/lib/whatIf";
import { questionSchema } from "@/maps/schema";

const DRAFT = { answered: false, drag: true };
const question = (id: string, key: number, data: object): any =>
    questionSchema.parse({ id, key, data: { ...DRAFT, ...data } });
const radar = (key: number, lng: number, data: object = {}) =>
    question("radius", key, {
        lat: 49.7,
        lng,
        radius: 15,
        unit: "kilometers",
        ...data,
    });
/** Split at the line of equal distance: hotter is the side of the end. */
const thermometer = (key: number, data: object = {}) =>
    question("thermometer", key, {
        latA: 49.65,
        lngA: 6.1,
        latB: 49.75,
        lngB: 6.1,
        ...data,
    });

const station = (id: string, lng: number, lat: number) => {
    const place = turf.point([lng, lat], { id, name: id });
    return turf.circle([lng, lat], 0.5, {
        units: "kilometers",
        steps: 16,
        properties: place,
    }) as any;
};

const never = () => {
    throw new Error("Must not be written on the question");
};
const assume = (key: number, id: string) => offerAnswer(key, id, id, never);

const previewOf = (key: number) => answerPreviews.get()[key] as any;
const share = (key: number, id: string) =>
    previewOf(key).answers.find((x: any) => x.id === id).share;
const labels = () => scenario.get()!.steps.map((x) => [x.key, x.answerId]);
const settled = (keys: string) =>
    vi.waitFor(
        () => {
            expect(
                scenario
                    .get()
                    ?.steps.map((x) => `${x.key}${x.answerId}`)
                    .join(" ") ?? "",
            ).toBe(keys);
            if (keys) expect(scenario.get()!.stations).not.toBeNull();
            for (const { key } of questions.get()) {
                const found = previewOf(key);
                if (!found) continue;
                expect(found.state).toBe("ready");
                expect(found.updating).toBeFalsy();
            }
        },
        { timeout: 20_000, interval: 50 },
    );

describe("what if", () => {
    let stop: () => void;
    let before: string;
    const shared = () =>
        JSON.stringify([
            questions.get(),
            trainStations.get(),
            questionFinishedMapData.get(),
            room.get(),
        ]);

    beforeEach(() => {
        hider.set(INITIAL_HIDER);
        mapGeoJSON.set(
            turf.featureCollection([
                turf.bboxPolygon([5.8, 49.45, 6.5, 50.15]),
            ]) as any,
        );
        hidingRadius.set(0.5);
        hidingRadiusUnits.set("kilometers");
        trainStations.set([
            station("west", 5.95, 49.7),
            station("middle", 6.1, 49.72),
            station("south", 6.1, 49.6),
            station("east", 6.4, 49.7),
        ]);
        questions.set([radar(1, 6.05), radar(2, 6.2), thermometer(3)]);
        room.set({ state: { records: {} } } as any);
        before = shared();
        stop = startAnswerPreviews();
    });

    afterEach(() => {
        clearAssumptions();
        stop();
        room.set(null);
    });

    it("chains two and three answers, each on what the last one leaves", async () => {
        await settled("");
        assume(1, "yes");
        await settled("1yes");
        const alone = scenario.get()!;
        expect(alone.stations).toBe(3);
        // The first stands on its own, the next one on the first
        expect(assumedBefore(1)).toEqual([]);
        expect(assumedBefore(2).map((x) => x.question.key)).toEqual([1]);
        const inBoth = share(2, "yes");

        assume(2, "no");
        await settled("1yes 2no");
        const two = scenario.get()!;
        expect(two.share).toBeCloseTo(alone.share * (1 - inBoth), 2);
        expect(two.stations).toBe(1);

        assume(3, "hotter");
        await vi.waitFor(() => expect(chain.get()).toHaveLength(3));
        const id = previewOf(3).answers[0].id;
        if (chain.get()[2].answerId !== id) assume(3, id);
        await settled(`1yes 2no 3${id}`);
        const three = scenario.get()!;
        expect(three.share).toBeLessThan(two.share);
        expect(turf.booleanPointInPolygon([6.2, 49.7], three.left as any)).toBe(
            false,
        );

        // One hatch each, and what is left, all apart from the real map
        expect(mapOverlays.get().whatif!.length).toBeGreaterThanOrEqual(3);
        expect(shared()).toBe(before);
    }, 60_000);

    it("changes what follows when an earlier answer changes, and clears", async () => {
        assume(1, "yes");
        assume(2, "no");
        await settled("1yes 2no");
        const shareBefore = share(2, "yes");
        assume(1, "no");
        await settled("1no 2no");
        // Still the first of the chain
        expect(labels()).toEqual([
            [1, "no"],
            [2, "no"],
        ]);
        expect(share(2, "yes")).not.toBeCloseTo(shareBefore, 2);
        expect(scenario.get()!.stations).toBe(0);

        clearAssumptions();
        await settled("");
        expect(mapOverlays.get().whatif).toBeUndefined();
        expect(shared()).toBe(before);
    }, 60_000);

    it("ends with the draft: asked, deleted, or on the phone of a hider", async () => {
        assume(1, "yes");
        assume(2, "no");
        await settled("1yes 2no");
        questions.set([
            radar(1, 6.05, { submittedAt: 5 }),
            radar(2, 6.2),
            thermometer(3),
        ]);
        expect(triedAnswers.get()).toEqual({ 2: "no" });
        await settled("2no");
        questions.set([thermometer(3)]);
        expect(triedAnswers.get()).toEqual({});
        await settled("");

        assume(3, "x");
        hider.set({ ...INITIAL_HIDER, enabled: true });
        expect(chain.get()).toEqual([]);
    }, 60_000);

    it("counts stations when there is nothing left", async () => {
        questions.set([
            radar(1, 5.9, { radius: 3 }),
            radar(2, 6.4, { radius: 3 }),
        ]);
        assume(1, "yes");
        assume(2, "yes");
        await settled("1yes 2yes");
        expect(scenario.get()).toMatchObject({
            left: null,
            share: 0,
            stations: 0,
        });
    }, 60_000);
});
