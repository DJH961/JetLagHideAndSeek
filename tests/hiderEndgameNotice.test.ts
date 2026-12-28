import { expect, it, vi } from "vitest";

const { notice } = vi.hoisted(() => ({ notice: vi.fn() }));

vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));
vi.mock("@/lib/share/notify", async (original) => ({
    ...(await original<typeof import("@/lib/share/notify")>()),
    showSystemNotice: notice,
}));

import { hider, INITIAL_HIDER } from "@/lib/hider";
import { followSeekers } from "@/lib/hiderController";
import { alertVibrate } from "@/lib/share/alerts";

it("tells of the endgame once, and leaves the rhythm to the alerts", () => {
    const vibrate = vi.fn();
    vi.stubGlobal("navigator", { vibrate });
    vi.stubGlobal("document", {});
    alertVibrate.set(false);
    hider.set({
        ...INITIAL_HIDER,
        enabled: true,
        station: { id: "node/1", name: "Alpha", lat: 50, lng: 8 },
    });
    // What `GameNotices.tsx` listens to for its sound
    const times: (number | undefined)[] = [];
    hider.listen((now, before) => {
        if (now.endgameToldAt !== before.endgameToldAt) {
            times.push(now.endgameToldAt);
        }
    });
    followSeekers(["a"], new Set(["a"]));
    followSeekers([], new Set(["a"]));
    followSeekers(["a"], new Set(["a"]));

    expect(times).toEqual([expect.any(Number)]);
    expect(notice).toHaveBeenCalledTimes(1);
    expect(notice).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Endgame", kind: "warning" }),
        null,
        { vibrate: false },
    );
    expect(vibrate).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
});
