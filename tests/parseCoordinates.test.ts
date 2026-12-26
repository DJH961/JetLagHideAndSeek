import { describe, expect, test } from "vitest";

import { parseCoordinates } from "@/lib/parseCoordinates";

const luxembourg = { lat: 49.6117, lng: 6.1319 };

describe("parseCoordinates", () => {
    test.each([
        "49.6117, 6.1319",
        "49.6117 6.1319",
        "49.6117,6.1319",
        "49,6117; 6,1319",
        "49.6117°N, 6.1319°E",
        "https://www.google.com/maps/@49.6117,6.1319,15z",
        "https://www.google.com/maps/place/X/@1.5,2.5,17z/data=!3d49.6117!4d6.1319",
        "https://www.google.com/maps/search/?api=1&query=49.6117%2C6.1319",
        "https://maps.google.com/?q=49.6117,6.1319",
        "https://maps.apple.com/?ll=49.6117,6.1319&q=Pin",
        "https://www.openstreetmap.org/?mlat=49.6117&mlon=6.1319#map=15/1.0/2.0",
        "https://www.openstreetmap.org/#map=15/49.6117/6.1319",
        "geo:49.6117,6.1319",
    ])("reads %s", (text) => {
        expect(parseCoordinates(text)).toEqual(luxembourg);
    });

    test("applies hemispheres", () => {
        expect(parseCoordinates("49.61°S, 6.13°W")).toEqual({
            lat: -49.61,
            lng: -6.13,
        });
    });

    test("reads degrees, minutes and seconds", () => {
        const result = parseCoordinates(`49°36'00"N, 6°30'00"E`)!;
        expect(result.lat).toBeCloseTo(49.6);
        expect(result.lng).toBeCloseTo(6.5);
    });

    test.each([
        "",
        "hello",
        "95.0, 6.1",
        "49.6, 190.5",
        "https://maps.app.goo.gl/abc123",
    ])("rejects %j", (text) => {
        expect(parseCoordinates(text)).toBeNull();
    });
});
