/** Changes to the game area, stations and settings which both sides agree on. */
import { writeRecords } from "./ledger";
import type { SetupChange } from "./model";

/** Puts an agreed change into effect on this phone; the room spreads it. */
export const applySetup = ({ records }: SetupChange) => {
    if (records) writeRecords(records, { soon: true });
};
