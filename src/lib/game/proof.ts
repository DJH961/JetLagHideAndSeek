/** Photos of the Veto and Randomize cards. They never hold back the card. */
import { map } from "nanostores";

import { reply, replyOf, writeRecords } from "./ledger";
import type { Outcome, PhotoRef, Reply } from "./model";
import type { Picture } from "./photos";

/** A picture on its way up. */
export interface Upload {
    picture: Picture;
    ref: Promise<PhotoRef>;
}

/** Uploads the card did not wait for, by question; `at` is the reply's. */
export const lateProofs = map<Record<number, Upload & { at: number }>>({});

/** Only to the reply it was made for: after an undo it is not wanted. */
export const addReplyProof = (key: number, at: number, proof: PhotoRef) => {
    const old = replyOf(key);
    if (!old || old.at !== at || old.proof?.id === proof.id) return;
    writeRecords({ [`q:reply-${key}`]: { ...old, proof } }, { soon: true });
};

/** Plays the card at once; a photo still going up follows by itself. */
export const playWithProof = (
    key: number,
    outcome: Outcome,
    details: Pick<Reply, "label" | "reward">,
    proof?: PhotoRef,
    upload?: Upload,
) => {
    reply(key, outcome, { ...details, ...(proof && { proof }) });
    const at = replyOf(key)?.at;
    if (proof || !upload || at === undefined) return;
    lateProofs.setKey(key, { ...upload, at });
    upload.ref.then(
        (ref) => addReplyProof(key, at, ref),
        // The card of the question offers to try again
        () => {},
    );
};
