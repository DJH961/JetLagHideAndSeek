import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import type { StationPlace } from "@/maps/api";
import {
    applyFilter,
    byHand,
    classify,
    likeness,
    matchStations,
    NO_FILTER,
    type ServiceData,
} from "@/maps/service";
import {
    fitting,
    matchesSearch,
    mergeBadges,
    stopBadges,
} from "@/maps/stopLines";

const python = ["python3", "python"].find((command) => {
    try {
        execFileSync(command, ["-I", "-c", "import zipfile"], {
            stdio: "ignore",
        });
        return true;
    } catch {
        return false;
    }
});

const table = (head: string, rows: (string | number)[][]) =>
    [head, ...rows.map((row) => row.map((x) => `"${x}"`).join(","))].join("\n");

/** Five weeks from Monday 28 December, the first one a school holiday. */
const feed = () => {
    const dir = mkdtempSync(join(tmpdir(), "gtfs-"));
    const file = (name: string, text: string) =>
        writeFileSync(join(dir, name), text);
    const stops = [
        ["a", "Town, Gare", 49.6, 6.13],
        ["a2", "Town, Gare", 49.6005, 6.13],
        ["b", "Town, Lycée", 49.61, 6.13],
        ["c", "Town, Kierch", 49.62, 6.13],
        ["d", "Town, Night", 49.63, 6.13],
        ["e", "Town, End", 49.64, 6.13],
    ];
    file("stops.txt", table("stop_id,stop_name,stop_lat,stop_lon", stops));
    file(
        "routes.txt",
        table("route_id,route_short_name,route_type", [
            ["city", "1", 3],
            ["school", "K01", 3],
            ["paused", "200", 3],
        ]),
    );
    const week = (service: string, weekend: number) => [
        service,
        ...Array(5).fill(1),
        weekend,
        weekend,
        "20261228",
        "20270131",
    ];
    file(
        "calendar.txt",
        table(
            "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date",
            [week("daily", 1), week("work", 0)],
        ),
    );
    const holidays = [28, 29, 30, 31].map((d) => `202612${d}`);
    file(
        "calendar_dates.txt",
        table(
            "service_id,date,exception_type",
            [...holidays, "20270101"].map((d) => ["work", d, 2]),
        ),
    );
    const trips: (string | number)[][] = [];
    const times: (string | number)[][] = [];
    const trip = (
        route: string,
        service: string,
        start: string,
        calls: string[],
    ) => {
        const id = `t${trips.length}`;
        trips.push([route, service, id, ""]);
        calls.forEach((stop, i) => {
            const [h, m] = start.split(":").map(Number);
            const at = `${h}:${String(m + i).padStart(2, "0")}:00`;
            times.push([id, at, at, stop, i]);
        });
    };
    for (let h = 6; h < 22; h++) {
        trip("city", "daily", `${h}:00`, ["a", "d", "e"]);
        trip("city", "daily", `${h}:30`, ["a2", "e"]);
    }
    trip("city", "daily", "25:10", ["d", "e"]);
    trip("school", "work", "7:40", ["b", "a"]);
    // Many trips, so the pause in the holidays does not make it a school line
    for (let h = 8; h < 18; h++) trip("paused", "work", `${h}:15`, ["c", "a"]);
    file(
        "trips.txt",
        table("route_id,service_id,trip_id,trip_headsign", trips),
    );
    file(
        "stop_times.txt",
        table(
            "trip_id,arrival_time,departure_time,stop_id,stop_sequence",
            times,
        ),
    );
    return dir;
};

describe.skipIf(!python)("the timetable script", () => {
    let data: ServiceData;
    const stop = (name: string) => data.stops.find((x) => x[0] === name)!;
    const day = (name: string, date: string) => {
        const [, , , , , own, pattern] = stop(name);
        return data.profiles[
            own[parseInt(pattern[data.days.indexOf(date)], 36)]
        ];
    };

    beforeAll(() => {
        const dir = feed();
        mkdirSync(join(dir, "out"));
        const out = join(dir, "out", "service.json");
        execFileSync(python!, [
            "-I",
            "scripts/areas/build_service.py",
            "luxembourg",
            dir,
            "--start",
            "2026-12-28",
            "--out",
            out,
        ]);
        data = JSON.parse(readFileSync(out, "utf-8"));
    }, 30_000);

    it("groups platforms and covers three weeks", () => {
        expect(data.stops).toHaveLength(5);
        expect(data.days).toHaveLength(21);
        expect(data.until).toBe("2027-01-17");
    });

    it("follows the holiday exceptions", () => {
        expect(data.holidays.slice(0, 8)).toBe("11111000");
        expect(day("Town, Lycée", "2026-12-29")[0]).toBe(0);
        expect(day("Town, Lycée", "2027-01-04").slice(0, 3)).toEqual([
            1, 460, 460,
        ]);
    });

    it("tells school stops from paused ones", () => {
        expect(stop("Town, Lycée")[3]).toBe(2);
        expect(stop("Town, Kierch")[3]).toBe(0);
        expect(stop("Town, Gare")[3]).toBe(0);
    });

    it("lists the lines of each day, school lines marked", () => {
        const [union] = stop("Town, Lycée")[7]!;
        const names = (set: number) =>
            data.lineSets![set].map((x) => data.lines![x]);
        expect(names(union)).toEqual([["K01", 2, 1]]);
        const holiday = parseInt(data.lineDays![1], 36);
        expect(names(stop("Town, Lycée")[7]![1 + holiday])).toEqual([]);
    });

    it("counts night buses after midnight on their service day", () => {
        expect(day("Town, Night", "2026-12-29")[2]).toBe(25 * 60 + 10);
    });

    it("tells apart school, paused and served stops", () => {
        const matches = new Map(
            data.stops.map((x, i) => [x[0].split(", ")[1], [i]]),
        );
        const at = (date: string) => classify(matches, data, date, 9, 18);
        expect(at("2026-12-29").Lycée).toEqual({
            status: "school",
            probably: true,
        });
        expect(at("2026-12-29").Kierch.status).toBe("paused");
        expect(at("2027-01-04").Kierch.status).toBe("ok");
        expect(at("2026-12-29").Gare.status).toBe("ok");
        expect(at("2027-03-01").Gare.status).toBe("unknown");
    });
});

