/** What somebody fills in to start or join, kept while they look around. */
import { atom, computed } from "nanostores";

import { type Role, shareLocation } from "./gameRoom";
import { roomName } from "./incoming";

interface Draft {
    name?: string;
    role?: Role;
    share?: boolean;
}

const draft = atom<Draft>({});

export const roomChoice = computed(
    [draft, roomName, shareLocation],
    (typed, name, share) => ({
        name: typed.name ?? name,
        // Never preselected: a hider joining as seeker would see the drafts
        role: typed.role ?? null,
        share: typed.share ?? share,
    }),
);

export const choose = (part: Draft) => draft.set({ ...draft.get(), ...part });

/** Once it was used, so that the next room asks for the role again. */
export const forgetChoice = () => draft.set({});

/** What to fill in first before a room can start. */
export const missingChoice = ({
    name,
    role,
}: {
    name: string;
    role: Role | null;
}) => (!name.trim() ? "name" : !role ? "role" : null);
