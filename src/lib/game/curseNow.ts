/** What the seekers can do about a curse right when it arrives. */
import { canBeDone } from "./curses";
import { specOf } from "./curseSpecs";
import { gameNow } from "./ledger";
import { shotState } from "./longShot";
import type { Curse } from "./model";

/** A guess runs out; anything else can wait; null if there is nothing to do. */
export const todoNow = (
    curse: Curse,
    now = gameNow(),
): "guess" | "do" | null => {
    if (curse.shot)
        return shotState(curse, now) === "guessing" ? "guess" : null;
    if (curse.doneAt) return null;
    return canBeDone(curse) || !!specOf(curse.card).tools?.length ? "do" : null;
};
