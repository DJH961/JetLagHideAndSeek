/**
 * Curse of the Passenger Princess: the chosen seeker may not use the app until
 * it is over. Decided anew on that phone from the records, so that it holds
 * over a reload and ends exactly with the curse.
 */
import { computed } from "nanostores";

import { hider } from "@/lib/hider";
import { type Player, players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";

import { changeCurse } from "./curses";
import { curses, gameClock, gameNow, second } from "./ledger";
import { type Curse, isActive } from "./model";

export const PASSENGER = "passenger-princess";

/** With one seeker there is nobody to drive. */
export const canChoose = (list: Player[]) =>
    list.filter((p) => p.role === "seeker").length > 1;

/** Alone for sure: the list of a phone just opened holds only itself. */
const isAlone = (list: Player[]) =>
    list.some((p) => p.role === "hider") && !canChoose(list);

export const choosePassenger = (id: string, { clientId, name }: Player) =>
    changeCurse(id, { passenger: { clientId, name } });

/** For safety; all others are told. */
export const leavePassenger = (curse: Curse) =>
    curse.passenger &&
    changeCurse(curse.id, {
        passenger: { ...curse.passenger, leftAt: Math.round(gameNow()) },
    });

/** The curse which blocks the app on this phone. */
export const blockedBy = computed(
    [curses, gameClock, hider, room, players, second],
    (list, clock, { enabled }, session, all) => {
        if (enabled || !session || (clock && clock.foundAt !== null)) {
            return null;
        }
        const found = list.find(
            (c) =>
                c.passenger?.clientId === session.clientId &&
                !c.passenger.leftAt &&
                isActive(c, gameNow(), clock?.pauses),
        );
        return found && !isAlone(all) ? found : null;
    },
);
