/** What waits for this player in the Game tab: its frames, and its number. */
import { persistentAtom } from "@nanostores/persistent";
import { computed } from "nanostores";

import { questions } from "@/lib/context";
import { hider } from "@/lib/hider";
import { locationState, shareLocation } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";

import { checkable, checkRequest, checkResult, isPending } from "./check";
import { agreedBy, mySide, savedResult } from "./clock";
import { gameClock, penalties, replies, requests, results } from "./ledger";

/** The check result which the seekers have already looked at. */
const seenCheck = persistentAtom<string>("roomSeenCheck", "");

/** Call once the corrected answers are on the screen. */
export const seeCheck = () => {
    const result = checkResult.get();
    if (result && !hider.get().enabled) seenCheck.set(String(result.at));
};

/** Deductions and gains which this side has yet to agree to. */
const openPenalties = computed(
    [penalties, gameClock, results, hider],
    (all, clock, done, { enabled }) =>
        clock && !savedResult(clock, done)
            ? all.filter((p) => !agreedBy(p, mySide(enabled)))
            : [],
);

/** What the other side asks for. */
const openRequests = computed([requests, hider], (all, { enabled }) =>
    all.filter((r) => r.state === "open" && r.by !== mySide(enabled)),
);

/** For hiders: the seekers want all answers checked. */
const checkWanted = computed(
    [room, hider, checkRequest, checkResult, questions, replies],
    (session, { enabled }, request, result, list, sent) =>
        !!session &&
        enabled &&
        isPending(request, result) &&
        checkable(list, sent).length > 0,
);

/** For seekers: how many answers the hiders corrected, until looked at. */
const corrected = computed(
    [room, hider, checkResult, seenCheck],
    (session, { enabled }, result, seen) =>
        !session || enabled || !result || seen === String(result.at)
            ? 0
            : result.answers.filter((a) => a.status === "corrected").length,
);

const locationBlocked = computed(
    [room, hider, shareLocation, locationState],
    (session, { enabled }, share, { state }) =>
        !!session && !enabled && share && state === "blocked",
);

export const needsYou = computed(
    [openPenalties, openRequests, checkWanted, corrected, locationBlocked],
    (time, asked, check, fixed, blocked) => ({
        penalties: time,
        requests: asked,
        check,
        corrected: fixed,
        blocked,
        count: time.length + asked.length + +check + +(fixed > 0) + +blocked,
    }),
);
