/** What a curse costs the hiders, and the question whether they have paid. */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { computed } from "nanostores";
import { useEffect, useMemo, useState } from "react";

import {
    actionClass,
    curseClass,
    primaryClass,
} from "@/components/hider/styles";
import { Coins } from "@/components/icons";
import { Sheet } from "@/components/share/parts";
import { hidingRadiusUnits } from "@/lib/context";
import {
    AIRPORT_CARD,
    type CastCost,
    type CastFacts,
    type CostKind,
    costKind,
    OFF_STATION,
} from "@/lib/game/castCost";
import type { Spot } from "@/lib/game/cursePlace";
import {
    asks,
    gameClock,
    gameNow,
    hidesAlone,
    second,
    sizeNow,
} from "@/lib/game/ledger";
import { isBeforeRound } from "@/lib/game/model";
import { hider, hidesLocation } from "@/lib/hider";
import { players } from "@/lib/share/gameRoom";
import { cn } from "@/lib/utils";
import { zoneRadius } from "@/lib/zoneRadius";
import { airportPlaces } from "@/maps/reference";
import { loadAllStations } from "@/maps/stations";

import { CurseHead } from "./CurseHead";

/** Works like any other, but asks first; the reason stands beside the cost. */
export const warnedClass =
    "border-2 border-foreground bg-background text-foreground hover:bg-accent";

/** Locations get old by themselves; looked at now and then, not every second. */
const tick = computed(second, (at) => Math.floor(at / 10_000));

/** The places a cost is about; null until they are there, or if none are. */
const usePlaces = (
    wanted: boolean,
    load: (signal: AbortSignal) => Promise<Spot[]>,
) => {
    const [places, setPlaces] = useState<Spot[] | null>(null);
    useEffect(() => {
        if (!wanted) return;
        const controller = new AbortController();
        load(controller.signal).then(
            (found) => !controller.signal.aborted && setPlaces(found),
            // Without them the cost is just not checked
            () => {},
        );
        return () => controller.abort();
    }, [wanted]);
    return places;
};

const loadStops = async (signal: AbortSignal): Promise<Spot[]> =>
    (await loadAllStations(signal)).flatMap((place) =>
        (place.stops ?? [place]).map(({ geometry }) => ({
            lat: geometry.coordinates[1],
            lng: geometry.coordinates[0],
        })),
    );

/** All that `castCost` has to know about these cards. */
export const useCastFacts = (cards: (string | undefined)[]): CastFacts => {
    const size = useStore(sizeNow);
    const me = useStore(hider);
    const hidden = useStore(hidesLocation);
    const list = useStore(players);
    const all = useStore(asks);
    const clock = useStore(gameClock);
    const factor = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const now = useStore(tick);
    const stations = usePlaces(
        cards.some((card) => card && card in OFF_STATION),
        loadStops,
    );
    // Only if the phone has them, as for the questions about airports
    const airports = usePlaces(cards.includes(AIRPORT_CARD), (signal) =>
        airportPlaces({ signal, cachedOnly: true }),
    );
    return useMemo(() => {
        const last = all.at(-1);
        return {
            size,
            now: gameNow(),
            me,
            hidden,
            players: list,
            lastAsk: last && !isBeforeRound(last, clock) ? last.at : null,
            radius: turf.convertLength(factor, unit, "meters"),
            stations,
            airports,
        };
    }, [
        size,
        me,
        hidden,
        list,
        all,
        clock,
        factor,
        unit,
        now,
        stations,
        airports,
    ]);
};

/** Above the cost, then the question before sending and the yes to it. */
const WORDS: Record<CostKind, { box: string; ask: string; yes: string }> = {
    discard: {
        box: "Casting cost, you pay",
        ask: "Have you discarded?",
        yes: "Yes, discarded",
    },
    deed: {
        box: "Casting cost, you do",
        ask: "Did you do this?",
        yes: "Yes, done",
    },
    condition: {
        box: "Only allowed if",
        ask: "Is this so right now?",
        yes: "Yes, it is",
    },
    effect: {
        box: "Good to know, this follows",
        ask: "Are you aware of this?",
        yes: "Yes, I know",
    },
};

/** In a box of its own, so that nobody takes it for a task of the seekers. */
export const CostBox = ({ cost }: { cost: CastCost }) => {
    const unmet = cost.status === "unmet";
    return (
        <section
            aria-label="Casting cost"
            className={cn(
                "flex flex-col gap-0.5 break-words rounded-md border-2 px-3 py-2",
                unmet
                    ? "border-dashed border-muted-foreground bg-muted text-muted-foreground"
                    : "border-foreground",
            )}
        >
            <h3 className="flex items-center gap-1.5 text-[13px] font-semibold">
                <Coins aria-hidden className="size-4 shrink-0" />
                {WORDS[costKind(cost)].box}
            </h3>
            <p className="text-[17px] font-bold leading-snug">{cost.text}</p>
            {/* Always there, so that it is read out when it changes */}
            <p role="status" className="text-[15px] empty:hidden">
                {unmet && `Not met: ${cost.reason}`}
            </p>
        </section>
    );
};

/** The second tap of a double tap on Send is no answer. */
const TOO_SOON_MS = 400;

export const CastConfirm = ({
    cost,
    warning,
    paying,
    disabled,
    onBack,
    onSend,
}: {
    cost?: CastCost | null;
    /** What else is against it. */
    warning?: string;
    /** Cards of the deck in the app which go with it, by name. */
    paying?: string[];
    disabled: boolean;
    onBack: () => void;
    onSend: () => void;
}) => {
    const alone = useStore(hidesAlone);
    const unmet = cost?.status === "unmet";
    const words = WORDS[cost ? costKind(cost) : "deed"];
    const title = warning
        ? alone
            ? "Play it like this?"
            : "Send it like this?"
        : unmet
          ? "Cost not met"
          : paying
            ? paying.length === 1
                ? "Pay with this card?"
                : "Pay with these cards?"
            : words.ask;
    const [opened] = useState(() => performance.now());
    const [before] = useState(() => document.activeElement);
    const unlessTooSoon = (act: () => void) => () => {
        if (performance.now() - opened >= TOO_SOON_MS) act();
    };
    // With a keyboard one goes on where one was
    useEffect(
        () => () => {
            if (before instanceof HTMLElement) before.focus();
        },
        [before],
    );
    return (
        <Sheet label={title} onDismiss={unlessTooSoon(onBack)}>
            <CurseHead title={title} />
            {warning && <p className="text-[15px]">{warning}</p>}
            {paying ? (
                <p className="text-[17px] font-semibold">
                    {paying.join(", ") || "Your hand is empty, so it is free."}
                </p>
            ) : (
                cost && <CostBox cost={cost} />
            )}
            {(unmet || warning) && !alone && (
                <p className="text-[15px]">
                    The seekers see that you were warned, but not why.
                </p>
            )}
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:select-none [&>button]:px-2">
                <button
                    type="button"
                    className={actionClass}
                    onClick={unlessTooSoon(onBack)}
                >
                    Back
                </button>
                <button
                    type="button"
                    className={unmet || warning ? primaryClass : curseClass}
                    disabled={disabled}
                    onClick={unlessTooSoon(onSend)}
                >
                    {unmet || warning
                        ? alone
                            ? "Play anyway"
                            : "Send anyway"
                        : paying
                          ? alone
                              ? "Pay and play"
                              : "Pay and send"
                          : words.yes}
                </button>
            </div>
        </Sheet>
    );
};
