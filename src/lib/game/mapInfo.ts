/**
 * Curses that give away map information: what the seekers can tell from being
 * allowed to be cursed. It goes on their map as an entry without a number,
 * which nobody asked. A record holds only where the seekers were and what the
 * card says about it, never anything about the hiders.
 */
import * as turf from "@turf/turf";
import { z } from "zod";

import { questions } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import {
    LOCATION_FRESH_MS,
    type Player,
    stageOf,
} from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import type { Area } from "@/maps/engine";
import { type Question, questionSchema } from "@/maps/schema";

import { hashOf } from "./curseEffects";
import { metres, type Spot } from "./cursePlace";
import { records, writeRecords } from "./ledger";
import type { Curse, MapInfo, Place } from "./model";
import { ruledOutBy, stationsLeft, TOGETHER_M } from "./travelAgent";

/** As in a record, or the circle of a Long Shot, which they are inside. */
export type Shown = MapInfo | { km: number; around: Spot[]; within: true };

const spot = z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
});
const infoSchema = z.union([
    z.object({
        km: z.number().positive().max(1000),
        around: z.array(spot).min(1).max(20),
    }),
    z.object({ from: spot, to: spot.extend({ name: z.string().max(100) }) }),
]);

/** About a metre, as every phone has to draw the same. */
const short = ({ lat, lng }: Spot): Spot => ({
    lat: +lat.toFixed(5),
    lng: +lng.toFixed(5),
});

export const farInfo = (metresAway: number, around: Spot[]): MapInfo => ({
    km: metresAway / 1000,
    around: around.map(short),
});

export const sideInfo = (from: Spot, to: Place): MapInfo => ({
    from: short(from),
    to: { ...short(to), name: to.name.slice(0, 60) },
});

/** One place for each group of seekers, from fresh locations only. */
export const groupsAt = (list: Player[], now: number): Spot[] => {
    const found: Spot[] = [];
    for (const { role, location } of [...list].sort((a, b) =>
        a.clientId < b.clientId ? -1 : 1,
    )) {
        if (
            role === "seeker" &&
            location &&
            now - location.at < LOCATION_FRESH_MS &&
            found.every((g) => metres(g, location) > TOGETHER_M)
        ) {
            found.push({ lat: location.lat, lng: location.lng });
        }
    }
    return found;
};

/** Whether it holds for hiders at `me`. */
export const holdsFor = (info: Shown, me: Spot) =>
    "to" in info
        ? metres(me, info.to) > metres(me, info.from)
        : info.around.every((at) =>
              "within" in info
                  ? metres(me, at) <= info.km * 1000
                  : metres(me, at) >= info.km * 1000,
          );

/**
 * What may go along with a curse. Nothing if the card was played although it
 * was not allowed, or if that is unknown: it would mislead the seekers.
 */
export const infoToSend = (
    info: MapInfo | null | undefined,
    me: Spot | null | undefined,
): MapInfo | undefined =>
    info && me && holdsFor(info, me) ? info : undefined;

/** Stations of which part of the zone still fits. */
export const stationsFitting = (
    info: Shown,
    stations: Spot[],
    /** Of the hiding zone, in metres. */
    radius: number,
) => {
    if ("to" in info) {
        return stationsLeft(stations, info.from, info.to, radius);
    }
    const reach = info.km * 1000;
    return stations.filter((s) =>
        info.around.every((at) =>
            "within" in info
                ? metres(s, at) < reach + radius
                : metres(s, at) > reach - radius,
        ),
    ).length;
};

/** Both sides of it, as far as the map goes. */
export const sidesOf = (info: Shown): { out: Area; open: Area } => {
    if ("to" in info) {
        return {
            out: ruledOutBy(info.from, info.to),
            open: ruledOutBy(info.to, info.from),
        };
    }
    const circles = info.around.map((at) =>
        turf.circle([at.lng, at.lat], info.km, {
            units: "kilometers",
            steps: 96,
        }),
    );
    const near: Area =
        circles.length > 1
            ? turf.union(turf.featureCollection(circles))!
            : circles[0];
    const [west, south, east, north] = turf.bbox(near);
    const more = 1.5;
    const rest = turf.difference(
        turf.featureCollection<Area["geometry"]>([
            turf.bboxPolygon([
                west - more,
                south - more,
                east + more,
                north + more,
            ]),
            near,
        ]),
    )!;
    return "within" in info
        ? { out: rest, open: near }
        : { out: near, open: rest };
};

