import { describe, expect, it, vi } from "vitest";

import type { HouseRules } from "@/lib/game/model";
import {
    AWAY_MS,
    levelNeeded,
    olderPlayers,
    updateLine,
} from "@/lib/share/appLevel";
import { APP_LEVEL, type Player } from "@/lib/share/gameRoom";
import { buildPresence, parsePresence } from "@/lib/share/seekerLocation";

vi.mock("@/maps/api", () => ({}));

const now = 1_700_000_000_000;
const player = (name: string, app?: number, more: Partial<Player> = {}) =>
    ({
        clientId: name,
        name,
        role: "hider",
        seenAt: now,
        isMe: false,
        app,
        ...more,
    }) as Player;
const me = player("Me", APP_LEVEL, { isMe: true });
const usual: HouseRules = { veto: "again" };
const weather: HouseRules = { ...usual, picks: { "weather:wind": true } };

describe("an older app in the room", () => {
    it("is one which does not tell its number", () => {
        const mine = buildPresence("Ann", false, false, null, 0);
        expect(parsePresence(mine).app).toBe(APP_LEVEL);
        expect(parsePresence({ name: "Ben", role: "hider" }).app).toBe(0);
        expect(parsePresence("Cleo").app).toBe(0);
        // Not readable, so nothing is known
        expect(parsePresence(null).app).toBeUndefined();
        expect(olderPlayers([me, player("", undefined)], now)).toEqual([]);
    });

    it("matters once the rules have new questions", () => {
        expect(levelNeeded(usual)).toBe(0);
        expect(levelNeeded(weather)).toBe(1);
        expect(levelNeeded({ ...usual, noTimer: true })).toBe(APP_LEVEL);
        expect(levelNeeded({ ...usual, picks: { "matching:sea": true } })).toBe(
            1,
        );
        expect(
            levelNeeded({ ...usual, picks: { "matching:park": false } }),
        ).toBe(0);
        const all = [me, player("Ann", 0), player("Ben", APP_LEVEL)];
        expect(olderPlayers(all, now).map((p) => p.name)).toEqual(["Ann"]);
        expect(updateLine(all, usual, now)).toBeNull();
        expect(updateLine(all, weather, now)).toBe(
            "Ann needs to update the app",
        );
        expect(updateLine([me], weather, now)).toBeNull();
    });

    it("counts while offline for a moment, not once they left", () => {
        const seen = (ago: number) => [
            me,
            player("Ann", 0, { seenAt: now - ago }),
        ];
        expect(olderPlayers(seen(10 * 60_000), now)).toHaveLength(1);
        expect(olderPlayers(seen(AWAY_MS), now)).toEqual([]);
        expect(updateLine(seen(AWAY_MS), weather, now)).toBeNull();
        // Nor does a newer one who left make me the older one
        const gone = player("Ben", APP_LEVEL + 1, { seenAt: now - AWAY_MS });
        expect(olderPlayers([me, gone], now)).toEqual([]);
    });

    it("can be my own", () => {
        const all = [me, player("Ann", APP_LEVEL + 1), player("Ben", 0)];
        expect(updateLine(all, usual, now)).toBe("You need to update the app");
        expect(olderPlayers(all, now)).toHaveLength(2);
    });

    it("is one line in a large room", () => {
        const all = [me, ...[..."ABCDE"].map((name) => player(name, 0))];
        expect(updateLine(all.slice(0, 3), weather, now)).toBe(
            "A and B need to update the app",
        );
        expect(updateLine(all, weather, now)).toBe(
            "A, B and 3 more need to update the app",
        );
    });
});
