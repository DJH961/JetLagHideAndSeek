import { readFileSync } from "node:fs";

import * as turf from "@turf/turf";
import { describe, expect, it } from "vitest";

import type { ServiceData } from "@/maps/service";
import { isForFun, tidyStations } from "@/maps/stations";
import { trainStationIds } from "@/maps/trainStations";

const data = JSON.parse(
    readFileSync("public/areas/luxembourg/service.json", "utf8"),
) as ServiceData;

const station = (id: string, name: string, lat: number, lng: number) =>
    ({
        ...turf.point([lng, lat]),
        properties: { id, name, railway: "station" },
    }) as any;

describe("a game by train across Luxembourg", () => {
    it("takes stations with trains, not funiculars or bus stops", () => {
        const ids = trainStationIds(
            [
                station("node/1", "Troisvierges", 50.1194, 5.991),
                station("node/2", "Bertrange-Strassen", 49.6129, 6.0604),
                station("node/3", "Rodange", 49.5514, 5.8452),
                station("node/4", "Pfaffenthal-Kirchberg", 49.619, 6.1329),
                station("node/5", "Rout Bréck-Pafendall", 49.6189, 6.1361),
                station("node/6", "Bois de Rodange", 49.5391, 5.8411),
            ],
            data,
        );
        expect([...ids]).toEqual(["node/1", "node/2", "node/3", "node/4"]);
    });

    it("leaves out museum and miniature railways", () => {
        expect(isForFun({ railway: "station", usage: "tourism" })).toBe(true);
        expect(isForFun({ railway: "station", station: "miniature" })).toBe(
            true,
        );
        expect(isForFun({ railway: "station", usage: "main" })).toBe(false);
        expect(isForFun(undefined)).toBe(false);
    });

    it("has a station mapped twice only once", () => {
        const left = tidyStations([
            station("relation/1", "Luxembourg", 49.5995, 6.1343),
            station("node/1", "Luxembourg", 49.6, 6.1342),
            station("way/2", "Mersch", 49.7518, 6.1104),
        ]);
        expect(left.map((x) => x.properties.id)).toEqual(["node/1", "way/2"]);
    });
});