/** What a played curse says; null for most, and for one which is unusable. */
export const infoOf = (curse: Curse): Shown | null => {
    if (curse.shot) {
        const { lat, lng, km } = curse.shot;
        const found = infoSchema.safeParse({ km, around: [{ lat, lng }] });
        return found.success && "km" in found.data
            ? { ...found.data, within: true }
            : null;
    }
    const found = infoSchema.safeParse(curse.info);
    return found.success ? found.data : null;
};

/** The same on every phone, so that each entry is there once. */
export const infoKey = (id: string, nth = 0) =>
    1 + hashOf(`circle-${id}${nth ? `-${nth}` : ""}`) / 2 ** 32;

/** The entries of a curse, the same to the last field on every phone. */
export const entriesOf = (curse: Curse): Question[] => {
    const info = infoOf(curse);
    if (!info) return [];
    const common = {
        answered: true,
        submittedAt: curse.at,
        curse: curse.id,
        curseName: curse.name,
        drag: false,
        collapsed: true,
    };
    if ("to" in info) {
        return [
            questionSchema.parse({
                id: "thermometer",
                key: infoKey(curse.id),
                data: {
                    ...common,
                    latA: info.from.lat,
                    lngA: info.from.lng,
                    latB: info.to.lat,
                    lngB: info.to.lng,
                    warmer: false,
                    cursePlace: info.to.name,
                    colorA: "black",
                    colorB: "grey",
                },
            }),
        ];
    }
    return info.around.map(({ lat, lng }, i) =>
        questionSchema.parse({
            id: "radius",
            key: infoKey(curse.id, i),
            data: {
                ...common,
                lat,
                lng,
                radius: info.km,
                unit: "kilometers",
                within: "within" in info,
                color: "black",
            },
        }),
    );
};

/** For seekers: puts on the map what a curse gives away. */
export const drawInfo = (curse: Curse) => {
    const list = questions.get();
    const fresh = entriesOf(curse).filter(
        (entry) => !list.some((q) => q.key === entry.key),
    );
    if (fresh.length) questions.set([...list, ...fresh]);
};

const curseIdOf = (question: Question) =>
    (question.data as { curse?: string }).curse;

/** Taken back for sure, and not just unknown to this phone so far. */
const isGone = (id: string) => {
    const session = room.get();
    if (!session) return !records.get()[`q:curse-${id}`];
    const record = session.state.records[`q:curse-${id}`];
    return !!record && record.value === null;
};

/** For seekers: a curse which was taken back takes its entries along. */
export const dropGone = () => {
    const list = questions.get();
    const left = list.filter((q) => {
        const id = curseIdOf(q);
        return !id || stageOf(q) === "draft" || !isGone(id);
    });
    if (left.length !== list.length) questions.set(left);
};

/** For hiders: as if it had never been played. */
export const takeBack = (id: string) => {
    const added = Object.keys(records.get()).filter((key) =>
        key.startsWith(`q:penalty-curse-${id}-`),
    );
    writeRecords(
        Object.fromEntries(
            [`q:curse-${id}`, ...added].map((key) => [key, null]),
        ),
        { soon: true },
    );
};

/** What an entry says, for the list; null for a question. */
export const infoText = (question: Question, hiding: boolean) => {
    const data = question.data as Record<string, any>;
    if (!data.curse) return null;
    const who = hiding ? "You are" : "Hiders";
    if (question.id === "thermometer") {
        return `${who} nearer to where ${hiding ? "they" : "you"} were than to ${data.cursePlace ?? "the place"}`;
    }
    const reach = formatDistance({ value: data.radius, unit: data.unit });
    return data.within
        ? `${who} within ${reach} of the pin`
        : `${who} more than ${reach} from the pin`;
};
