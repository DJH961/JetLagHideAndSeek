/**
 * For hiders: which country, canton, commune or city quarter a question is
 * about, and which one they are in, by name and on the map. Shown whatever the
 * earlier answers left of it. Only on this phone, as it tells where they are.
 */
import * as turf from "@turf/turf";
import { atom, computed, map } from "nanostores";

import { focusedQuestion } from "@/lib/appearance";
import { hidingRadiusUnits, questions } from "@/lib/context";
import { hider } from "@/lib/hider";
import { mapOverlays, type Overlay } from "@/lib/mapOverlays";
import { stageOf, visibleTo } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { zoneRadius } from "@/lib/zoneRadius";
import { findAdminBoundary } from "@/maps/api";
import type { Area } from "@/maps/engine";
import { determineBasis } from "@/maps/hiderAnswer";
import { inLuxembourg, zoneNoun } from "@/maps/luxembourg";
import {
    luxembourgBorders,
    luxembourgZonesByLetter,
} from "@/maps/luxembourgZones";
import type { Question } from "@/maps/schema";

type LatLng = { lat: number; lng: number };

export interface Division {
    /** "Canton Luxembourg", "Luxembourg" for the country. */
    name: string;
    area: Area;
}

export interface Divisions {
    theirs: Division | null;
    /** Null without a place, or outside all zones of this level. */
    own: Division | null;
    /** Whether the own place is known at all. */
    placed: boolean;
    /** The other zones with the same first letter, when that is asked. */
    alike: Division[];
    /** All borders of the level, when the distance to them is asked. */
    borders: Area | null;
}

export const isDivisionQuestion = ({ data }: Question) =>
    ["zone", "letter-zone", "admin-measure"].includes(
        (data as { type?: string }).type ?? "",
    );

const levelOf = (question: Question) =>
    (question.data as any).cat?.adminLevel ?? 4;

const named = (zone: any, at: LatLng, level: number): Division => {
    const name: string =
        zone.properties?.["name:en"] ?? zone.properties?.name ?? "Unnamed zone";
    const noun = zoneNoun(at.lat, at.lng, level);
    const plain =
        level === 2 ||
        !inLuxembourg(at.lat, at.lng) ||
        name.toLowerCase().includes(noun);
    return {
        name: plain ? name : `${noun[0].toUpperCase()}${noun.slice(1)} ${name}`,
        area: zone,
    };
};

export const findDivisions = async (
    question: Question,
    here: LatLng | null,
    signal?: AbortSignal,
): Promise<Divisions> => {
    const data = question.data as any;
    const level = levelOf(question);
    const at = async (point: LatLng) => {
        const zone = await findAdminBoundary(point.lat, point.lng, level, {
            signal,
        });
        return zone ? named(zone, point, level) : null;
    };
    const pin = { lat: data.lat, lng: data.lng };
    const inside = inLuxembourg(pin.lat, pin.lng);
    const theirs = await at(pin);
    const letter = (theirs?.area.properties as any)?.name?.[0];
    return {
        theirs,
        own: here && (await at(here)),
        placed: !!here,
        alike:
            data.type === "letter-zone" && inside && letter
                ? (await luxembourgZonesByLetter(level, letter))
                      .filter((zone) => zone.id !== (theirs!.area as any).id)
                      .map((zone) => named(zone, pin, level))
                : [],
        borders:
            data.type === "admin-measure" && inside
                ? // Leaflet draws lines just as well
                  ((await luxembourgBorders(level)) as any)
                : null,
    };
};

export const THEIRS = "#C2570C";
export const OWN = "#1E88E5";

const same = (a: Division | null, b: Division | null) =>
    !!a &&
    !!b &&
    a.name === b.name &&
    turf.booleanEqual(
        turf.bboxPolygon(turf.bbox(a.area)),
        turf.bboxPolygon(turf.bbox(b.area)),
    );

