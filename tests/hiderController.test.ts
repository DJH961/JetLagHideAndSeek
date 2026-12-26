import { beforeEach, describe, expect, it, vi } from "vitest";

const { picks, computed } = vi.hoisted(() => ({
    picks: [] as [number, string | null][],
    computed: [] as {
        lng: number;
        signal: AbortSignal;
        resolve: (answer: any) => void;
    }[],
}));

vi.mock("@/lib/answerPreviews", () => ({
    pickAnswer: (key: number, id: string | null) => picks.push([key, id]),
}));
vi.mock("@/maps/hiderAnswer", async (original) => ({
    ...(await original<typeof import("@/maps/hiderAnswer")>()),
    determineHiderAnswer: (
        _question: unknown,
        state: any,
        _radius: number,
        _unit: string,
        signal: AbortSignal,
    ) =>
        new Promise((resolve) =>
            computed.push({ lng: state.station.lng, signal, resolve }),
        ),
}));

import {
    hidingRadius,
    hidingRadiusUnits,
    hidingZone,
    questions,
} from "@/lib/context";
import { hider, INITIAL_HIDER } from "@/lib/hider";
import {
    answerText,
    hiderAnswers,
    migrateHiderMode,
    recompute,
    sendAnswer,
    setBasis,
    undoSent,
} from "@/lib/hiderController";
import { readMapState } from "@/lib/share/mapState";
import { determineBasis } from "@/maps/hiderAnswer";
import { questionSchema } from "@/maps/schema";

const station = { id: "node/1", name: "Alpha", lat: 50, lng: 8 };

const radar = (data: Record<string, unknown> = {}) =>
    questionSchema.parse({
        id: "radius",
        key: 7,
        data: {
            lat: 50,
            lng: 8.04,
            radius: 2,
            unit: "kilometers",
            answered: false,
            ...data,
        },
    });

const ok = (answerId: string, label: string) => ({
    status: "ok",
    answerId,
    label,
    patch: {},
    basis: "station",
    reason: "",
    closeCall: false,
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const answerLast = async (answerId: string, label: string) => {
    computed.at(-1)!.resolve(ok(answerId, label));
    await settle();
};

/** Moves the station a bit per test, so that no answer is cached yet. */
let run = 0;

beforeEach(() => {
    station.lng = 8 + ++run / 1e4;
    hider.set({ ...INITIAL_HIDER });
    recompute();
    hidingRadius.set(0.5);
    hidingRadiusUnits.set("kilometers");
    questions.set([radar()]);
    computed.length = 0;
    picks.length = 0;
    hider.set({ ...INITIAL_HIDER, enabled: true, station });
});

describe("hider controller", () => {
    it("switches the basis of one question and back", () => {
        const basis = () =>
            determineBasis(radar(), hider.get(), 0.5, "kilometers");

        setBasis(radar(), "spot");
        expect(basis()).toBe("spot");
        setBasis(radar(), "station");
        expect(basis()).toBe("station");
        expect(hider.get().basisOverrides).toEqual({});
    });

    it("lets the newest inputs win", async () => {
        recompute();
        hider.set({ ...hider.get(), station: { ...station, lng: 8.01 } });
        recompute();

        expect(computed.map((x) => x.signal.aborted)).toEqual([true, false]);
        computed[1].resolve(ok("no", "Outside"));
        computed[0].resolve(ok("yes", "Inside"));
        await settle();

        expect(hiderAnswers.get()[7]).toMatchObject({
            state: "ready",
            answer: { answerId: "no" },
        });
        // Unchanged inputs don't start again
        recompute();
        expect(computed).toHaveLength(2);
    });

    it("freezes a sent answer and can undo it", async () => {
        recompute();
        expect(sendAnswer(7)).toBe(false);
        await answerLast("no", "Outside");
        expect(sendAnswer(7)).toBe(true);
        expect(picks).toEqual([[7, "no"]]);

        hider.set({ ...hider.get(), station: { ...station, lng: 8.04 } });
        recompute();
        expect(computed).toHaveLength(1);
        expect(hiderAnswers.get()[7]).toBeUndefined();
        expect(hider.get().sent[7].label).toBe("Outside");

        questions.set([radar({ answered: true, within: false })]);
        undoSent(7);
        expect(hider.get().sent).toEqual({});
        expect(picks.at(-1)).toEqual([7, null]);
    });

    it("works out a changed question again", async () => {
        recompute();
        await answerLast("no", "Outside");
        sendAnswer(7);

        questions.set([radar({ radius: 5 })]);
        recompute();

        expect(computed).toHaveLength(2);
        expect(hiderAnswers.get()[7].state).toBe("loading");
        expect(hider.get().sent[7].label).toBe("Outside");
    });

    it("moves the old hider mode to the spot once", () => {
        const items = new Map([
            ["isHiderMode", '{"latitude":49.6,"longitude":6.1}'],
        ]);
        const storage = {
            getItem: (key: string) => items.get(key) ?? null,
            removeItem: (key: string) => void items.delete(key),
        };
        hider.set({ ...INITIAL_HIDER });

        migrateHiderMode(storage);

        expect(hider.get()).toMatchObject({
            enabled: true,
            spot: { lat: 49.6, lng: 6.1 },
        });
        expect(items.size).toBe(0);
    });

    it("keeps hider data out of everything shared", () => {
        hider.set({
            ...hider.get(),
            station: { ...station, name: "SecretName" },
            spot: { lat: 49.123456, lng: 6.654321, updatedAt: 1 },
        });

        const shared = JSON.stringify([readMapState(), hidingZone.get()]);

        expect(shared).not.toMatch(/SecretName|49\.123456|6\.654321/);
    });

    it("words the answer for the chat", () => {
        expect(answerText(radar(), "Inside")).toBe("Radar 2 km: Inside");
    });
});
