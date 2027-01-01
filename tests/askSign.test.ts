import { describe, expect, it } from "vitest";

import { askSign } from "@/lib/askSign";
import { catalog } from "@/lib/game/catalog";
import { RANK } from "@/lib/topItems";

describe("the plate of a question", () => {
    it("has a short name for every question", () => {
        const size = "large" as const;
        for (const entry of catalog("metric", size)) {
            const { name, kind } = askSign(entry);
            expect(kind).toBe(entry.type);
            expect(name.length, `${entry.subject}: ${name}`).toBeGreaterThan(0);
            expect(name.length, `${entry.subject}: ${name}`).toBeLessThan(26);
        }
    });

    it("falls back to the kind for what it does not know", () => {
        const sign = askSign({
            type: "matching",
            subject: "matching:new-thing",
            label: "Matching: Nearest new thing",
        });
        expect(sign.name).toBe("new thing");
    });
});

it("puts a curse before the question for seekers, not for hiders", () => {
    expect(RANK.answer).toBeGreaterThan(RANK.curse);
    expect(RANK.waiting).toBeLessThan(RANK.curse);
});
