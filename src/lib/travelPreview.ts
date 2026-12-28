/**
 * Thermometers under way on the map. Seekers see their plan, and faintly what
 * it would be if they stopped now. Hiders see how far the seekers got and a
 * first draft of the two sides, worked out on their own phone; it cannot be
 * answered and nothing of it is sent.
 */
import { map } from "nanostores";

import { endOfTravel } from "@/components/cards/travel";
import { aimOf, isParked, metersBetween, type Place } from "@/lib/aim";
import { ANSWER_OPACITY, reachOf } from "@/lib/answerPreviews";
import { colorblindMode } from "@/lib/appearance";
import { hidingRadiusUnits, mapGeoJSON, questions } from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { gameClock, travels } from "@/lib/game/ledger";
import type { Travel } from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { mapOverlays, type Overlay, type OverlayArea } from "@/lib/mapOverlays";
import { clockTick, serverNow } from "@/lib/share/endgame";
import {
    LOCATION_FRESH_MS,
    locationState,
    type Player,
    players,
    stageOf,
} from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { zoneRadius } from "@/lib/zoneRadius";
import { type PossibleAnswer, possibleAnswers } from "@/maps/answers";
import type { MapArea } from "@/maps/engine";
import { determineHiderAnswer } from "@/maps/hiderAnswer";
import { type Question, questionSchema } from "@/maps/schema";

export interface TravelNews {
    /** The seeker who travels. */
    who?: string;
    /** "410 m of 500 m"; absent while nobody shares a location. */
    walked?: string;
    /** Where this hider would be if the seekers stopped now. */
    side?: "warmer" | "colder";
}

/** For the hiders' own screen, by the key of the question. */
export const travelNews = map<Record<number, TravelNews>>({});

/**
 * Who of the seekers travels: the one who sent the start, else the nearest to
 * it. Only with a location which is still current.
 */
export const travellerOf = (
    { from }: Travel,
    sender: string | undefined,
    list: Player[],
    now: number,
) => {
    const seekers = list.flatMap(({ role, clientId, name, location }) =>
        role === "seeker" && location && now - location.at < LOCATION_FRESH_MS
            ? [{ clientId, name: name || "Seeker", at: location }]
            : [],
    );
    return (
        seekers.find((x) => x.clientId === sender) ??
        seekers.sort(
            (a, b) => metersBetween(from, a.at) - metersBetween(from, b.at),
        )[0] ??
        null
    );
};

export const walkedText = ({ from, distance }: Travel, to: Place) =>
    `${formatDistance({ value: metersBetween(from, to), unit: "meters" })} of ${formatDistance(distance)}`;

/** Closer to the start there is no direction yet. */
const NO_WAY_M = 15;

const reach = (from: Place, to: Place) =>
    reachOf(metersBetween(from, to) / 1000);

/** About ten metres, as a location is no better and moves all the time. */
const settled = ({ lat, lng }: Place): Place => ({
    lat: Number(lat.toFixed(4)),
    lng: Number(lng.toFixed(4)),
});

/** Both sides, as `answerPreviews.ts` draws them; a preview is lighter. */
const sideAreas = (
    key: number,
    sides: PossibleAnswer[],
    colorblind: boolean,
    preview = false,
): Overlay[] =>
    sides.flatMap(({ id, area, color, label }): OverlayArea[] =>
        area
            ? [
                  {
                      type: "area",
                      id: `${key}:${id}`,
                      area,
                      fill: color,
                      fillOpacity: ANSWER_OPACITY / (preview ? 2 : 1),
                      stroke: color,
                      dashed: preview,
                      label: preview ? `Preview: ${label}` : label,
                      pattern:
                          colorblind && id === "colder"
                              ? "diagonal"
                              : undefined,
                  },
              ]
            : [],
    );

/** What seekers see of their own thermometer until they send the end. */
export const seekerOverlays = (
    travel: Travel,
    question: Question & { id: "thermometer" },
    /** Of the plan. */
    sides: PossibleAnswer[] = [],
    colorblind = false,
): Overlay[] => {
    const { key, from } = travel;
    const { data } = question;
    // An end set by hand is drawn like any other thermometer
    if (!isParked(data)) return [];
    const overlays: Overlay[] = [];
    const aim = aimOf(data);
    if (aim) {
        overlays.push(
            ...sideAreas(key, sides, colorblind),
            {
                type: "split",
                id: `${key}:plan`,
                from,
                to: aim,
                // The areas have their own edge
                reach: sides.length ? 0 : reach(from, aim),
                way: true,
            },
            {
                type: "point",
                id: `${key}:aim`,
                kind: "place",
                ...aim,
                label: "Aim",
                side: aim.lng < from.lng ? "left" : "right",
                permanent: true,
            },
        );
    }
    const end = endOfTravel(data);
    if (end.live && metersBetween(from, end) >= NO_WAY_M) {
        const now = settled(end);
        overlays.push({
            type: "split",
            id: `${key}:now`,
            from,
            to: now,
            // Short, so that the plan stays the main thing
            reach: (metersBetween(from, now) / 1000) * 0.6,
            way: true,
            label: `Now ${formatDistance({ value: metersBetween(from, end), unit: "meters" })}`,
            faint: true,
        });
    }
    return overlays;
};

/** As if the seekers stopped here; never put among the questions. */
const draftAt = (key: number, from: Place, to: Place) =>
    questionSchema.parse({
        id: "thermometer",
        key,
        data: {
            latA: from.lat,
            lngA: from.lng,
            latB: to.lat,
            lngB: to.lng,
            colorA: "blue",
            colorB: "red",
            answered: false,
        },
    });

