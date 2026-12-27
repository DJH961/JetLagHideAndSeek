import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { ArrowLeft, ClipboardPaste, Plus, X } from "lucide-react";
import { atom } from "nanostores";
import React from "react";
import { createPortal } from "react-dom";
import { toast } from "react-toastify";

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { focusedQuestion, panel } from "@/lib/appearance";
import { addQuestion, leafletMapContext } from "@/lib/context";
import {
    type Distance,
    EDITIONS,
    formatDistance,
    tentacleDistance,
} from "@/lib/edition";
import { hider } from "@/lib/hider";
import { QUESTION_LABELS } from "@/lib/questionStyle";
import { LOCATION_FRESH_MS } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { currentFix } from "@/lib/share/seekerLocation";
import { defaultZoneLevel } from "@/maps/luxembourg";
import type { APILocations, Question } from "@/maps/schema";

import { type CategoryKind, rememberCategory } from "./cards/categories";
import { CategoryGrid } from "./cards/CategoryGrid";
import { BUTTON, BUTTON_SELECTED, useEdition } from "./cards/shared";
import { coveredHeight, TOP_INSET } from "./map/view";
import { headerSlot } from "./PanelSheet";
import { TypeIcon } from "./TypeIcon";

const TYPES: Question["id"][] = [
    "radius",
    "thermometer",
    "tentacles",
    "matching",
    "measuring",
];

/** Seekers ask from where they are, so a room's live location comes first. */
const ownLocation = () => {
    const fix = room.get() && !hider.get().enabled ? currentFix() : null;
    return fix && Date.now() - fix.at < LOCATION_FRESH_MS
        ? { lat: fix.lat, lng: fix.lng }
        : null;
};

/** My live location, else the middle of the part of the map one can see. */
const startingPoint = () => {
    const own = ownLocation();
    if (own) return own;
    const map = leafletMapContext.get();
    if (!map) {
        toast.error("The map is not ready yet. Try again in a moment.");
        return null;
    }
    const { x, y } = map.getSize();
    const { lat, lng } = map
        .containerPointToLatLng([
            x / 2,
            (TOP_INSET + y - coveredHeight(map)) / 2,
        ])
        .wrap();
    return { lat, lng };
};

/** Data of a new question of a category, at the starting point. */
const categoryData = (
    kind: CategoryKind,
    value: string,
    reach: Distance,
    centre: { lat: number; lng: number },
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
                      adminLevel: defaultZoneLevel(centre.lat, centre.lng, 3),
                  },
              }
            : value === "admin-measure"
              ? {
                    cat: {
                        adminLevel: defaultZoneLevel(centre.lat, centre.lng, 4),
                    },
                }
              : {}),
        ...(value === "same-length-station" && { lengthComparison: "same" }),
        ...(value === "custom-points" && { geo: [] }),
        ...(value === "custom-measure" && {
            geo: { type: "FeatureCollection", features: [] },
        }),
    };
};

