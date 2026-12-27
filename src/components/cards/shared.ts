import { useStore } from "@nanostores/react";

import {
    defaultUnit,
    hidingRadiusUnits,
} from "@/lib/context";
import { type Edition, edition, EDITIONS } from "@/lib/edition";
import { replyOf } from "@/lib/game/ledger";
import { hider } from "@/lib/hider";
import { sendChosen } from "@/lib/hiderController";
import { mapOverlays } from "@/lib/mapOverlays";
import { stageOf } from "@/lib/share/gameRoom";
import { manualAnswers } from "@/lib/share/manualAnswers";
import { room } from "@/lib/share/roomSession";
import { zoneRadius } from "@/lib/zoneRadius";
import type { Question } from "@/maps/schema";

/** The edition chosen, or the one matching the unit setting until then. */
export const useEdition = (): Edition => {
    const chosen = useStore(edition);
    const unit = useStore(defaultUnit);
    return chosen ?? (unit === "miles" ? "imperial" : "metric");
};

/** Unit for distances which belong to no question setting. */
export const useDisplayUnit = () => {
    const chosen = useStore(edition);
    const unit = useStore(defaultUnit);
    return chosen ? EDITIONS[chosen].defaultUnit : unit;
};

/** Whether this question's answer areas are drawn on the map right now. */
export const useOnMap = (questionKey: number) =>
    !!useStore(mapOverlays).answers?.some((x) =>
        x.id.startsWith(`${questionKey}:`),
    );

export const BUTTON =
    "inline-flex min-h-11 items-center justify-center gap-1 rounded-md border border-input bg-card px-2 text-[13px] text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";
export const BUTTON_SELECTED =
    "border-primary bg-primary font-semibold text-primary-foreground hover:bg-primary";
export const FIELD =
    "min-h-11 rounded-md border border-input bg-card px-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export const useAnswerMode = (question: Question) => {
    const inRoom = !!useStore(room);
    const isHider = useStore(hider).enabled;
    const manual = useStore(manualAnswers).includes(question.key);
    return {
        inRoom,
        /** The possible answers are shown, but tapping does nothing. */
        infoOnly:
            inRoom && !isHider && !manual && stageOf(question) !== "answered",
    };
};

/** A tap on an answer: in a room, a hider's tap sends it. */
export const chooseAnswer = (
    questionKey: number,
    answerId: string | null,
    label: string,
    pick: (key: number, answerId: string | null) => void,
) => {
    if (!room.get() || !hider.get().enabled) return pick(questionKey, answerId);
    if (answerId !== null) {
        sendChosen(questionKey, {
            answerId,
            label,
            radius: zoneRadius.get(),
            unit: hidingRadiusUnits.get(),
        });
    } else if (!replyOf(questionKey)) {
        // What was sent stays until another answer takes its place
        pick(questionKey, null);
    }
};

/** An answer shown as information rather than as a button. */
export const ANSWER_INFO =
    "border-transparent bg-muted hover:bg-muted disabled:cursor-default disabled:opacity-100";
export const TEXT_BUTTON =
    "inline-flex min-h-10 items-center self-center rounded-md px-2 text-[13px] text-muted-foreground underline underline-offset-4 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
