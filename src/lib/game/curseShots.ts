/**
 * The seekers' photos for a curse, added one at a time. Each is kept on the
 * phone until it is up, also over a reload or without signal, and then goes
 * into the curse for everybody.
 */
import { hashOf } from "./curseEffects";
import { addShot } from "./curses";
import { curses } from "./ledger";
import { addPhoto, drafts, removeDraft, restoreDrafts } from "./photos";

/** The most a curse can ask for, see `curseSpecs.ts`. */
const MOST = 12;

/** Keys of questions are far below. */
export const shotKey = (curse: string) => 1_000_000 + hashOf(curse);

export const takeShot = (curse: string, file: Blob) =>
    addPhoto(shotKey(curse), file, MOST);

/** Moves what is up from the phone to the curse. */
const hand = () => {
    const all = drafts.get();
    for (const { id, liftedAt } of curses.get()) {
        const key = shotKey(id);
        for (const draft of all[key] ?? []) {
            if (!draft.ref || liftedAt !== undefined) continue;
            addShot(id, draft.ref);
            removeDraft(key, draft.id);
        }
    }
};

export const startCurseShots = () => {
    const restored = new Set<string>();
    const look = () => {
        for (const { id, liftedAt } of curses.get()) {
            if (liftedAt !== undefined || restored.has(id)) continue;
            restored.add(id);
            void restoreDrafts(shotKey(id));
        }
        hand();
    };
    look();
    const stops = [curses.listen(look), drafts.listen(hand)];
    return () => stops.forEach((stop) => stop());
};
