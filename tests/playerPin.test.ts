import { beforeEach, describe, expect, it } from "vitest";

import { playerMarkup } from "@/components/map/playerPin";
import { hiderPins } from "@/components/map/roundOver";
import type { Reveal } from "@/lib/game/model";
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

    it("has letters for one or two, a number or All for a team", () => {
        expect(svg({ names: ["Ansh"] })).toContain(">A</text>");
        const two = svg({ names: ["Ansh", "Ben"] });
        expect(two).toContain(">A</text>");
        expect(two).toContain(">B</text>");
        const names = ["Ansh", "Ben", "Cleo"];
        expect(svg({ names })).toContain(">3</text>");
        expect(svg({ names })).not.toContain(">A</text>");
        expect(svg({ names, all: true })).toContain(">All</text>");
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

    it("counts the hiders as the seekers", () => {
        const pins = (spots: number[], total: number) =>
            hiderPins(
                spots.map((east, i) => ({
                    name: "HIJK"[i],
                    station: { lat: 0, lng: 0, name: "" },
                    spot: { lat: 0, lng: east / 111_195 },
                })) as Reveal[],
                total,
            ).map((pin) => pin.type === "point" && pin.label);
        expect(pins([0, 10, 20, 500], 4)).toEqual([
            "3 of 4 hiders hid here\nH, I and J",
            "K hid here",
        ]);
        expect(pins([0, 10, 20], 3)).toEqual([
            "All 3 hiders hid here\nH, I and J",
        ]);
    });

    it("has a white edge and red only for the hider", () => {
        const hider = svg({ names: ["Hal"], hider: true });
        expect(hider).toContain('stroke="#fff" stroke-width="3.5"');
        expect(hider).toContain("#EC4A4A");
        expect(svg({ names: ["Hal"] })).not.toContain('stroke="#fff"');
    });
});
