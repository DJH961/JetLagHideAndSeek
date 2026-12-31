import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import {
    ArrowLeft,
    Camera,
    ClipboardPaste,
    ListChecks,
    Plus,
    X,
} from "lucide-react";
import { atom } from "nanostores";
import React from "react";
import { createPortal } from "react-dom";
import { toast } from "react-toastify";

import { PlayingCards } from "@/components/game/CardCount";
import { OpenQuestions } from "@/components/game/OpenQuestions";
import { PhotoGalleryButton } from "@/components/photo/PhotoGallery";
import { PhotoPicker } from "@/components/photo/PhotoPicker";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { focusedQuestion, panel } from "@/lib/appearance";
import { defaultZoneLevel } from "@/lib/areas";
import { addQuestion, leafletMapContext } from "@/lib/context";
import {
    type Distance,
    type Edition,
    edition,
    EDITIONS,
    formatDistance,
} from "@/lib/edition";
import {
    catalog,
    type Entry,
    entryProblem,
    openFirst,
    problemOf,
    type QuestionState,
    stateOf,
    stateText,
    useAsked,
    withAsked,
} from "@/lib/game/catalog";
import {
    blockedNow,
    enterAsked,
    gameClock,
    gameNow,
    hold,
    houseRules,
    second,
    sizeNow,
    solo,
} from "@/lib/game/ledger";
import { stopForRest } from "@/lib/game/resting";
import {
    askTypes,
    cardLine,
    cardsOf,
    degreeStep,
    freeDistance,
    hasWeather,
    lengthStart,
    measure,
    tentacleDistance,
} from "@/lib/game/rules";
import { handPlace, noGps } from "@/lib/gps";
import { hider } from "@/lib/hider";
import { QUESTION_LABELS } from "@/lib/questionStyle";
import { LOCATION_FRESH_MS } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { currentFix } from "@/lib/share/seekerLocation";
import { refreshWeather } from "@/lib/weather";
import { hasNature, preloadNature } from "@/maps/nature";
import type { Question, TentacleKind, Units } from "@/maps/schema";

import { type CategoryKind, rememberCategory } from "./cards/categories";
import { CategoryGrid, ConfirmAgain } from "./cards/CategoryGrid";
import { NumberInput } from "./cards/NumberInput";
import { RulesIcon } from "./cards/RulesIcon";
import { BUTTON, BUTTON_SELECTED, FIELD, useEdition } from "./cards/shared";
import { MetricGrid } from "./cards/weather";
import { coveredHeight, TOP_INSET } from "./map/view";
import { headerSlot } from "./PanelSheet";
import { TypeIcon } from "./TypeIcon";

/** Seekers ask from where they are, so a room's live location comes first. */
const ownLocation = () => {
    if (noGps.get() && !hider.get().enabled) return handPlace.get();
    const fix = room.get() && !hider.get().enabled ? currentFix() : null;
    return fix && Date.now() - fix.at < LOCATION_FRESH_MS
        ? { lat: fix.lat, lng: fix.lng }
        : null;
};

/** My live location, else the middle of the part of the map one can see. */
export const seekersPoint = () => {
    const own = ownLocation();
    if (own) return own;
    const map = leafletMapContext.get();
    if (!map) return undefined;
    const { x, y } = map.getSize();
    const { lat, lng } = map
        .containerPointToLatLng([
            x / 2,
            (TOP_INSET + y - coveredHeight(map)) / 2,
        ])
        .wrap();
    return { lat, lng };
};

const startingPoint = () => {
    const point = seekersPoint();
    if (!point) {
        toast.error("The map is not ready yet. Try again in a moment.");
    }
    return point;
};

