import * as turf from "@turf/turf";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadStations } = vi.hoisted(() => ({ loadStations: vi.fn() }));
vi.mock("@/maps/stations", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/maps/stations")>()),
    loadStations,
}));

import { InfoCard } from "@/components/curses/MapInfo";
import { Compose } from "@/components/curses/PlayCurse";
import { findRuledOut } from "@/components/hider/ruledOut";
import { computeZones } from "@/components/hider/zones";
import {
    hidingRadius,
    hidingRadiusUnits,
    mapGeoJSON,
    questions,
} from "@/lib/context";
import { curseCard, draftOf } from "@/lib/game/curses";
import {
    entriesOf,
    farInfo,
    groupsAt,
    holdsFor,
    infoOf,
    infoToSend,
    type Shown,
    sideInfo,
    sidesOf,
    stationsFitting,
} from "@/lib/game/mapInfo";
import type { Curse } from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { numbersOf, orderOf } from "@/lib/numbering";
import { againstText } from "@/lib/searchStation";
import { type Player, players } from "@/lib/share/gameRoom";
import { questionTitle } from "@/lib/share/send";
import { BLANK_GEOJSON } from "@/maps/api";
import { combineAreas, computeQuestionArea } from "@/maps/engine";
import { holedMask } from "@/maps/geo-utils";
import { questionSchema } from "@/maps/schema";

const NOW = 1_800_000_000_000;
const AREA = turf.featureCollection([
    turf.bboxPolygon([5.5, 49.3, 6.7, 49.9]),
]) as any;
const signal = new AbortController().signal;

/** So many kilometres east of the middle. */
const east = (km: number) => {
    const [lng, lat] = turf.destination([6, 49.6], km, 90).geometry.coordinates;
    return { lat, lng };
};
const curse = (more: object): Curse => ({
    id: "a",
    name: "Landline",
    task: "",
    at: NOW,
    until: null,
    blocks: false,
    ...more,
});
const seeker = (clientId: string, km: number, age = 0, role = "seeker") =>
    ({
        clientId,
        name: clientId,
        role,
        seenAt: NOW,
        isMe: false,
        location: { ...east(km), accuracy: 5, at: NOW - age },
    }) as Player;
const radar = (key: number, at: number) =>
    questionSchema.parse({
        id: "radius",
        key,
        data: { ...east(0), radius: 60, unit: "kilometers", submittedAt: at },
    });

beforeEach(() => {
    questions.set([]);
    hidingRadius.set(0.5);
    hidingRadiusUnits.set("kilometers");
    mapGeoJSON.set(AREA);
});

