import { describe, expect, it } from "vitest";

import {
    awayDrafts,
    busyWith,
    clashText,
    holderOf,
    lookAt,
    lookAway,
    looking,
    makers,
    playerColor,
    putAway,
} from "@/components/cards/holding";
import { movedText } from "@/components/game/waitingText";
import { focusedQuestion } from "@/lib/appearance";
import { questions } from "@/lib/context";
import { arrived, type Touch } from "@/lib/share/drafting";
import { questionSchema } from "@/maps/schema";

const touched = (name: string, control: string): Touch => ({
    clientId: name,
    name,
    key: 1,
    control,
    at: 0,
});

describe("screens for drafting together", () => {
    const all = { "1:radius": touched("Ben", "radius") };

    it("holds only the control which is touched", () => {
        expect(holderOf(all, 1, "radius")?.name).toBe("Ben");
        expect(holderOf(all, 1, "pin")).toBeNull();
        expect(holderOf(all, 11, "radius")).toBeNull();
    });

    it("knows who is at a draft before it is sent", () => {
        expect(busyWith(all, 1)).toBe("Ben");
        expect(busyWith(all, 11)).toBeNull();
        expect(busyWith({}, 1)).toBeNull();
    });

    it("says what was moved over", () => {
        expect(clashText("Ben", ["lat", "lng"])).toBe("Ben moved the pin too");
        expect(clashText("Ben", ["latB"])).toBe("Ben moved the pin too");
        expect(clashText("Ben", ["radius"])).toBe("Ben changed this too");
    });

    it("says who was first", () => {
        expect(movedText("Ben", "Ann", "Ann")).toBe(
            "Ben was first, yours is next",
        );
        expect(movedText("Ben", "Cy", "Ann")).toBe(
            "Ben was first, Cy's is next",
        );
    });

    it("remembers who made a draft, in one colour per name", () => {
        arrived.set({ key: 7, by: "Ben" });
        expect(makers.get()[7]).toBe("Ben");
        expect(playerColor("Ben")).toBe(playerColor("Ben"));
    });

    it("lets go of a draft which was only looked at", () => {
        lookAt(7);
        expect([looking.get(), focusedQuestion.get()]).toEqual([7, 7]);
        lookAway(8);
        expect([looking.get(), focusedQuestion.get()]).toEqual([7, 7]);
        lookAway(7);
        expect([looking.get(), focusedQuestion.get()]).toEqual([null, null]);
    });

    it("takes a draft off my map until it is asked", () => {
        const draft = (submittedAt?: number) =>
            questionSchema.parse({
                id: "radius",
                key: 9,
                data: { lat: 49.6, lng: 6.1, answered: false, submittedAt },
            });
        awayDrafts.listen(() => {});
        questions.set([draft()]);
        putAway(9, true);
        expect([...awayDrafts.get()]).toEqual([9]);
        expect(questions.get()[0].data.hidden).toBeFalsy();
        questions.set([draft(5)]);
        expect(awayDrafts.get().size).toBe(0);
        questions.set([draft()]);
        lookAt(9);
        expect(awayDrafts.get().size).toBe(0);
        questions.set([]);
    });
});