const added = (key: number) => {
    focusedQuestion.set(null);
    focusedQuestion.set(key);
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

/** Pick a type, then its category or distance. */
export const AddQuestionPicker = ({ onClose }: { onClose: () => void }) => {
    const [type, setType] = React.useState<Question["id"] | null>(null);
    const chosen = useEdition();
    const top = React.useRef<HTMLDivElement>(null);

    // Each step starts at its top, wherever the one before was scrolled to
    React.useEffect(() => {
        top.current?.scrollIntoView({ block: "start" });
    }, [type]);

    const add = (id: Question["id"], data: Record<string, unknown>) => {
        added(addQuestion({ id, data } as any));
        onClose();
    };

    const addDistance = (distance: Distance) => {
        const centre = startingPoint();
        if (!centre) return;
        if (type === "radius") {
            add("radius", {
                ...centre,
                radius: distance.value,
                unit: distance.unit,
            });
            return;
        }
        const [lngB, latB] = turf.destination(
            [centre.lng, centre.lat],
            distance.value,
            90,
            { units: distance.unit },
        ).geometry.coordinates;
        add("thermometer", {
            latA: centre.lat,
            lngA: centre.lng,
            latB,
            lngB,
        });
    };

    return (
        <div ref={top} className="flex flex-col gap-2 text-foreground">
            <div className="sticky top-0 z-10 flex items-center gap-2 bg-background py-2">
                {type && (
                    <button
                        type="button"
                        className={BUTTON}
                        onClick={() => setType(null)}
                    >
                        <ArrowLeft aria-hidden className="size-4" />
                        Back
                    </button>
                )}
                <h2 className="min-w-0 flex-1 text-[15px] font-semibold">
                    {type ? QUESTION_LABELS[type] : "Add question"}
                </h2>
                <button
                    type="button"
                    aria-label="Close"
                    className={BUTTON}
                    onClick={onClose}
                >
                    <X aria-hidden className="size-4" />
                </button>
            </div>

            {!type && (
                <div className="grid grid-cols-2 gap-1">
                    {TYPES.map((id) => (
                        <button
                            key={id}
                            type="button"
                            className={`${BUTTON} min-h-16 flex-col text-[15px] font-semibold`}
                            onClick={() => setType(id)}
                        >
                            <TypeIcon type={id} />
                            {QUESTION_LABELS[id]}
                        </button>
                    ))}
                    <button
                        type="button"
                        className={`${BUTTON} min-h-16 flex-col`}
                        onClick={async () => {
                            if (await pasteQuestion()) onClose();
                        }}
                    >
                        <ClipboardPaste aria-hidden className="size-7" />
                        Paste question
                    </button>
                </div>
            )}

            {(type === "radius" || type === "thermometer") && (
                <>
                    <p className="text-[13px] text-muted-foreground">
                        {type === "radius"
                            ? `Radius around ${ownLocation() ? "your location" : "the middle of the map"}`
                            : `Distance travelled, starting at ${ownLocation() ? "your location" : "the middle of the map"}`}
                    </p>
                    <div className="grid grid-cols-3 gap-1">
                        {EDITIONS[chosen][
                            type === "radius" ? "radar" : "thermometer"
                        ].map((distance) => (
                            <button
                                key={distance.value + distance.unit}
                                type="button"
                                className={`${BUTTON} tabular-nums`}
                                onClick={() => addDistance(distance)}
                            >
                                {formatDistance(distance)}
                            </button>
                        ))}
                    </div>
                </>
            )}

            {(type === "tentacles" ||
                type === "matching" ||
                type === "measuring") && (
                <CategoryGrid
                    kind={type}
                    onPick={(value) => {
                        const centre = startingPoint();
                        if (!centre) return;
                        rememberCategory(type, value);
                        add(
                            type,
                            categoryData(
                                type,
                                value,
                                tentacleDistance(
                                    chosen,
                                    value as APILocations | "custom",
                                ),
                                centre,
                            ),
                        );
                    }}
                />
            )}
        </div>
    );
};

/** Whether the question list shows the picker. */
export const adding = atom(false);

/** The big button, for a list which has no question yet. */
export const AddQuestionButton = () => {
    const open = useStore(adding);
    const inRoom = !!useStore(room);
    const isHider = useStore(hider).enabled;
    if (open || (inRoom && isHider)) return null;
    return (
        <div className="px-2">
            <button
                type="button"
                className={`${BUTTON} ${BUTTON_SELECTED} w-full text-[15px]`}
                onClick={() => adding.set(true)}
            >
                <Plus aria-hidden className="size-5" />
                Add question
            </button>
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
    // Questions are the seekers' to ask
    if (inRoom && isHider) return null;
    return (
        <>
            {slot &&
                shown &&
                !open &&
                createPortal(
                    <button
                        data-no-drag
                        data-tutorial-id="add-question"
                        type="button"
                        aria-label="Add question"
                        onClick={() => adding.set(true)}
                        className={`${BUTTON} ${BUTTON_SELECTED} min-h-10 text-[15px]`}
                    >
                        <Plus aria-hidden className="size-4" />
                        Add
                    </button>,
                    slot,
                )}
            {open && (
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
