import { describe, expect, it } from "vitest";

import { numberQuestions, withPhotoDrafts } from "@/lib/numbering";
import type { Questions } from "@/maps/schema";

const list = (...keys: number[]) => keys.map((key) => ({ key })) as Questions;
const map = (key: number, at: number) => ({
    key,
    type: "radius" as const,
    at,
});
const photo = (key: number, at: number) => ({
    key,
    type: "photo" as const,
    at,
});
const inOrder = (numbers: Map<number, number>) =>
    [...numbers].sort((a, b) => a[1] - b[1]).map(([key]) => key);

describe("numbering of questions", () => {
    it("keeps the list order without photos or times", () => {
        const found = numberQuestions(list(1, 2, 3), [map(2, 0), map(3, 0)]);
        expect(inOrder(found)).toEqual([1, 2, 3]);
    });

    it("keeps a photo draft where it was added", () => {
        const list = [{ key: 1 }, { key: 2 }];
        const drafts = [{ key: 9 }, { key: 7, place: 1 }, { key: 8, place: 1 }];
        expect(withPhotoDrafts(list, drafts).map((x) => x.key)).toEqual([
            1, 7, 8, 2, 9,
        ]);
    });

    it("counts in the order asked, photos between, drafts last", () => {
        // 9 and 4 are drafts
        const asked = [map(2, 10), photo(7, 20), map(1, 30)];
        const seekers = numberQuestions(list(9, 1, 2, 4), asked);
        expect(inOrder(seekers)).toEqual([2, 7, 1, 9, 4]);

        const hiders = numberQuestions(list(1, 2), asked);
        for (const { key } of asked) {
            expect(hiders.get(key)).toBe(seekers.get(key));
        }
    });
});

describe("a question drawn after a randomize", () => {
    it("takes the number of the old one and leaves no gap", () => {
        const numbers = numberQuestions(
            list(1, 2, 3, 4),
            [map(1, 1), map(2, 2), map(3, 3)],
            new Map([[2, 1]]),
        );
        expect([1, 2, 3, 4].map((key) => numbers.get(key))).toEqual([
            1, 1, 2, 3,
        ]);
    });

    it("keeps it when randomized once more", () => {
        const numbers = numberQuestions(
            list(1, 2, 3),
            [map(1, 1), map(2, 2), map(3, 3)],
            new Map([
                [3, 2],
                [2, 1],
            ]),
        );
        expect([...numbers.values()]).toEqual([1, 1, 1]);
    });
});