/** Data of a new question of a category, at the starting point. */
const categoryData = (
    kind: CategoryKind,
    value: string,
    reach: Distance,
    centre: { lat: number; lng: number },
    level?: number,
) => {
    if (kind === "tentacles") {
        return {
            ...centre,
            locationType: value,
            radius: reach.value,
            unit: reach.unit,
            ...(value === "custom" && { places: [] }),
        };
    }
    return {
        ...centre,
        type: value,
        ...(value === "zone" || value === "letter-zone"
            ? {
                  cat: {
                      adminLevel:
                          level ?? defaultZoneLevel(centre.lat, centre.lng, 3),
                  },
              }
            : value === "admin-measure"
              ? {
                    cat: {
                        adminLevel:
                            level ??
                            defaultZoneLevel(centre.lat, centre.lng, 4),
                    },
                }
              : {}),
        ...degreeStep(value, sizeNow.get()),
        ...lengthStart(value!, houseRules.get()),
        ...(value === "custom-points" && { geo: [] }),
        ...(value === "custom-measure" && {
            geo: { type: "FeatureCollection", features: [] },
        }),
    };
};

const added = (key: number) => {
    enterAsked(key);
    focusedQuestion.set(null);
    focusedQuestion.set(key);
};

/**
 * Creates a draft of a question of the book at the seekers' position; photo
 * questions have none. False when the map is not ready.
 */
export const startEntry = (entry: Entry, key?: number) => {
    const { type, value, level, distance } = entry;
    if (type === "photo") return false;
    const centre = startingPoint();
    if (!centre) return false;
    const add = (data: Record<string, unknown>) =>
        added(addQuestion({ id: type, data, ...(key && { key }) } as any));

    if (type === "radius") {
        add({ ...centre, radius: distance!.value, unit: distance!.unit });
    } else if (type === "thermometer") {
        const [lngB, latB] = turf.destination(
            [centre.lng, centre.lat],
            distance!.value,
            90,
            { units: distance!.unit },
        ).geometry.coordinates;
        add({ latA: centre.lat, lngA: centre.lng, latB, lngB, distance });
    } else if (type === "weather") {
        add({ ...centre, metric: value });
    } else {
        rememberCategory(type, value!);
        const reach = tentacleDistance(
            edition.get() ?? "metric",
            value as TentacleKind | "custom",
            sizeNow.get(),
            houseRules.get(),
        );
        add(categoryData(type, value!, reach, centre, level));
    }
    return true;
};

const pasteQuestion = async () => {
    try {
        const parsed = JSON.parse(await navigator.clipboard.readText());
        added(
            addQuestion(
                parsed && typeof parsed === "object" && !Array.isArray(parsed)
                    ? { ...parsed, key: Math.random() }
                    : parsed,
            ),
        );
        return true;
    } catch {
        toast.error(
            "No question found in the clipboard. Copy a question first.",
        );
        return false;
    }
};

type View = Question["id"] | "photo" | "left" | null;

const TITLES = { ...QUESTION_LABELS, photo: "Photo", left: "What is left" };

const TYPE_BUTTON = `${BUTTON} min-h-20 flex-col py-1 text-center`;

/** A distance typed by the seekers, ready to be added. */
const OwnDistance = ({
    type,
    value,
    edition,
    blocked,
    onChange,
    onAdd,
}: {
    type: "radius" | "thermometer";
    value: Distance;
    edition: Edition;
    blocked: boolean;
    onChange: (value: Distance) => void;
    onAdd: () => void;
}) => {
    const problem = !(value.value > 0)
        ? "Type a distance"
        : blocked
          ? "Vetoed"
          : problemOf(type, value, edition);
    return (
        <div className="flex flex-col gap-1">
            <div className="flex gap-1">
                <NumberInput
                    autoFocus
                    aria-label="Own distance, number"
                    className={`${FIELD} min-w-0 flex-1`}
                    value={value.value}
                    min={0}
                    onChange={(next) => onChange({ ...value, value: next })}
                />
                <select
                    aria-label="Own distance, unit"
                    className={FIELD}
                    value={value.unit}
                    onChange={(e) =>
                        onChange({ ...value, unit: e.target.value as Units })
                    }
                >
                    <option value="meters">m</option>
                    <option value="kilometers">km</option>
                    <option value="miles">mi</option>
                </select>
                <button
                    type="button"
                    className={`${BUTTON} ${BUTTON_SELECTED}`}
                    disabled={!!problem}
                    onClick={onAdd}
                >
                    Add
                </button>
            </div>
            {problem && <p className="text-[13px] font-semibold">{problem}</p>}
        </div>
    );
};

