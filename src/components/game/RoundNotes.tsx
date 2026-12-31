/**
 * The page "Round notes": what was added to or came off the clock, and what
 * either side did against the app or the usual order. Both sides see it.
 */
import { useStore } from "@nanostores/react";

import { actionClass } from "@/components/hider/styles";
import { Flag, Hourglass, Scale, TriangleAlert } from "@/components/icons";
import { Note } from "@/components/share/parts";
import { Heading, Row, Rows } from "@/components/tabs/parts";
import {
    agreedBy,
    isAgreed,
    mySide,
    removePenalty,
    savedResult,
} from "@/lib/game/clock";
import { flags } from "@/lib/game/flags";
import {
    asks,
    gameClock,
    gameNow,
    houseRules,
    penalties,
    replies,
    results,
} from "@/lib/game/ledger";
import {
    formatClock,
    hidingTime,
    type Penalty,
    resumeOf,
} from "@/lib/game/model";
import { timeText } from "@/lib/game/rests";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { PenaltyAnswer } from "./ProposePenalty";

const useFlags = () => useStore(flags).filter((f) => f.at <= gameNow());

/** Late answers with a stopped clock, then deductions and gains. */
const useTimeChanges = () => {
    const clock = useStore(gameClock);
    const $asks = useStore(asks);
    const $replies = useStore(replies);
    const $penalties = useStore(penalties);
    const rules = useStore(houseRules);
    const saved = savedResult(clock, useStore(results));
    // Once saved they are part of the result
    if (!clock || saved) return { late: [], changes: [] };
    const now = gameNow();
    return {
        late: $asks
            .map((ask) => ({
                ask,
                resumed: resumeOf(ask, clock),
                ms: hidingTime(clock, [ask], $replies, [], now, rules).late,
            }))
            .filter((x) => x.ms > 0),
        changes: $penalties,
    };
};

/** For the cell which opens it. */
export const useNotesText = () => {
    const flagged = useFlags().length;
    const { late, changes } = useTimeChanges();
    const count = flagged + late.length + changes.length;
    return count ? `${count} ${count === 1 ? "note" : "notes"}` : "None";
};

const PenaltyRow = ({ penalty }: { penalty: Penalty }) => {
    const side = mySide(useStore(hider).enabled);
    const alone = !useStore(room);
    const label = useStore(asks).find((a) => a.key === penalty.askKey)?.label;
    const agreed = isAgreed(penalty);
    const gain = penalty.minutes < 0;
    // Only the side that loses time by it may let an agreed one go
    const removable = agreed
        ? alone || side === (gain ? "hiders" : "seekers")
        : agreedBy(penalty, side);
    const waits = !agreed && !agreedBy(penalty, side);
    return (
        <div>
            <Row
                icon={Scale}
                title={`${gain ? "+" : "-"}${Math.abs(penalty.minutes)} min, ${penalty.reason}`}
                hint={[
                    label,
                    agreed
                        ? "Agreed"
                        : waits
                          ? "Waiting for you"
                          : "Waiting for the other side",
                ]
                    .filter(Boolean)
                    .join(", ")}
                end={
                    removable && (
                        <button
                            type="button"
                            className={cn(actionClass, "text-[13px]")}
                            onClick={() => removePenalty(penalty.id)}
                        >
                            {agreed ? "Remove" : "Withdraw"}
                        </button>
                    )
                }
            />
            {waits && (
                <div className="px-4 pb-2">
                    <PenaltyAnswer penalty={penalty} />
                </div>
            )}
        </div>
    );
};

export const RoundNotes = () => {
    const all = useFlags();
    const { late, changes } = useTimeChanges();
    const side = mySide(useStore(hider).enabled);
    const numberOf = useStore(numbers);
    const time = late.length + changes.length > 0;
    return (
        <>
            {time && (
                <>
                    <Heading>Time changes</Heading>
                    <Rows label="Time changes">
                        {late.map(({ ask, ms, resumed }) => (
                            <Row
                                key={ask.key}
                                icon={Hourglass}
                                title="Late answer"
                                hint={`${ask.label}${resumed ? `, clock resumed${resumed.by && ` by ${resumed.by}`}` : ""}`}
                                value={formatClock(ms)}
                            />
                        ))}
                        {changes.map((p) => (
                            <PenaltyRow key={p.id} penalty={p} />
                        ))}
                    </Rows>
                </>
            )}
            {all.length > 0 && (
                <>
                    {time && <Heading>Notes</Heading>}
                    <Rows label="Notes">
                        {all.map((f) => (
                            <Row
                                key={f.id}
                                icon={TriangleAlert}
                                title={f.title}
                                hint={[
                                    timeText(f.at),
                                    f.by ||
                                        (f.side === side
                                            ? "Your side"
                                            : `The ${f.side}`),
                                    f.key !== undefined &&
                                        numberOf.get(f.key) &&
                                        `Question ${numberOf.get(f.key)}`,
                                    f.detail,
                                ]
                                    .filter(Boolean)
                                    .join(", ")}
                            />
                        ))}
                    </Rows>
                </>
            )}
            {!time && !all.length && (
                <Rows>
                    <Row
                        icon={Flag}
                        title="No notes in this round"
                        hint="Such as a longer hiding time, a changed role or a late answer"
                    />
                </Rows>
            )}
            <div className="px-4">
                <Note>
                    Both sides see this. A note changes nothing by itself.
                </Note>
            </div>
        </>
    );
};
