import * as turf from "@turf/turf";
import { beforeEach, describe, expect, it } from "vitest";

import {
    hasKept,
    keepZones,
    keptZones,
    mapDrawn,
    mapKey,
    onMap,
    zoneKey,
} from "@/components/hider/zoneCache";
import { circlesOf } from "@/components/hider/zones";
import { disabledStations, hidingRadius, questions } from "@/lib/context";
import { createMapController, type MapSnapshot } from "@/lib/mapController";
import { questionStatus, setQuestionStatus } from "@/lib/questionStatus";

const stop = (id: string, lng: number): any => ({
    ...turf.point([lng, 49.6]),
    properties: { id, name: id },
});
const pair = [stop("node/1", 6.1), stop("node/2", 6.11)];
const places: any[] = [{ ...pair[0], stops: pair }, stop("node/3", 6.2)];

const radar = (key: number, extra: object = {}): any => ({
    id: "radius",
    key,
    data: {
        lat: 49.6,
        lng: 6.1,
        radius: 5,
        unit: "kilometers",
        within: true,
        answered: true,
        hidden: false,
        ...extra,
    },
});
const snapshot = (source: any[], loading: number[] = []) =>
    ({ source, loading }) as unknown as MapSnapshot;

describe("the remembered list of stations", () => {
    beforeEach(() => {
        questions.set([radar(1)]);
        disabledStations.set([]);
        hidingRadius.set(500);
        questionStatus.set({});
        onMap.set(null);
    });

    it("gives back the same stations and locations", () => {
        const circles = circlesOf(places, (_, x) => x !== pair[0]);
        keepZones(zoneKey(), circles);
        expect(keptZones(zoneKey(), places)).toEqual(circles);
        expect(circles.map((x) => x.properties.properties.id)).toEqual([
            "node/1",
            "node/3",
        ]);
    });

    it("is not used once an answer or a setting is another", () => {
        keepZones(
            zoneKey(),
            circlesOf(places, () => true),
        );
        expect(hasKept(zoneKey())).toBe(true);
        questions.set([radar(1, { within: false })]);
        expect(hasKept(zoneKey())).toBe(false);
        questions.set([radar(1), radar(2)]);
        expect(hasKept(zoneKey())).toBe(false);
        questions.set([radar(1)]);
        expect(hasKept(zoneKey())).toBe(true);
        disabledStations.set(["node/3"]);
        expect(hasKept(zoneKey())).toBe(false);
        disabledStations.set([]);
        hidingRadius.set(600);
        expect(hasKept(zoneKey())).toBe(false);
    });

    it("ignores drafts and colors", () => {
        const key = zoneKey();
        questions.set([
            radar(1, { color: "red" }),
            radar(2, { answered: false }),
        ]);
        expect(zoneKey()).toBe(key);
    });

    it("is not used if a station is gone", () => {
        keepZones(
            zoneKey(),
            circlesOf(places, () => true),
        );
        expect(keptZones(zoneKey(), places.slice(1))).toBeNull();
    });

    it("knows which answers the map shows", () => {
        const before = questions.get();
        mapDrawn(snapshot(before, [1]));
        expect(onMap.get()).toBeNull();
        mapDrawn(snapshot(before));
        expect(onMap.get()).toEqual({ key: mapKey(), failed: false });
        // A map drawn before the newest answer does not stand for it
        questions.set([radar(1), radar(2)]);
        mapDrawn(snapshot(before));
        expect(onMap.get()!.key).not.toBe(mapKey());
        setQuestionStatus(2, { state: "error", message: "" });
        mapDrawn(snapshot(questions.get()));
        expect(onMap.get()).toEqual({ key: mapKey(), failed: true });
        // Other stations are not drawn anew, so nothing waits for that
        hidingRadius.set(700);
        expect(onMap.get()!.key).toBe(mapKey());
    });
});

describe("answers arriving one after the other", () => {
    const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
    const setup = (patience: number) => {
        const done: ((area: any) => void)[] = [];
        const drawn: MapSnapshot[] = [];
        const controller = createMapController(
            {
                computeArea: () => new Promise((resolve) => done.push(resolve)),
                combine: (_, areas) => areas as any,
                breathe: async () => {},
                patience,
            },
            { onChange: (x) => drawn.push(x) },
        );
        controller.update(
            [radar(1), radar(2)],
            turf.featureCollection([]) as any,
        );
        return { controller, done, drawn };
    };

    it("are drawn once, together", async () => {
        const { controller, done, drawn } = setup(5000);
        await tick();
        done[0]("a");
        await tick();
        expect(drawn).toEqual([]);
        done[1]("b");
        await tick();
        expect(drawn.map((x) => x.area)).toEqual([["a", "b"]]);
        controller.destroy();
    });

    it("do not wait forever for a slow one", async () => {
        const { controller, done, drawn } = setup(30);
        await tick();
        done[0]("a");
        await tick(80);
        expect(drawn[drawn.length - 1]).toMatchObject({
            area: ["a"],
            loading: [2],
        });
        controller.destroy();
    });
});
