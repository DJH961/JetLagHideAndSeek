import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@nanostores/persistent", async () => {
    const { atom } = await import("nanostores");
    return { persistentAtom: (_: string, initial: unknown) => atom(initial) };
});
// Leaflet itself needs a browser
vi.mock("leaflet", () => ({ latLngBounds: (points: unknown) => points }));

import { AddQuestionPicker } from "@/components/AddQuestionDialog";
import { setHouseRules } from "@/lib/game/clock";
import { DEFAULT_RULES } from "@/lib/game/model";

describe("paste question", () => {
    const menu = () =>
        renderToStaticMarkup(
            createElement(AddQuestionPicker, { onClose: () => {} }),
        );

    it("is in the menu only with its house rule", () => {
        vi.stubGlobal("document", { querySelector: () => null });
        expect(menu()).toContain("What is left");
        expect(menu()).not.toContain("Paste question");
        setHouseRules({ ...DEFAULT_RULES, paste: true });
        expect(menu()).toContain("Paste question");
        vi.unstubAllGlobals();
    });
});
