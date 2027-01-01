/** The sign and the short name of what a question is about, from its record. */
import {
    Blend,
    Camera,
    CloudSun,
    type LucideIcon,
    Radar,
    Ruler,
    subjectIcon,
    type SubjectId,
    Thermometer,
    Waypoints,
} from "@/components/icons";
import type { Ask } from "@/lib/game/model";
import type { Kind } from "@/lib/kinds";

/** As `subjectOf` without kind and level: the drawing, and a name if short. */
const PLACES: Record<string, [SubjectId, string?]> = {
    airport: ["airport", "Airport"],
    "major-city": ["city", "Major city"],
    city: ["city", "Major city"],
    peak: ["mountain", "Mountain"],
    park: ["park", "Park"],
    theme_park: ["themepark", "Amusement park"],
    zoo: ["zoo", "Zoo"],
    aquarium: ["aquarium", "Aquarium"],
    "zoo-aquarium": ["zoo", "Zoo, aquarium"],
    golf_course: ["golf", "Golf course"],
    museum: ["museum", "Museum"],
    cinema: ["cinema", "Movie theater"],
    hospital: ["hospital", "Hospital"],
    library: ["library", "Library"],
    consulate: ["consulate", "Consulate"],
    zone: ["div1"],
    "letter-zone": ["div1", "First letter"],
    "admin-measure": ["div1", "Border"],
    elevation: ["elevation", "Elevation"],
    landmass: ["landmass", "Landmass"],
    ecoregion: ["ecoregion", "Ecoregion"],
    sea: ["water", "Sea"],
    "foreign-country": ["foreign", "Country"],
    "degree-lat": ["lat", "Latitude"],
    "degree-lng": ["lng", "Longitude"],
    street: ["street", "Street"],
    "same-line": ["line", "Transit line"],
    "same-train-line": ["line", "Train line"],
    "same-mode": ["line", "Transit type"],
    "same-first-letter-station": ["stationName", "First letter"],
    "same-length-station": ["length", "Name length"],
    "length-compare": ["length", "Name length"],
    coastline: ["water", "Coastline"],
    water: ["water", "Water"],
    "sea-level": ["sealevel", "Sea level"],
    "highspeed-measure-shinkansen": ["rail", "Fast trains"],
    "rail-measure": ["station", "Rail station"],
    mcdonalds: ["fork", "McDonald's"],
    seven11: ["cart", "7-Eleven"],
    metro: ["metro", "Metro lines"],
};

const WEATHER: Record<string, [SubjectId, string]> = {
    temperature: ["temperature", "Temperature"],
    humidity: ["humidity", "Humidity"],
    wind: ["wind", "Wind"],
    rain: ["rain", "Rain"],
    air: ["air", "Air quality"],
};

const PHOTOS: Record<string, [SubjectId, string]> = {
    "building-station": ["fromStation", "Building"],
    "widest-street": ["street2", "Widest street"],
    tree: ["tree", "Tree"],
    "tallest-sightline": ["tallest", "Tallest"],
    you: ["you", "Selfie"],
    sky: ["sky", "Sky"],
    "tallest-station": ["fromStation", "Tallest"],
    "trace-street": ["street", "Street"],
    "two-buildings": ["building", "2 buildings"],
    restaurant: ["fork", "Restaurant"],
    park: ["park", "Park"],
    grocery: ["cart", "Grocery"],
    worship: ["church", "Worship"],
    platform: ["station", "Platform"],
    "streets-traced": ["street", "Streets"],
    mountain: ["mountain", "Mountain"],
    water: ["water", "Water"],
    "five-buildings": ["building", "5 buildings"],
    "x-sky": ["sky", "Timelapse"],
    "x-street": ["street", "Street"],
    "x-above": ["you", "From above"],
    "x-front": ["you", "From front"],
    "x-below": ["you", "From below"],
    "x-trees": ["tree", "3 trees"],
    "x-tallest": ["tallest", "Tallest"],
    "x-tall-building": ["fromStation", "Tallest"],
    "x-building": ["fromStation", "Building"],
    "x-widest": ["street2", "Widest street"],
    "x-platform": ["station", "Platform"],
    "x-roundabout": ["street", "Roundabout"],
    "x-coast": ["water", "Coastline"],
    "x-water": ["water", "Water"],
    "x-three-buildings": ["building", "3 buildings"],
    "x-interior": ["station", "Station"],
    "x-stops": ["rail", "Rail stops"],
    "x-mountain": ["mountain", "Mountain"],
};

const KIND_ICONS: Record<Kind, LucideIcon> = {
    radius: Radar,
    thermometer: Thermometer,
    tentacles: Waypoints,
    matching: Blend,
    measuring: Ruler,
    weather: CloudSun,
    photo: Camera,
};

/** "Matching: Same commune" as "commune", "Museums within 2 km" as "Museums". */
const shorten = (label: string) =>
    label
        .replace(/^[^:]*: /, "")
        .replace(/^(Same|Nearest|Distance to) /, "")
        .replace(/ within .*$/, "");

export interface AskSign {
    kind: Kind;
    Icon: LucideIcon;
    /** A word or two, for where there is little room. */
    name: string;
}

export const askSign = ({
    type,
    subject,
    label,
}: Pick<Ask, "type" | "subject" | "label">): AskSign => {
    const value = subject.split(":")[1] ?? "";
    const base = KIND_ICONS[type];
    if (type === "photo") {
        const found = PHOTOS[value];
        return {
            kind: type,
            Icon: found ? subjectIcon(found[0], "photo") : base,
            name: found?.[1] ?? "Photo",
        };
    }
    if (type === "weather") {
        const found = WEATHER[value];
        return {
            kind: type,
            Icon: found ? subjectIcon(found[0]) : base,
            name: found?.[1] ?? "Weather",
        };
    }
    if (type === "radius" || type === "thermometer") {
        return { kind: type, Icon: base, name: label };
    }
    const found = PLACES[value];
    return {
        kind: type,
        Icon: found
            ? subjectIcon(
                  found[0],
                  type === "measuring" ? "measuring" : undefined,
              )
            : base,
        // Several of them are within reach
        name: (type !== "tentacles" && found?.[1]) || shorten(label),
    };
};