describe("what a curse gives away", () => {
    it("is about each group of seekers with a fresh location", () => {
        const list = [
            seeker("c", 10),
            seeker("b", 0.1),
            seeker("a", 0),
            seeker("old", 20, 6 * 60_000),
            seeker("hider", 30, 0, "hider"),
        ];
        expect(groupsAt(list, NOW)).toEqual([east(0), east(10)]);
        expect(groupsAt([list[3]], NOW)).toEqual([]);
    });

    it("is left out unless it is true for every group", () => {
        const info = farInfo(8000, [east(0), east(5)]);
        expect(infoToSend(info, east(14))).toBe(info);
        expect(infoToSend(info, east(9))).toBeUndefined();
        expect(infoToSend(info, null)).toBeUndefined();
        expect(infoToSend(null, east(14))).toBeUndefined();
        const turn = sideInfo(east(0), { ...east(4), name: "Next" });
        expect(infoToSend(turn, east(1.9))).toBe(turn);
        expect(infoToSend(turn, east(2.1))).toBeUndefined();
    });

    it("names only where the seekers were and go", () => {
        const { from, to } = sideInfo(
            { ...east(0), clientId: "a", old: false } as any,
            { ...east(4), name: "Next", left: 3, detour: 9 } as any,
        ) as any;
        expect(Object.keys(from)).toEqual(["lat", "lng"]);
        expect(Object.keys(to)).toEqual(["lat", "lng", "name"]);
    });

    it("is read only from a sound record", () => {
        expect(infoOf(curse({}))).toBeNull();
        for (const info of [
            { km: 8, around: [] },
            { km: -1, around: [east(0)] },
            { km: 8, around: [{ lat: 200, lng: 6 }] },
            { from: east(0) },
            "8 km",
        ]) {
            expect(infoOf(curse({ info }))).toBeNull();
            expect(entriesOf(curse({ info }))).toEqual([]);
        }
        const shot = { ...east(0), km: 8, guessMinutes: 5, freezeMinutes: 9 };
        expect(infoOf(curse({ shot }))).toMatchObject({ km: 8, within: true });
        // Sent although it may not hold: nothing goes on the map
        const unsure = { km: 8, guessMinutes: 5, freezeMinutes: 9 };
        expect(entriesOf(curse({ shot: unsure }))).toEqual([]);
    });

    it("makes the same entries on every phone, one for each group", () => {
        const far = curse({ info: farInfo(8000, [east(0), east(10)]) });
        const entries = entriesOf(far);
        expect(entriesOf(far)).toEqual(entries);
        expect(new Set(entries.map((q) => q.key)).size).toBe(2);
        expect(entries.map((q) => q.data)).toMatchObject([
            { radius: 8, within: false, answered: true, submittedAt: NOW },
            { radius: 8, within: false, answered: true, submittedAt: NOW },
        ]);
        expect(questionTitle(entries[0])).toBe("Curse of the Landline");
        expect(
            questionTitle(
                entriesOf(
                    curse({
                        name: "Curse of Fog",
                        info: far.info,
                    }),
                )[0],
            ),
        ).toBe("Curse of Fog");
    });

    it("has no number and stands where it was played", () => {
        const [entry] = entriesOf(
            curse({ info: farInfo(8000, [east(0)]), at: 150 }),
        );
        const list = [radar(0.1, 100), entry, radar(0.2, 200)];
        const numbers = numbersOf(list);
        expect([...numbers]).toEqual([
            [0.1, 1],
            [0.2, 2],
        ]);
        const order = orderOf(
            list.map((q) => ({ key: q.key, at: (q.data as any).submittedAt })),
            numbers,
        );
        expect(list.map((q) => order.get(q.key))).toEqual([1, 1.5, 2]);
    });

    it("can be hidden and shown in the list", () => {
        const [entry] = entriesOf(curse({ info: farInfo(8000, [east(0)]) }));
        const html = renderToStaticMarkup(
            createElement(InfoCard, { question: entry }),
        );
        expect(html).toContain("Curse of the Landline");
        expect(html).toContain("Hiders more than 8 km from the pin");
    });

    it("is shown to the hiders before they send it", () => {
        vi.spyOn(Date, "now").mockReturnValue(NOW);
        const compose = (card: string) =>
            renderToStaticMarkup(
                createElement(Compose, {
                    draft: draftOf(curseCard(card)!, "medium"),
                    onBack: () => {},
                    onSent: () => {},
                    hide: () => {},
                }),
            );
        const at = (km: number) =>
            hider.set({
                ...hider.get(),
                enabled: true,
                station: { id: "s", name: "Here", ...east(km) } as any,
            });
        at(9);
        players.set([]);
        expect(compose("landline")).toContain("Tap where they are");
        expect(compose("u-turn")).toContain("Tap where they are");
        players.set([seeker("a", 0)]);
        expect(compose("landline")).toContain("What the seekers know then");
        expect(compose("u-turn")).toContain("Which station is next for them?");
        at(7);
        expect(compose("landline")).toContain("Nothing goes on their map");
        expect(compose("landline")).not.toContain("What the seekers know then");
        vi.restoreAllMocks();
    });

    it("speaks against a station by name", () => {
        expect(againstText([0])).toBe("A curse speaks against it");
        expect(againstText([0, 3])).toBe(
            "A curse and question 3 speak against it",
        );
        expect(againstText([3])).toBe("Question 3 speaks against it");
    });
});

describe("the map", () => {
    const cases: [string, Shown, object][] = [
        (() => {
            const info = farInfo(8000, [east(0), east(5)]);
            return ["far away", info, { info }] as [string, Shown, object];
        })(),
        (() => {
            const info = sideInfo(east(0), { ...east(4), name: "Next" });
            return ["a side", info, { info }] as [string, Shown, object];
        })(),
        [
            "a Long Shot",
            { km: 8, around: [east(0)], within: true },
            {
                shot: {
                    ...east(0),
                    km: 8,
                    guessMinutes: 5,
                    freezeMinutes: 9,
                },
            },
        ],
    ];

    it.each(cases)(
        "of %s keeps every zone which reaches over the edge",
        async (_, info, record) => {
            const stations = Array.from({ length: 121 }, (_, i) => {
                const at = east(-30 + i / 2 + 0.1);
                return {
                    ...turf.point([at.lng, at.lat]),
                    properties: { id: `node/${i}`, name: `${i}` },
                } as any;
            });
            loadStations.mockResolvedValue(stations);
            const list = entriesOf(curse(record));
            questions.set(list);
            const left = combineAreas(
                AREA,
                await Promise.all(
                    list.map((q) => computeQuestionArea(q, AREA, signal)),
                ),
            );
            const mask = left
                ? turf.featureCollection([holedMask(left)!])
                : BLANK_GEOJSON;
            const { circles } = await computeZones(mask, signal);
            const names = new Set(
                circles.map((x) => x.properties.properties.name),
            );
            const spots = stations.map((s) => ({
                lng: s.geometry.coordinates[0],
                lat: s.geometry.coordinates[1],
            }));
            // As the preview promised
            expect(names.size).toBe(stationsFitting(info, spots, 500));
            expect(names.size).toBeGreaterThan(0);
            expect(names.size).toBeLessThan(stations.length);
            const { out, open } = sidesOf(info);
            const gone = await findRuledOut(circles, signal);
            expect(gone.byLocation).toEqual([]);
            stations.forEach((s, i) => {
                const here = holdsFor(info, spots[i]);
                if (here) expect(names).toContain(s.properties.name);
                expect(turf.booleanPointInPolygon(s, open)).toBe(here);
                expect(turf.booleanPointInPolygon(s, out)).toBe(!here);
            });
        },
    );
});
