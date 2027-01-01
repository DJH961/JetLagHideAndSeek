/** For hiders only: each group of seekers, with ways to look them up. */
import { useStore } from "@nanostores/react";

import { distanceText } from "@/components/EndgameBanner";
import { GoogleMapsLink } from "@/components/GoogleMapsLink";
import { ClipboardCopy, Flag } from "@/components/icons";
import { PlayerMarkers } from "@/components/tabs/markers";
import { Row, Rows } from "@/components/tabs/parts";
import { useSeekerGroups } from "@/components/tabs/SeekerCells";
import { agoText, seekerCells } from "@/components/tabs/seekerCellTexts";
import { copyCoordinates } from "@/lib/copyCoordinates";
import { hider } from "@/lib/hider";

const iconButton =
    "inline-flex size-11 shrink-0 items-center justify-center rounded-md border border-input bg-background text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export const SeekersPage = () => {
    const seekers = useSeekerGroups();
    useStore(hider);
    if (!seekers) {
        return <p className="px-4 text-[15px]">No seekers in the room.</p>;
    }
    return (
        <>
            <p className="px-4 text-[13px] text-muted-foreground">
                From your {seekers.from}. Seekers do not see this.
            </p>
            <Rows label="Seekers">
                {seekerCells(seekers.groups).map(
                    ({ key, group, names, state }) => {
                        const all = names.join(", ");
                        const { place, metres, age } = group;
                        return (
                            <Row
                                key={key}
                                strong
                                lead={
                                    <PlayerMarkers
                                        names={names}
                                        old={state === "old" || !place}
                                        max={2}
                                    />
                                }
                                title={all}
                                hint={
                                    metres === null ? (
                                        "No location"
                                    ) : (
                                        <>
                                            {distanceText(metres)},{" "}
                                            {state === "old" && "old: "}
                                            {agoText(age)}
                                            {state === "zone" && (
                                                <span className="flex items-center gap-1 font-semibold text-foreground">
                                                    <Flag
                                                        className="size-3.5"
                                                        aria-hidden
                                                    />
                                                    In your zone
                                                </span>
                                            )}
                                        </>
                                    )
                                }
                                end={
                                    place && (
                                        <>
                                            <button
                                                type="button"
                                                aria-label={`Copy the coordinates of ${all}`}
                                                title="Copy the coordinates"
                                                className={iconButton}
                                                onClick={() =>
                                                    copyCoordinates(place)
                                                }
                                            >
                                                <ClipboardCopy
                                                    aria-hidden
                                                    className="size-4"
                                                />
                                            </button>
                                            <GoogleMapsLink
                                                at={place}
                                                name={all}
                                                className={iconButton}
                                            />
                                        </>
                                    )
                                }
                            />
                        );
                    },
                )}
            </Rows>
        </>
    );
};
