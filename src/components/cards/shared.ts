import { useStore } from "@nanostores/react";

import { defaultUnit, hidingRadiusUnits } from "@/lib/context";
import { type Edition, edition, EDITIONS } from "@/lib/edition";
import {
    gameClock,
    hidesAlone,
    replyOf,
    sentReplies,
    solo,
} from "@/lib/game/ledger";
import { hider } from "@/lib/hider";
import { sendChosen } from "@/lib/hiderController";
import { mapOverlays } from "@/lib/mapOverlays";
import { stageOf } from "@/lib/share/gameRoom";
import {
    answerUse,
    manualAnswers,
    offerAnswer,
    triedAnswers,
} from "@/lib/share/manualAnswers";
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
    useStore(manualAnswers);
    useStore(solo);
    useStore(sentReplies);
    const tried = useStore(triedAnswers)[question.key];
    const use = answerUse(question);
    return {
        inRoom,
        use,
        /** The possible answers are shown, but tapping does nothing. */
        infoOnly: use === "none",
        /** A hider's draft for absent seekers, which has no answers yet. */
        unasked: inRoom && isHider && stageOf(question) === "draft",
        /** Whether this answer is being tried on a draft. */
        isMarked: (id: string) => use === "try" && tried === id,
    };
};

/** Where a hider's tap on an answer gives it, and cards for it. */
const givesAnswer = () =>
    hider.get().enabled &&
    (!!room.get() || (hidesAlone.get() && !!gameClock.get()));

/** A tried answer: chosen, but not on the question. */
export const ANSWER_MARKED = "border-dashed border-primary font-semibold";

/** A tap on an answer: in a game, a hider's tap sends it. */
export const chooseAnswer = (
    questionKey: number,
    answerId: string | null,
    label: string,
    pick: (key: number, answerId: string | null) => void,
) => {
    if (!givesAnswer()) {
        offerAnswer(questionKey, answerId, label, pick);
        return;
    }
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