export const hiderOverlays = (
    travel: Travel,
    at: Place | null,
    sides: PossibleAnswer[],
    colorblind: boolean,
): Overlay[] => {
    const { key, from } = travel;
    const overlays: Overlay[] = [
        {
            type: "point",
            id: `${key}:start`,
            kind: "place",
            ...from,
            label: at ? "Start" : "Start, no location shared",
            // Away from the way, which is written on
            side: at && at.lng > from.lng ? "left" : "right",
            permanent: true,
        },
    ];
    if (!at) return overlays;
    overlays.unshift(...sideAreas(key, sides, colorblind, true));
    const way = metersBetween(from, at) >= NO_WAY_M;
    if (way) {
        const to = settled(at);
        overlays.push({
            type: "split",
            id: `${key}:now`,
            from,
            to,
            reach: sides.length ? 0 : reach(from, to),
            way: true,
            label: walkedText(travel, at),
        });
    }
    return overlays;
};

/** Returns the function which stops it again. */
export const startTravelPreview = () => {
    /** The sides last worked out, by question, for where the seekers were. */
    const sides = new Map<
        number,
        { spot: string; answers: PossibleAnswer[] }
    >();
    let request: AbortController | null = null;

    const setOverlays = (overlays: Overlay[]) => {
        if (overlays.length || mapOverlays.get().travel) {
            mapOverlays.setKey(
                "travel",
                overlays.length ? overlays : undefined,
            );
        }
    };

    const findSides = async (
        key: number,
        from: Place,
        to: Place,
        signal: AbortSignal,
    ) => {
        const mapData = mapGeoJSON.get() as MapArea | null;
        const spot = JSON.stringify([from, to]);
        if (!mapData || sides.get(key)?.spot === spot) return;
        try {
            const question = draftAt(key, from, to);
            const answers = await possibleAnswers(question, mapData, signal);
            if (!signal.aborted) sides.set(key, { spot, answers });
        } catch (error) {
            if (!signal.aborted) console.log(error);
        }
    };

    const update = async () => {
        request?.abort();
        const controller = new AbortController();
        request = controller;
        const { signal } = controller;
        const state = hider.get();
        const session = room.get();
        const over = gameClock.get()?.foundAt != null;
        const running = session && !over ? travels.get() : [];
        const known = (key: number) =>
            questions.get().find((q) => q.key === key);

        if (!state.enabled) {
            travelNews.set({});
            const mine = running.flatMap((travel) => {
                const question = known(travel.key);
                return question?.id === "thermometer" &&
                    !question.data.hidden &&
                    stageOf(question) === "draft"
                    ? [{ travel, question }]
                    : [];
            });
            for (const key of [...sides.keys()]) {
                if (!mine.some((x) => x.travel.key === key)) sides.delete(key);
            }
            const draw = () =>
                setOverlays(
                    mine.flatMap(({ travel, question }) =>
                        seekerOverlays(
                            travel,
                            question,
                            sides.get(travel.key)?.answers,
                            colorblindMode.get(),
                        ),
                    ),
                );
            draw();
            for (const { travel, question } of mine) {
                const aim = isParked(question.data) && aimOf(question.data);
                if (!aim) continue;
                await findSides(travel.key, travel.from, aim, signal);
                if (signal.aborted) return;
                draw();
            }
            return;
        }

        const news: Record<number, TravelNews> = {};
        const shown = running
            .filter((t) => !known(t.key) || stageOf(known(t.key)!) === "draft")
            .map((travel) => ({
                travel,
                who: travellerOf(
                    travel,
                    session?.state.records[`q:travel-${travel.key}`]?.clientId,
                    players.get(),
                    serverNow(),
                ),
            }));
        const draw = () =>
            setOverlays(
                shown.flatMap(({ travel, who }) =>
                    hiderOverlays(
                        travel,
                        who?.at ?? null,
                        sides.get(travel.key)?.answers ?? [],
                        colorblindMode.get(),
                    ),
                ),
            );
        for (const key of [...sides.keys()]) {
            if (!shown.some((x) => x.travel.key === key && x.who)) {
                sides.delete(key);
            }
        }
        for (const { travel, who } of shown) {
            if (!who) continue;
            news[travel.key] = {
                who: who.name,
                walked: walkedText(travel, who.at),
                side: travelNews.get()[travel.key]?.side,
            };
        }
        travelNews.set(news);
        draw();

        for (const { travel, who } of shown) {
            const { key, from } = travel;
            if (!who || metersBetween(from, who.at) < NO_WAY_M) continue;
            const to = settled(who.at);
            const question = draftAt(key, from, to);
            try {
                const answer = await determineHiderAnswer(
                    question,
                    state,
                    zoneRadius.get(),
                    hidingRadiusUnits.get(),
                    signal,
                );
                if (signal.aborted) return;
                travelNews.setKey(key, {
                    ...news[key],
                    side:
                        answer.status === "ok"
                            ? (answer.answerId as TravelNews["side"])
                            : undefined,
                });
                await findSides(key, from, to, signal);
                if (signal.aborted) return;
                draw();
            } catch (error) {
                if (signal.aborted) return;
                console.log(error);
            }
        }
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
        clearTimeout(timer);
        timer = setTimeout(update, 50);
    };
    const stops = [
        travels,
        players,
        questions,
        hider,
        room,
        gameClock,
        locationState,
        clockTick,
        colorblindMode,
        mapGeoJSON,
    ].map((store) =>
        (store as { listen: (run: () => void) => () => void }).listen(schedule),
    );
    schedule();
    return () => {
        clearTimeout(timer);
        request?.abort();
        stops.forEach((stop) => stop());
        mapOverlays.setKey("travel", undefined);
        travelNews.set({});
    };
};
