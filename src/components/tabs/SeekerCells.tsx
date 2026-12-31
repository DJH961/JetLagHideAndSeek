/** For hiders only: how far the seekers are, one cell for those together. */
import { useStore } from "@nanostores/react";

import { distanceText } from "@/components/EndgameBanner";
import { ChevronRight, Flag } from "@/components/icons";
import { hider } from "@/lib/hider";
import {
    seekerDistances,
    type SeekerGroup,
    seekerTeams,
} from "@/lib/seekersOnMap";
import { clockTick, endgame, serverNow } from "@/lib/share/endgame";
import { players } from "@/lib/share/gameRoom";
import { cn } from "@/lib/utils";

import { PlayerMarkers } from "./markers";
import { firstCells, restText } from "./seekerCellTexts";

/** The groups as they are now; null without a station or without seekers. */
export const useSeekerGroups = () => {
    const state = useStore(hider);
    const everyone = useStore(players);
    const inside = new Set(useStore(endgame).map((s) => s.clientId));
    useStore(clockTick);
    const found = seekerDistances(everyone, state, serverNow());
    if (!state.enabled || !found?.seekers.length) return null;
    return { from: found.from, groups: seekerTeams(found.seekers, inside) };
};

const LOOK = {
    zone: "border-ring bg-accent",
    fresh: "border-transparent bg-muted",
    old: "border-dashed border-input",
    none: "border-dashed border-input",
};

const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** The way to those who have no cell of their own. */
const More = ({
    rest,
    onOpen,
}: {
    rest: { seekers: number; inZone: number };
    onOpen?: () => void;
}) => {
    const { title, hint } = restText(rest);
    const Box = onOpen ? "button" : "div";
    return (
        <Box
            {...(onOpen && { type: "button", onClick: onOpen })}
            className={cn(
                "mt-1 flex min-h-[44px] w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[15px] font-semibold",
                onOpen && "hover:bg-accent",
                onOpen && FOCUS,
            )}
        >
            <span className="min-w-0 flex-1">{title}</span>
            {hint && (
                <span className="flex items-center gap-1 text-[13px]">
                    <Flag aria-hidden className="size-3.5 shrink-0" />
                    {hint}
                </span>
            )}
            {onOpen && (
                <ChevronRight
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground"
                />
            )}
        </Box>
    );
};

export const SeekerCells = ({
    groups,
    onOpen,
}: {
    groups: SeekerGroup[];
    /** Tapping a cell; not for those without a location. */
    onOpen?: () => void;
}) => {
    const { cells, rest } = firstCells(groups);
    return (
        <>
            <ul
                aria-label="Seekers"
                className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-1"
            >
                {cells.map(({ key, group, names, state, note, wide }) => {
                    const opens = !!onOpen && state !== "none";
                    const Cell = opens ? "button" : "div";
                    const gone = state === "old" || state === "none";
                    const inside = (
                        <>
                            <Flag
                                aria-hidden
                                className={cn(
                                    "shrink-0",
                                    wide ? "size-4" : "size-3.5",
                                )}
                            />
                            In your zone
                        </>
                    );
                    return (
                        <li
                            key={key}
                            className={cn(
                                "flex min-w-0",
                                wide && "col-span-full",
                            )}
                        >
                            <Cell
                                {...(opens && {
                                    type: "button",
                                    onClick: onOpen,
                                })}
                                className={cn(
                                    "flex min-h-[52px] w-full min-w-0 items-center gap-2 rounded-md border-2 px-2 py-1 text-left max-[359px]:gap-1 max-[359px]:px-1",
                                    LOOK[state],
                                    opens && FOCUS,
                                    opens &&
                                        state !== "zone" &&
                                        "hover:bg-accent",
                                )}
                            >
                                <PlayerMarkers
                                    names={names}
                                    old={gone}
                                    max={wide ? 4 : names.length > 2 ? 1 : 2}
                                />
                                <span className="min-w-0 flex-1 leading-tight">
                                    {group.metres !== null && (
                                        <span
                                            className={cn(
                                                "block whitespace-nowrap text-[19px] font-semibold leading-tight tabular-nums",
                                                gone && "text-muted-foreground",
                                            )}
                                        >
                                            {distanceText(group.metres)}
                                        </span>
                                    )}
                                    {state === "zone" && !wide ? (
                                        <span className="flex items-center gap-1 text-xs font-semibold tracking-tight">
                                            <span className="sr-only">
                                                {note}
                                            </span>
                                            {inside}
                                        </span>
                                    ) : (
                                        <span
                                            className={cn(
                                                "block break-words tabular-nums text-muted-foreground",
                                                state === "none"
                                                    ? "text-[13px]"
                                                    : "text-xs",
                                            )}
                                        >
                                            {note}
                                        </span>
                                    )}
                                </span>
                                {wide && state === "zone" && (
                                    <span className="flex items-center gap-1 text-[15px] font-semibold">
                                        {inside}
                                    </span>
                                )}
                                {wide && state === "fresh" && (
                                    <span className="text-right text-[13px] text-muted-foreground">
                                        Outside your zone
                                    </span>
                                )}
                            </Cell>
                        </li>
                    );
                })}
            </ul>
            {rest && <More rest={rest} onOpen={onOpen} />}
        </>
    );
};