export const divisionOverlays = (found: Divisions): Overlay[] => {
    const { theirs, own, alike, borders } = found;
    const together = same(theirs, own);
    const overlays: Overlay[] = [];
    const outline = (
        id: string,
        area: Area,
        color: string,
        rest: Partial<Extract<Overlay, { type: "area" }>> = {},
    ) =>
        overlays.push({
            type: "area",
            id,
            area,
            fill: color,
            fillOpacity: 0,
            stroke: color,
            dashed: false,
            ...rest,
        });
    if (borders) outline("borders", borders, THEIRS, { dashed: true });
    alike.forEach((zone, i) => {
        outline(`alike:${i}`, zone.area, THEIRS, {
            fillOpacity: 0.08,
            dashed: true,
            label: zone.name,
        });
    });
    if (own && !together) {
        outline("own", own.area, OWN, {
            fillOpacity: 0.12,
            strong: true,
            label: `You: ${own.name}`,
            short: "You",
        });
    }
    if (theirs) {
        outline("theirs", theirs.area, THEIRS, {
            fillOpacity: 0.12,
            strong: true,
            label: `${together ? "You and seekers" : "Seekers"}: ${theirs.name}`,
            short: together ? "All" : "Seekers",
        });
    }
    return overlays;
};

/** By question key; "failed" when a map server could not be reached. */
export const divisions = map<Record<number, Divisions | "failed">>({});

/** The question whose zones are on the map: the one looked at, else the last. */
const onMap = computed([questions, focusedQuestion], (list, focused) => {
    const asked = list.filter(
        (q) =>
            !q.data.hidden &&
            isDivisionQuestion(q) &&
            visibleTo("hider", q) &&
            !(room.get() && stageOf(q) === "draft"),
    );
    if (focused !== null && list.some((q) => q.key === focused)) {
        return asked.find((q) => q.key === focused)?.key ?? null;
    }
    const last = asked.at(-1);
    return last &&
        (last.key === list.at(-1)?.key || stageOf(last) !== "answered")
        ? last.key
        : null;
});

/** Questions whose zones were taken off the map. */
const closed = atom<number[]>([]);

/** What is on the map of a hider now. */
export const shownDivisions = computed(
    [onMap, divisions, hider, closed],
    (key, all, { enabled }, off) => {
        const found = key === null || off.includes(key) ? null : all[key];
        return enabled && found && found !== "failed"
            ? { key: key!, ...found }
            : null;
    },
);

export const closeDivisions = (key: number) =>
    closed.set([...closed.get(), key]);

/** Keeps the names and the map up to date on the phone of a hider. */
export const startDivisions = () => {
    const known = new Map<
        number,
        { input: string; controller: AbortController }
    >();

    const draw = () => {
        const found = shownDivisions.get();
        const shown = found ? divisionOverlays(found) : undefined;
        if (shown || mapOverlays.get().divisions) {
            mapOverlays.setKey("divisions", shown);
        }
    };

    const sync = () => {
        const state = hider.get();
        const wanted = new Set<number>();
        for (const question of state.enabled ? questions.get() : []) {
            if (!isDivisionQuestion(question)) continue;
            if (!visibleTo("hider", question)) continue;
            const { key } = question;
            const { lat, lng, type } = question.data as any;
            wanted.add(key);
            const basis = determineBasis(
                question,
                state,
                zoneRadius.get(),
                hidingRadiusUnits.get(),
            );
            const place = basis === "spot" ? state.spot : state.station;
            const here = place && { lat: place.lat, lng: place.lng };
            const input = JSON.stringify([
                type,
                lat,
                lng,
                levelOf(question),
                here && [here.lat.toFixed(4), here.lng.toFixed(4)],
            ]);
            if (known.get(key)?.input === input) continue;
            known.get(key)?.controller.abort();
            const controller = new AbortController();
            known.set(key, { input, controller });
            findDivisions(question, here, controller.signal).then(
                (found) => {
                    if (!controller.signal.aborted)
                        divisions.setKey(key, found);
                },
                () => {
                    if (controller.signal.aborted) return;
                    known.delete(key);
                    divisions.setKey(key, "failed");
                },
            );
        }
        for (const [key, { controller }] of known) {
            if (wanted.has(key)) continue;
            controller.abort();
            known.delete(key);
            divisions.setKey(key, undefined as never);
        }
        draw();
    };

    const stops = [
        ...[questions, hider, zoneRadius, hidingRadiusUnits].map((store) =>
            (store as { listen: (run: () => void) => () => void }).listen(sync),
        ),
        shownDivisions.listen(draw),
        // Looking at its card brings them back
        focusedQuestion.listen((key) => {
            if (key !== null && closed.get().includes(key)) {
                closed.set(closed.get().filter((x) => x !== key));
            }
        }),
    ];
    sync();
    return () => {
        stops.forEach((stop) => stop());
        known.forEach(({ controller }) => controller.abort());
        divisions.set({});
        mapOverlays.setKey("divisions", undefined);
    };
};