const station = (id: string, name: string, lat: number, lng: number) =>
    ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lng, lat] },
        properties: { id, name },
    }) as StationPlace;

describe("matching stations to stops", () => {
    const data = {
        stops: [
            ["Luxembourg, Hamilius (Tram)", 49.6113, 6.126],
            ["Belair, Sacré-Coeur", 49.61, 6.113],
        ],
    } as unknown as ServiceData;

    it("needs a similar name close by", () => {
        const found = matchStations(
            [
                station("near", "Hamilius", 49.6125, 6.126),
                station("far", "Hamilius", 49.615, 6.126),
                station("other", "Monterey", 49.6113, 6.126),
                station("accent", "Sacre Coeur", 49.6101, 6.113),
            ],
            data,
        );
        expect(Object.fromEntries(found)).toEqual({
            near: [0],
            far: [],
            other: [],
            accent: [1],
        });
    });

    it("compares names without the town", () => {
        expect(likeness("Gare", "Luxembourg, Gare Centrale")).toBe(1);
        expect(likeness("Kirchberg", "Kierch")).toBe(0);
    });
});

describe("the switches", () => {
    const infos = {
        a: { status: "school" as const },
        b: { status: "none" as const },
        c: { status: "paused" as const },
        d: { status: "unknown" as const },
    };
    const on = { school: true, none: true, few: false };

    it("leave out their stations and never an unknown one", () => {
        const { off } = applyFilter({ ...NO_FILTER, on }, infos, []);
        expect(off).toEqual(["a", "b", "c"]);
    });

    it("leave alone what was left out by hand", () => {
        const first = applyFilter({ ...NO_FILTER, on }, infos, ["a"]);
        expect(first.off).toEqual(["b", "c"]);
        const back = applyFilter({ ...first.state, on: NO_FILTER.on }, infos, [
            "a",
            "b",
            "c",
        ]);
        expect(back.on).toEqual(["b", "c"]);
    });

    it("keep what was kept by hand", () => {
        const first = applyFilter({ ...NO_FILTER, on }, infos, []);
        const kept = byHand(first.state, { on: ["b"] });
        const again = applyFilter(kept, infos, ["a", "c"]);
        expect(again.off).toEqual([]);
        const back = applyFilter({ ...again.state, on: NO_FILTER.on }, infos, [
            "a",
            "c",
        ]);
        expect(back.on).toEqual(["a", "c"]);
    });
});

describe("the lines of a stop", () => {
    const data = {
        days: ["2026-12-29", "2027-01-05"],
        lines: [
            ["10", 2, 0],
            ["2", 2, 0],
            ["T1", 1, 0],
            ["E01", 2, 1],
        ],
        lineSets: [[0, 1, 3], [0, 1], [2]],
        lineDays: "01",
        stops: [
            ["A", 0, 0, 0, 0, [0], "00", [0, 1, 0]],
            ["A", 0, 0, 0, 0, [0], "00", [2]],
        ],
    } as unknown as ServiceData;
    const badges = stopBadges(data, [0, 1], "2026-12-29");

    it("merges platforms, trams first and 2 before 10", () => {
        expect(badges.map((x) => x.id)).toEqual([
            "tram T1",
            "bus 2",
            "bus 10",
            "bus E01",
        ]);
    });

    it("knows the day and the school lines", () => {
        expect(badges.at(-1)).toMatchObject({ school: true, off: true });
        expect(stopBadges(data, [0], "2027-01-05").at(-1)!.off).toBe(false);
    });

    it("takes the map's colours, and its lines without a timetable", () => {
        const map = [
            { id: "bus 2", ref: "2", mode: "bus" as const, color: "#ff0000" },
        ];
        expect(mergeBadges(badges, map)[1].color).toBe("#ff0000");
        expect(mergeBadges([], map)).toEqual(map);
    });

    it("finds stops by name, line or transport", () => {
        const found = (search: string) =>
            matchesSearch("Hamilius", badges, search);
        expect(["hami", "10", "tram", "bus 2", "e01", "1"].map(found)).toEqual([
            true,
            true,
            true,
            true,
            true,
            false,
        ]);
    });

    it("leaves room for the count of the rest", () => {
        expect(fitting(badges, 500)).toBe(4);
        expect(fitting(badges, 120)).toBeLessThan(3);
    });
});
