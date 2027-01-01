import { beforeEach, describe, expect, it } from "vitest";

import { playerMarkup } from "@/components/map/playerPin";
import type { OverlayPoint } from "@/lib/mapOverlays";
import { setLook } from "@/lib/portraits";
import { roomName } from "@/lib/share/incoming";

const point = (player: OverlayPoint["player"]): OverlayPoint => ({
    type: "point",
    kind: "seeker",
    id: "a",
    lat: 0,
    lng: 0,
    label: "",
    player,
});
const svg = (player: OverlayPoint["player"]) => playerMarkup(point(player)).svg;

describe("the pin of a player", () => {
    beforeEach(() => roomName.set(""));

    it("has letters, for more than two with a number", () => {
        expect(svg({ names: ["Ansh"] })).toContain(">A</text>");
        const three = svg({ names: ["Ansh", "Ben", "Cleo"] });
        expect(three).toContain(">A</text>");
        expect(three).toContain(">B</text>");
        expect(three).not.toContain(">C</text>");
        expect(three).toContain(">+1</text>");
    });

    it("escapes names and takes only checked pictures", () => {
        expect(svg({ names: ["<b"] })).not.toContain("><</text>");
        setLook("Eve", { picture: 'x" onload="alert(1)' });
        expect(svg({ names: ["Eve"] })).not.toContain("onload");
        setLook("Eve", { picture: "data:image/png;base64,AAAA" });
        expect(svg({ names: ["Eve"] })).toContain(
            '<image href="data:image/png;base64,AAAA"',
        );
    });

    it("is me by my name, if there is one", () => {
        expect(svg({ names: [], you: true })).toContain(">You</text>");
        roomName.set("Zoe");
        expect(svg({ names: [], you: true })).toContain(">Z</text>");
        expect(svg({ names: [] })).toContain(">?</text>");
    });

    it("has a white edge and red only for the hider", () => {
        const hider = svg({ names: ["Hal"], hider: true });
        expect(hider).toContain('stroke="#fff" stroke-width="3.5"');
        expect(hider).toContain("#EC4A4A");
        expect(svg({ names: ["Hal"] })).not.toContain('stroke="#fff"');
    });
});
