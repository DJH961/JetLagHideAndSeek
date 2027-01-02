/** Players whose app is too old for what is played; never stops anything. */
import type { HouseRules } from "@/lib/game/model";
import { isNewQuestion, regionOn } from "@/lib/game/rules";
import { teamText } from "@/lib/team";

import { APP_LEVEL, type Player } from "./gameRoom";

/** Not heard of for so long: probably no longer playing. */
export const AWAY_MS = 60 * 60_000;

export const levelNeeded = (rules: HouseRules) => {
    if (rules.noTimer) return 3;
    if (
        regionOn(rules) ||
        rules.lateResume === false ||
        rules.queueGap === false ||
        Object.keys(rules.picks ?? {}).some((x) =>
            /^tentacles:|:custom|:\d+$|^(radius|thermometer)$/.test(x),
        )
    ) {
        return 2;
    }
    return Object.entries(rules.picks ?? {}).some(
        ([subject, on]) => on && isNewQuestion(subject),
    )
        ? 1
        : 0;
};

/** Those behind the newest app in the room. An unknown level is no reason. */
export const olderPlayers = (all: readonly Player[], now: number) => {
    const here = all.filter((p) => p.isMe || now - p.seenAt < AWAY_MS);
    const newest = Math.max(APP_LEVEL, ...here.map((p) => p.app ?? 0));
    return here.filter((p) => p.app !== undefined && p.app < newest);
};

/**
 * For the Game tab: myself whenever another one is newer, as only that app
 * knows what I miss; the others once the rules have what they miss.
 */
export const updateLine = (
    all: readonly Player[],
    rules: HouseRules,
    now: number,
) => {
    const older = olderPlayers(all, now);
    if (older.some((p) => p.isMe)) return "You need to update the app";
    const names = older
        .filter((p) => p.app! < levelNeeded(rules))
        .map((p) => p.name || "A player");
    if (!names.length) return null;
    return `${teamText(names)} ${names.length > 1 ? "need" : "needs"} to update the app`;
};