/** Pick a type, then its category or distance. */
export const AddQuestionPicker = ({ onClose }: { onClose: () => void }) => {
    const [view, setView] = React.useState<View>(() => startView.get());
    const chosen = useEdition();
    const size = useStore(sizeNow);
    const game = useAsked();
    const rules = useStore(houseRules);
    const [own, setOwn] = React.useState(false);
    const [typed, setTyped] = React.useState<Distance | null>(null);
    const top = React.useRef<HTMLDivElement>(null);
    const [again, setAgain] = React.useState<{
        entry: Entry;
        state: QuestionState;
    } | null>(null);

    React.useEffect(() => {
        startView.set(null);
    }, []);

    // While there is a connection, for the questions to come
    const weather = hasWeather(rules);
    const nature = hasNature(rules);
    React.useEffect(() => {
        if (weather) void refreshWeather();
        if (nature) void preloadNature(rules);
    }, [weather, nature]);

    // Each step starts at its top, wherever the one before was scrolled to
    React.useEffect(() => {
        top.current?.scrollIntoView({ block: "start" });
    }, [view]);

    // A hider asks for absent seekers; a photo they can just send
    const inRoom = !!useStore(room);
    const hiding = useStore(hider).enabled;
    const forHider = inRoom && hiding;
    const start = (entry: Entry) => {
        if (stopForRest()) return;
        if (entry.type === "photo") {
            if (!forHider) setView("photo");
        } else if (startEntry(entry)) onClose();
    };

    const distances =
        view === "radius" || view === "thermometer"
            ? openFirst(
                  withAsked(
                      catalog(chosen, size, undefined, undefined, rules),
                      game.asks,
                  ).filter((x) => x.type === view),
                  (x) => stateOf(x.subject, game),
              )
            : [];
    const free =
        (view === "radius" || view === "thermometer") &&
        freeDistance(view, rules);
    const typedDistance = typed ?? {
        value: 1,
        unit: EDITIONS[chosen].defaultUnit,
    };
    const types = askTypes(size, rules).filter(
        (id) => id !== "photo" || !forHider,
    );
    const double = rules.xNo;

    return (
        <div ref={top} className="flex flex-col gap-2 text-foreground">
            <div className="sticky top-0 z-10 flex items-center gap-2 bg-background py-2">
                {view && (
                    <button
                        type="button"
                        className={BUTTON}
                        onClick={() => {
                            setOwn(false);
                            setView(null);
                        }}
                    >
                        <ArrowLeft aria-hidden className="size-4" />
                        Back
                    </button>
                )}
                <h2 className="min-w-0 flex-1 text-[15px] font-semibold">
                    {view ? TITLES[view] : "Add question"}
                </h2>
                {view && view !== "left" && <RulesIcon section={view} />}
                <button
                    type="button"
                    aria-label="Close"
                    className={BUTTON}
                    onClick={onClose}
                >
                    <X aria-hidden className="size-4" />
                </button>
            </div>

            {!view && (
                <div className="grid grid-cols-2 gap-1">
                    {types.map((id) => (
                        <button
                            key={id}
                            type="button"
                            className={TYPE_BUTTON}
                            onClick={() => setView(id)}
                        >
                            {id === "photo" ? (
                                <Camera aria-hidden className="size-7" />
                            ) : (
                                <TypeIcon type={id} />
                            )}
                            <span className="text-[15px] font-semibold">
                                {TITLES[id]}
                            </span>
                            <span className="sr-only">
                                {cardLine(id, double)}
                            </span>
                            <span className="-my-2 scale-[0.75]">
                                <PlayingCards
                                    cards={{ ...cardsOf(id, double), times: 1 }}
                                />
                            </span>
                        </button>
                    ))}
                    <button
                        type="button"
                        className={TYPE_BUTTON}
                        onClick={async () => {
                            if (await pasteQuestion()) onClose();
                        }}
                    >
                        <ClipboardPaste aria-hidden className="size-7" />
                        Paste question
                    </button>
                    <button
                        type="button"
                        // Beside the one before, unless that pair is full
                        className={
                            types.length % 2
                                ? `${BUTTON} col-span-2`
                                : TYPE_BUTTON
                        }
                        onClick={() => setView("left")}
                    >
                        <ListChecks
                            aria-hidden
                            className={types.length % 2 ? "size-4" : "size-7"}
                        />
                        What is left
                    </button>
                </div>
            )}

            {view && view !== "left" && (
                <p className="text-[13px] text-muted-foreground">
                    {cardLine(view, double)}
                </p>
            )}

            {(view === "radius" || view === "thermometer") && (
                <>
                    <p className="text-[13px] text-muted-foreground">
                        {view === "radius"
                            ? `Radius around ${ownLocation() ? "your location" : "the middle of the map"}`
                            : `Distance travelled, starting at ${ownLocation() ? "your location" : "the middle of the map"}`}
                    </p>
                    <div className="grid grid-cols-3 gap-1">
                        {distances.map((entry) => {
                            const state = stateOf(entry.subject, game);
                            const problem = entryProblem(entry, chosen);
                            const note = problem ?? stateText(state);
                            return (
                                <button
                                    key={entry.subject}
                                    type="button"
                                    disabled={state.blocked || !!problem}
                                    className={`${BUTTON} flex-col tabular-nums ${note ? "border-dashed bg-muted text-muted-foreground" : ""}`}
                                    onClick={() =>
                                        note
                                            ? setAgain({ entry, state })
                                            : start(entry)
                                    }
                                >
                                    {formatDistance(entry.distance!)}
                                    {note && (
                                        <span className="leading-tight">
                                            {note}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                        {free && (
                            <button
                                type="button"
                                aria-expanded={own}
                                className={BUTTON}
                                onClick={() => setOwn(!own)}
                            >
                                {view === "radius"
                                    ? "Own radar"
                                    : "Own distance"}
                            </button>
                        )}
                    </div>
                    {free && own && (
                        <OwnDistance
                            type={view}
                            value={typedDistance}
                            edition={chosen}
                            blocked={
                                stateOf(
                                    `${view}:${measure(typedDistance)}`,
                                    game,
                                ).blocked
                            }
                            onChange={setTyped}
                            onAdd={() => {
                                const entry: Entry = {
                                    type: view,
                                    distance: typedDistance,
                                    subject: `${view}:${measure(typedDistance)}`,
                                    label: "",
                                    name: "",
                                };
                                const state = stateOf(entry.subject, game);
                                if (stateText(state)) {
                                    setAgain({ entry, state });
                                } else start(entry);
                            }}
                        />
                    )}
                </>
            )}

            {(view === "tentacles" ||
                view === "matching" ||
                view === "measuring") && (
                <CategoryGrid
                    kind={view}
                    at={seekersPoint()}
                    onPick={(value, level) => {
                        const centre = startingPoint();
                        if (!centre) return;
                        rememberCategory(view, value);
                        const reach = tentacleDistance(
                            chosen,
                            value as TentacleKind | "custom",
                            size,
                            rules,
                        );
                        added(
                            addQuestion({
                                id: view,
                                data: categoryData(
                                    view,
                                    value,
                                    reach,
                                    centre,
                                    level,
                                ),
                            } as any),
                        );
                        onClose();
                    }}
                />
            )}

            {view === "weather" && (
                <MetricGrid
                    onPick={(entry) => {
                        if (startEntry(entry)) onClose();
                    }}
                />
            )}

            {view === "photo" && <PhotoPicker onClose={onClose} />}

            {view === "left" && (
                <OpenQuestions
                    at={seekersPoint()}
                    onStart={start}
                    onOwn={(type) => {
                        setOwn(true);
                        setView(type);
                    }}
                />
            )}

            <ConfirmAgain
                state={again?.state ?? null}
                onClose={() => setAgain(null)}
                onConfirm={() => start(again!.entry)}
            />
        </div>
    );
};

/** Whether the question list shows the picker. */
export const adding = atom(false);
/** Where the picker opens. */
const startView = atom<View>(null);

/** The main button on top of the question list, and the overview below it. */
export const AddQuestionButton = () => {
    const open = useStore(adding);
    const inRoom = !!useStore(room);
    const isHider = useStore(hider).enabled;
    const now = useStore(second) || gameNow();
    useStore(gameClock);
    useStore(hold);
    const cursed = blockedNow(now)?.why === "hold";
    const forSeekers = useStore(solo)?.absent === "seekers";
    if (open || (inRoom && isHider && !forSeekers)) return null;
    const show = (view: View) => {
        if (stopForRest()) return;
        startView.set(view);
        adding.set(true);
    };
    return (
        <div className="flex gap-1 px-2 py-1">
            <button
                type="button"
                className={`${BUTTON} ${BUTTON_SELECTED} min-h-[52px] flex-1 text-base`}
                onClick={() => show(null)}
            >
                <Plus aria-hidden className="size-5 shrink-0" />
                <span className="flex flex-col text-left leading-tight">
                    New question
                    {cursed && (
                        <span className="text-[13px] font-normal">
                            Asking is blocked, you can prepare one
                        </span>
                    )}
                </span>
            </button>
            <button
                type="button"
                className={`${BUTTON} shrink-0 flex-col gap-0.5 px-2 text-[13px]`}
                onClick={() => show("left")}
            >
                <ListChecks aria-hidden className="size-4" />
                What is left
            </button>
            {(inRoom || isHider) && <PhotoGalleryButton />}
        </div>
    );
};

/** The header button of the question list, and the picker it opens instead. */
export const AddQuestion = () => {
    const open = useStore(adding);
    const slot = useStore(headerSlot);
    const shown = useStore(panel) === "questions";
    const inRoom = !!useStore(room);
    const isHider = useStore(hider).enabled;
    // Questions are the seekers' to ask, unless they can't use the app
    const forSeekers = useStore(solo)?.absent === "seekers";
    const asking = !(inRoom && isHider) || forSeekers;
    return (
        <>
            {slot &&
                shown &&
                !(open && asking) &&
                createPortal(
                    <div className="flex gap-1">
                        <RulesIcon section="asking" />
                        {asking && (
                            <button
                                data-no-drag
                                data-tutorial-id="add-question"
                                type="button"
                                aria-label="Add question"
                                onClick={() =>
                                    stopForRest() || adding.set(true)
                                }
                                className={`${BUTTON} min-h-11 text-[15px]`}
                            >
                                <Plus aria-hidden className="size-4" />
                                Add
                            </button>
                        )}
                    </div>,
                    slot,
                )}
            {open && asking && (
                <div className="px-2 pb-2">
                    <AddQuestionPicker onClose={() => adding.set(false)} />
                </div>
            )}
        </>
    );
};

export const AddQuestionDialog = ({
    children,
}: {
    children: React.ReactNode;
}) => {
    const [open, setOpen] = React.useState(false);

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>{children}</DialogTrigger>
            <DialogContent className="max-h-[90svh] overflow-y-auto">
                <DialogTitle className="sr-only">Add question</DialogTitle>
                <DialogDescription className="sr-only">
                    Choose the type of question to add.
                </DialogDescription>
                <AddQuestionPicker onClose={() => setOpen(false)} />
            </DialogContent>
        </Dialog>
    );
};
