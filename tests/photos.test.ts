import { beforeEach, describe, expect, it, vi } from "vitest";

import { START, zoomAt } from "@/components/photo/zoom";
import { ruleSections, searchSections } from "@/components/rulebook/sections";
import type { GameSize } from "@/lib/edition";
import {
    PHOTO_RULES,
    photosInPlay,
    photoSubject,
    requestText,
    ruleOfSubject,
} from "@/lib/game/photoRules";
import {
    addDraft,
    drafts,
    fitSize,
    halvingSteps,
    loadPhoto,
    MAX_BYTES,
    MAX_PHOTOS,
    retryUploads,
    shrinkToLimit,
} from "@/lib/game/photos";
import { createSnapshot, loadSnapshot } from "@/lib/share/api";
import {
    encryptJson,
    fromBase64Url,
    generateKey,
    toBase64Url,
} from "@/lib/share/crypto";

vi.mock("@/lib/share/api", () => ({
    createSnapshot: vi.fn(),
    loadSnapshot: vi.fn(),
}));

describe("photo questions of the house", () => {
    const own = { id: "own-1", name: "A cat", must: "Awake" };

    it("adds questions of larger games and own ones", () => {
        const names = photosInPlay("small", {
            picked: { water: true, tree: false },
            custom: [own],
        }).map((r) => r.id);
        expect(names[0]).toBe("own-1");
        expect(names).toContain("water");
        expect(names).not.toContain("tree");
        expect(names).toHaveLength(7);
    });

    it("can switch an own one off, and still finds it", () => {
        const photos = { picked: { "own-1": false }, custom: [own] };
        expect(photosInPlay("large", photos).map((r) => r.id)).not.toContain(
            "own-1",
        );
        expect(ruleOfSubject("photo:own-1", photos)?.must).toEqual(["Awake"]);
        expect(ruleOfSubject("photo:own-1")).toBeUndefined();
    });
});

describe("the photo questions", () => {
    it("come in the sizes of the rulebook", () => {
        const count = (size: GameSize) => photosInPlay(size).length;
        expect([count("small"), count("medium"), count("large")]).toEqual([
            6, 14, 18,
        ]);
    });

    it("have unique ids which are their subjects", () => {
        expect(new Set(PHOTO_RULES.map((r) => r.id)).size).toBe(18);
        for (const rule of PHOTO_RULES) {
            expect(photoSubject(rule.id)).toBe(`photo:${rule.id}`);
            expect(ruleOfSubject(photoSubject(rule.id))).toBe(rule);
        }
    });

    it("name every condition in the request", () => {
        const text = requestText(PHOTO_RULES[0], 10);
        for (const item of PHOTO_RULES[0].must) expect(text).toContain(item);
        expect(text).toContain("10 minutes");
    });
});

