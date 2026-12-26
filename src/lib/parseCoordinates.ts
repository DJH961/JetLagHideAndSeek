export type Coordinates = { lat: number; lng: number };

const DOT = String.raw`(-?\d+\.\d+|-?\d+)`;

const inRange = (lat: number, lng: number): Coordinates | null =>
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;

const toNumber = (text: string) => parseFloat(text.replace(",", "."));

const fromUrl = (url: string): Coordinates | null => {
    let text = url;
    try {
        text = decodeURIComponent(url);
    } catch {
        // Keep the raw text if it is not valid percent encoding
    }

    const osm = text.match(
        new RegExp(`[?&]mlat=${DOT}[^#]*?[?&]mlon=${DOT}`, "i"),
    );
    const patterns = [
        osm,
        // Google place pin, more precise than the view centre after "@"
        text.match(new RegExp(`!3d${DOT}!4d${DOT}`)),
        text.match(
            new RegExp(
                `[?&](?:q|query|ll|sll|coordinate|destination|daddr|center)=(?:loc:)?\\s*${DOT}\\s*,[\\s+]*${DOT}`,
                "i",
            ),
        ),
        text.match(new RegExp(`@${DOT},${DOT}`)),
        text.match(new RegExp(`#map=\\d+(?:\\.\\d+)?/${DOT}/${DOT}`)),
        text.match(new RegExp(`/(?:search|place)/${DOT},[\\s+]*${DOT}`)),
        text.match(new RegExp(`^geo:${DOT},${DOT}`, "i")),
    ];

    for (const match of patterns) {
        if (match) return inRange(Number(match[1]), Number(match[2]));
    }
    return null;
};

/** Reads coordinates from typed or pasted text, or from a map link. */
export const parseCoordinates = (input: string): Coordinates | null => {
    const text = input.trim().replace(/\u2212/g, "-");

    const url = text.match(/(?:https?:\/\/|geo:)\S+/i);
    if (url) return fromUrl(url[0]);

    // 49°36'42"N, 6°07'55"E
    const dms = text.match(
        /(\d+)°\s*(\d+)\s*['′]\s*(?:(\d+(?:[.,]\d+)?)\s*["″]\s*)?([NS])[,;\s]+(\d+)°\s*(\d+)\s*['′]\s*(?:(\d+(?:[.,]\d+)?)\s*["″]\s*)?([EW])/i,
    );
    if (dms) {
        const value = (d: string, m: string, s: string | undefined) =>
            Number(d) + Number(m) / 60 + toNumber(s ?? "0") / 3600;
        return inRange(
            value(dms[1], dms[2], dms[3]) * (/s/i.test(dms[4]) ? -1 : 1),
            value(dms[5], dms[6], dms[7]) * (/w/i.test(dms[8]) ? -1 : 1),
        );
    }

    // 49.61°N, 6.13°E
    const cardinal = text.match(
        /(\d+(?:[.,]\d+)?)\s*°?\s*([NS])[,;\s]*(\d+(?:[.,]\d+)?)\s*°?\s*([EW])/i,
    );
    if (cardinal) {
        return inRange(
            toNumber(cardinal[1]) * (/s/i.test(cardinal[2]) ? -1 : 1),
            toNumber(cardinal[3]) * (/w/i.test(cardinal[4]) ? -1 : 1),
        );
    }

    // 49.6117, 6.1319 | 49.6117 6.1319 | 49,6117; 6,1319
    const pair =
        text.match(/(-?\d+\.\d+)°?(?:\s*[,;]\s*|\s+)(-?\d+\.\d+)/) ??
        text.match(/(-?\d+,\d+)°?(?:\s*;\s*|,?\s+)(-?\d+,\d+)/);
    return pair ? inRange(toNumber(pair[1]), toNumber(pair[2])) : null;
};
