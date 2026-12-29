/**
 * Whether the game stands still now. In a pause nothing is asked or answered;
 * in a rest nobody plans or looks things up either.
 */
import { computed } from "nanostores";
import { toast } from "react-toastify";

import { gameClock, gameNow, second } from "./ledger";
import { pauseAt } from "./model";
import { timeText } from "./rests";

const current = () => {
    const clock = gameClock.get();
    return clock?.foundAt === null
        ? (pauseAt(clock, gameNow()) ?? null)
        : null;
};

/** What the game stands still for; null while it runs. For components. */
export const standstill = computed([gameClock, second], current);
/** Whether it is a rest. For components. */
export const resting = computed(standstill, (p) => p?.kind === "rest");

export const isResting = () => current()?.kind === "rest";

const say = (what: string) => {
    const pause = current();
    const until = pause?.to ? ` until ${timeText(pause.to)}` : "";
    toast.info(
        `${pause?.kind === "rest" ? "Rest" : "Paused"}${until}. ${what}`,
        { toastId: "standstill" },
    );
};

/** For whatever adds, changes or looks up something: true when it may not. */
export const stopForRest = () => {
    if (!isResting()) return false;
    say("Planning waits until then.");
    return true;
};

/** For asking and answering: true when it may not. */
export const stopForPause = () => {
    if (!current()) return false;
    say("Answers wait until the game goes on.");
    return true;
};
