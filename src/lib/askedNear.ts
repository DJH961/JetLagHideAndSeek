/**
 * Where the seekers were when a question was asked, as far as this phone saw
 * it. In the endgame hiders answer from their spot, and it begins once any
 * seeker is in the zone, not only the one who asks. Never leaves the phone.
 */
import { persistentAtom } from "@nanostores/persistent";

import { questions } from "@/lib/context";
import { serverNow } from "@/lib/share/endgame";
import { LOCATION_FRESH_MS, players } from "@/lib/share/gameRoom";
import type { Question } from "@/maps/schema";

type LatLng = { lat: number; lng: number };

const MAX_KEPT = 60;
/** Later the seekers have moved on, and their places say nothing. */
const SEEN_WITHIN_MS = 60_000;

const seen = persistentAtom<Record<string, LatLng[]>>(
    "askedNear",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

const idOf = (question: Question) => {
    const { submittedAt } = question.data as { submittedAt?: number };
    return submittedAt === undefined ? null : `${question.key}:${submittedAt}`;
};

/** Empty when nothing is known about it. */
export const seekersWhenAsked = (question: Question): LatLng[] =>
    seen.get()[idOf(question) ?? ""] ?? [];

const remember = () => {
    const now = serverNow();
    const known = seen.get();
    const fresh: [string, LatLng[]][] = [];
    for (const question of questions.get()) {
        const id = idOf(question);
        if (!id || known[id]) continue;
        const { submittedAt } = question.data as { submittedAt?: number };
        if (now - submittedAt! > SEEN_WITHIN_MS) continue;
        const places = players
            .get()
            .flatMap(({ role, location }) =>
                role === "seeker" &&
                location &&
                now - location.at < LOCATION_FRESH_MS
                    ? [{ lat: location.lat, lng: location.lng }]
                    : [],
            );
        if (places.length) fresh.push([id, places]);
    }
    if (!fresh.length) return;
    seen.set(
        Object.fromEntries(
            [...Object.entries(known), ...fresh].slice(-MAX_KEPT),
        ),
    );
};

export const startAskedNear = () => {
    remember();
    return questions.listen(remember);
};
