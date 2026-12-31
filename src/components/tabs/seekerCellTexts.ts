/** What the cells of the seekers say, for the groups of `seekerTeams`. */
import type { SeekerGroup } from "@/lib/seekersOnMap";
import { teamText } from "@/lib/team";

export interface SeekerCell {
    key: string;
    group: SeekerGroup;
    names: string[];
    state: "zone" | "fresh" | "old" | "none";
    note: string;
    /** Takes the whole row. */
    wide: boolean;
}

export const agoText = (age: number) => {
    const minutes = Math.floor(age / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    return `${Math.floor(minutes / 60)} h ago`;
};

/** More than these make a wall of the first screen. */
const MOST_CELLS = 4;

/** The first cells, and how many seekers are left for a page of their own. */
export const firstCells = (groups: SeekerGroup[]) => {
    const all = seekerCells(groups);
    if (all.length <= MOST_CELLS) return { cells: all, rest: null };
    const left = all.slice(MOST_CELLS);
    const count = (cells: SeekerCell[]) =>
        cells.reduce((sum, c) => sum + c.names.length, 0);
    return {
        // Anew, as an even number needs no wide one
        cells: seekerCells(all.slice(0, MOST_CELLS).map((c) => c.group)),
        rest: {
            seekers: count(left),
            inZone: count(left.filter((c) => c.state === "zone")),
        },
    };
};

/** "6 more seekers", and who of them is in the zone. */
export const restText = ({
    seekers,
    inZone,
}: {
    seekers: number;
    inZone: number;
}) => ({
    title: `${seekers} more ${seekers === 1 ? "seeker" : "seekers"}`,
    hint: !inZone
        ? undefined
        : inZone < seekers
          ? `${inZone} of them in your zone`
          : seekers === 1
            ? "In your zone"
            : "All in your zone",
});

const ORDER = { zone: 0, fresh: 1, old: 2, none: 3 };

/** In the zone first, then the nearest, then old ones, then no location. */
export const seekerCells = (groups: SeekerGroup[]): SeekerCell[] => {
    const cells = groups
        .map((group) => ({
            group,
            state: !group.place
                ? ("none" as const)
                : group.stale
                  ? ("old" as const)
                  : group.inZone
                    ? ("zone" as const)
                    : ("fresh" as const),
        }))
        .sort(
            (a, b) =>
                ORDER[a.state] - ORDER[b.state] ||
                (a.group.metres ?? 0) - (b.group.metres ?? 0),
        );
    const fresh = cells.filter((c) => c.state === "fresh");
    const known = cells.filter((c) => c.state !== "none");
    const anyInside = cells[0]?.state === "zone";
    return cells.map(({ group, state }, i) => {
        const names = group.seekers.map((s) => s.name);
        // No half of a row stays empty
        const wide = i === 0 && cells.length % 2 === 1;
        const who = teamText(names, wide ? 3 : 2);
        const more =
            state === "none"
                ? "no location"
                : state === "old"
                  ? agoText(group.age)
                  : state === "zone" || (wide && cells.length > 1)
                    ? ""
                    : anyInside
                      ? "outside"
                      : known.length === 1
                        ? "live"
                        : group === fresh[0].group && names.length === 1
                          ? "nearest"
                          : "";
        return {
            key: group.seekers[0].clientId,
            group,
            names,
            state,
            note: more ? `${who}, ${more}` : who,
            wide,
        };
    });
};
