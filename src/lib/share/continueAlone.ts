/**
 * Leaving the room and playing on: the running game comes along to this phone.
 * A file of its own, as `roomSession` can't import the ledger.
 */
import { records, writeRecords } from "@/lib/game/ledger";
import { hider } from "@/lib/hider";

import { gameRecordsFor, leaveRoom } from "./roomSession";

export const continueAlone = () => {
    const kept = gameRecordsFor(hider.get().enabled ? "hider" : "seeker");
    leaveRoom();
    // What this phone had from before gives way; earlier results stay
    const old = Object.keys(records.get()).filter(
        (key) => !key.startsWith("q:result-"),
    );
    writeRecords({
        ...Object.fromEntries(old.map((key) => [key, null])),
        ...kept,
    });
};
