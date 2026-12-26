import { beforeEach, describe, expect, it } from "vitest";

import { INITIAL_HIDER } from "@/lib/hider";
import {
    dismissIncoming,
    incoming,
    openFileText,
    openText,
} from "@/lib/share/incoming";
import { openLink, parseLink, setLinkBaseUrl } from "@/lib/share/links";
import { answerText, questionMessage, questionTitle } from "@/lib/share/send";
import { questionHash } from "@/maps/hiderAnswer";
import { questionSchema } from "@/maps/schema";

const radius = questionSchema.parse({
    id: "radius",
    key: 0.5,
    data: { lat: 49.6, lng: 6.1, radius: 2, unit: "kilometers" },
});

const hiderState = (hash: string) => ({
    ...INITIAL_HIDER,
    enabled: true,
    sent: {
        [radius.key]: {
            answerId: "yes",
            label: "Inside",
            basis: "station" as const,
            at: 0,
            questionHash: hash,
        },
    },
});

beforeEach(() => {
    setLinkBaseUrl("https://example.test/app/");
    dismissIncoming();
});

describe("sending a question", () => {
    it("names it", () => {
        expect(questionTitle(radius)).toBe("Radar 2 km");
        expect(answerText(radius)).toBe("Inside");
    });

    it("sends the hider's answer, unless the question changed since", async () => {
        const answered = await questionMessage(
            radius,
            hiderState(questionHash(radius)),
        );
        expect(answered.text).toBe("Radar 2 km: Inside");
        expect(await openLink(parseLink(answered.url)!)).toMatchObject({
            kind: "answer",
            questionKey: radius.key,
            answerId: "yes",
        });

        const stale = await questionMessage(radius, hiderState("old"));
        expect(stale.url).toContain("#q=");
    });
});

describe("opening a link", () => {
    it("finds the link in pasted text", async () => {
        const { url } = await questionMessage(radius, INITIAL_HIDER);
        openText(`Radar 2 km\n${url} `);
        await expect.poll(() => incoming.get()?.status).toBe("ready");
    });

    it("explains unusable text and files", () => {
        openText("hello");
        expect(incoming.get()).toMatchObject({ status: "error" });
        openFileText("{}");
        expect(incoming.get()).toMatchObject({ status: "error" });
    });

    it("explains a damaged link", async () => {
        openText("https://example.test/#q=AAAA");
        await expect.poll(() => incoming.get()?.status).toBe("error");
    });
});
