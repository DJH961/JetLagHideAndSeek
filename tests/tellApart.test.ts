import { describe, expect, it } from "vitest";

import { tellApart } from "@/maps/lines";

let id = 0;
const route = (ref: string, lat: number, tags = {}, own = ++id) => [
    { type: "relation", id: own, tags: { route: "bus", ref, ...tags } },
    { type: "node", id: own * 10, lat, lon: 9 },
    { type: "node", id: own * 10 + 1, lat: lat + 0.01, lon: 9 },
];
const refs = (elements: any[]) =>
    tellApart(elements)
        .filter((x) => x.type === "relation")
        .map((x) => x.tags.ref);

describe("lines which share a number", () => {
    it("get the name of their network in towns apart", () => {
        const both = [
            ...route("1", 47.6, { network: "Konstanz" }),
            ...route("1", 47.6005, { network: "Konstanz" }),
            ...route("1", 47.9, { network: "Ravensburg;bodo" }),
            ...route("2", 47.9),
        ];
        expect(refs(both)).toEqual([
            "1 (Konstanz)",
            "1 (Konstanz)",
            "1 (Ravensburg)",
            "2",
        ]);
        // Its input may be the cache of the map server's answers
        expect(both[0]).toHaveProperty("tags.ref", "1");
    });

    it("stay one where they meet, whatever the network", () => {
        expect(
            refs([
                ...route("1", 47.6, { network: "A" }),
                ...route("1", 47.61, { network: "B" }),
            ]),
        ).toEqual(["1", "1"]);
    });

    it("are numbered where the map names nothing, in any order", () => {
        const a = route("5", 47.6, {}, 901);
        const b = route("5", 47.9, {}, 902);
        expect(refs([...a, ...b])).toEqual(["5 (1)", "5 (2)"]);
        expect(refs([...b, ...a])).toEqual(["5 (2)", "5 (1)"]);
    });
});