describe("making pictures small", () => {
    /** A JPEG whose size grows with pixels and quality. */
    const fake = (bytesPerPixel: number) => {
        const tried: [number, number][] = [];
        const close = vi.fn();
        const scale = vi.fn((w: number, h: number) => ({
            encode: async (q: number) => {
                tried.push([w, q]);
                return { size: w * h * q * bytesPerPixel } as Blob;
            },
            close,
        }));
        return { scale, tried, close };
    };

    it("limits the long side and never enlarges", () => {
        expect(fitSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
        expect(fitSize(3000, 4000)).toEqual({ width: 1200, height: 1600 });
        expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
    });

    it("halves until the target is within twice", () => {
        const steps = halvingSteps(
            { width: 8000, height: 6000 },
            { width: 1600, height: 1200 },
        );
        expect(steps.map((s) => s.width)).toEqual([4000, 2000, 1600]);
        // No canvas larger than a phone can draw
        const huge = halvingSteps(
            { width: 12000, height: 9000 },
            { width: 1600, height: 1200 },
        );
        expect(huge.map((s) => s.width)).toEqual([3000, 1600]);
        expect(
            halvingSteps(
                { width: 800, height: 600 },
                { width: 800, height: 600 },
            ),
        ).toEqual([{ width: 800, height: 600 }]);
    });

    it("steps the size down before going below quality 0.6", async () => {
        const { scale, tried, close } = fake(0.6);
        const made = await shrinkToLimit(8000, 6000, scale);
        expect(made.blob.size).toBeLessThanOrEqual(MAX_BYTES);
        expect(made.width).toBe(1280);
        expect(tried.every(([, q]) => q > 0.6)).toBe(true);
        // Drawn once per size, and every canvas freed
        expect(scale.mock.calls.map(([w]) => w)).toEqual([1600, 1280]);
        expect(close).toHaveBeenCalledTimes(2);
    });

    it("tries a small picture only at its own size", async () => {
        const { scale, tried } = fake(5);
        const made = await shrinkToLimit(600, 400, scale);
        expect(made.width).toBe(600);
        expect(scale).toHaveBeenCalledTimes(1);
        expect(tried.map(([, q]) => q)).toEqual([0.85, 0.75, 0.65, 0.55, 0.45]);
    });

    it("gives up rather than send something too large", async () => {
        const { scale, close } = fake(20);
        await expect(shrinkToLimit(4000, 3000, scale)).rejects.toThrow();
        expect(close).toHaveBeenCalledTimes(scale.mock.calls.length);
    });

    it("keeps the largest upload below the server limit", async () => {
        const bytes = new Uint8Array(MAX_BYTES);
        for (let i = 0; i < bytes.length; i += 65536) {
            crypto.getRandomValues(bytes.subarray(i, i + 65536));
        }
        const body = fromBase64Url(
            await encryptJson(await generateKey(), {
                jpeg: toBase64Url(bytes),
            }),
        );
        expect(body.length).toBeLessThan(900_000);
    });
});

describe("uploading", () => {
    const picture = () => ({
        blob: new Blob([new Uint8Array([1, 2, 3])]),
        width: 4,
        height: 3,
    });

    beforeEach(() => {
        vi.useFakeTimers();
        vi.mocked(createSnapshot).mockReset();
        drafts.set({});
    });

    it("keeps a picture which failed and sends it on retry", async () => {
        vi.mocked(createSnapshot).mockRejectedValueOnce(new Error("offline"));
        await addDraft(1, picture());
        expect(drafts.get()[1][0]).toMatchObject({
            status: "failed",
            failures: 1,
        });
        vi.mocked(createSnapshot).mockResolvedValue({ id: "a", key: "k" });
        retryUploads(1);
        await vi.waitFor(() => expect(drafts.get()[1][0].status).toBe("ready"));
        expect(drafts.get()[1][0].ref).toEqual({
            id: "a",
            key: "k",
            width: 4,
            height: 3,
        });
    });

    it("takes no more than the limit", async () => {
        vi.mocked(createSnapshot).mockResolvedValue({ id: "b", key: "k" });
        for (let i = 0; i <= MAX_PHOTOS; i++) await addDraft(2, picture());
        expect(drafts.get()[2]).toHaveLength(MAX_PHOTOS);
    });

    it("opens a loaded picture again without network", async () => {
        vi.mocked(loadSnapshot).mockResolvedValue({ jpeg: "AQID" });
        const ref = { id: "c", key: "k", width: 1, height: 1 };
        const first = await loadPhoto(ref);
        await loadPhoto(ref);
        expect(first.size).toBe(3);
        expect(loadSnapshot).toHaveBeenCalledTimes(1);
    });
});

describe("zooming", () => {
    it("stays between fit and the largest, on the screen", () => {
        expect(zoomAt(START, 0.5, 10, 10, 300, 500)).toEqual(START);
        const far = zoomAt(START, 100, 150, 250, 300, 500);
        expect(far.scale).toBe(6);
        expect(Math.abs(far.x)).toBeLessThanOrEqual(750);
    });
});

describe("the rulebook", () => {
    const sections = ruleSections("metric");

    it("has every section which may be asked for", () => {
        const ids = sections.map((s) => s.id);
        for (const id of [
            "round",
            "hiding",
            "asking",
            "radius",
            "thermometer",
            "tentacles",
            "matching",
            "measuring",
            "photo",
            "cards",
            "veto",
            "curses",
            "endgame",
            "deductions",
            "results",
        ]) {
            expect(ids).toContain(id);
        }
    });

    it("lists all photo conditions and uses no long dashes", () => {
        const all = JSON.stringify(sections);
        for (const rule of PHOTO_RULES) {
            for (const item of rule.must) expect(all).toContain(item);
        }
        expect(all).not.toContain("—");
    });

    it("finds sections by all words", () => {
        const ids = searchSections(sections, "VETO double").map((s) => s.id);
        expect(ids).toContain("veto");
        expect(searchSections(sections, "xyzzy")).toEqual([]);
    });
});
