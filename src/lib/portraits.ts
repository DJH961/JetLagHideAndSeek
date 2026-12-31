/**
 * The picture and colour each player chose, shared with the room only. By the
 * name of the player, as results and hiders are known by name.
 */
import { computed } from "nanostores";

export interface Look {
    /** A small square picture as a data URL. */
    picture?: string;
    /** One of `PLAYER_COLORS`. */
    color: string;
}

export const PLAYER_COLORS: Record<string, [string, string]> = {
    yellow: ["#FFC048", "#F0A01A"],
    blue: ["#4B8FC9", "#24598A"],
    red: ["#EC4A4A", "#A51214"],
    teal: ["#3AA899", "#17695F"],
    purple: ["#8A68A8", "#5B3F78"],
    orange: ["#F77940", "#C24E17"],
};

/** Filled by the package "Portraits"; empty until then. */
export const looks = computed([], (): Record<string, Look> => ({}));

/** Always the same colour for a name without a choice. */
export const lookOf = (all: Record<string, Look>, name: string): Look => {
    if (all[name]) return all[name];
    const keys = Object.keys(PLAYER_COLORS);
    let sum = 0;
    for (const c of name) sum += c.charCodeAt(0);
    return { color: keys[sum % keys.length] };
};
