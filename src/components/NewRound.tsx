import { useStore } from "@nanostores/react";
import { Flag } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { panel, panelSize } from "@/lib/appearance";
import { questions } from "@/lib/context";
import { savedResult } from "@/lib/game/clock";
import { newRound, planRole } from "@/lib/game/flow";
import { gameClock, gameOver, results, roundPlan } from "@/lib/game/ledger";
import { replaced } from "@/lib/game/replaced";
import { hider } from "@/lib/hider";
import { setHiderEnabled } from "@/lib/hiderController";
import { curseTitle } from "@/lib/questionStyle";
import { roundNews } from "@/lib/share/gameEvents";
import { type Role, shareLocation } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { Note, Sheet } from "./share/parts";
import { RoleButtons } from "./share/RoomSection";

const currentRole = (): Role => (hider.get().enabled ? "hider" : "seeker");

/** Takes the role for the round, and opens what it starts with. */
const begin = (role: Role) => {
    if (role !== currentRole()) setHiderEnabled(role === "hider");
    panelSize.set("half");
    panel.set(role === "hider" ? "hider" : "map");
};

/** A hider who becomes a seeker has to know that the location now counts. */
const ShareAsSeeker = () => {
    const sharing = useStore(shareLocation);
    if (!useStore(room)) return null;
    return (
        <label className="flex min-h-11 items-center gap-3 text-[15px]">
            <Checkbox
                className="size-5"
                checked={sharing}
                onCheckedChange={(on) => shareLocation.set(on === true)}
            />
            Share my live location
        </label>
    );
};

const RoleForRound = ({
    role,
    onChange,
}: {
    role: Role;
    onChange: (role: Role) => void;
}) => (
    <div className="flex flex-col gap-1">
        <p className="text-[15px]">In the new round I am</p>
        <RoleButtons role={role} onChoose={onChange} />
        {role === "seeker" && <ShareAsSeeker />}
    </div>
);

const ConfirmSheet = ({ onClose }: { onClose: () => void }) => {
    const gone = useStore(replaced);
    const count = useStore(questions).filter(
        (q) => !gone.has(q.key) && !curseTitle(q),
    ).length;
    const inRoom = !!useStore(room);
    const [role, setRole] = useState(currentRole);
    const clock = useStore(gameClock);
    const saved = savedResult(clock, useStore(results));
    return (
        <Sheet label="New round" onDismiss={onClose}>
            <h2 className="text-[17px] font-semibold">
                {inRoom ? "End this round for everyone?" : "Start a new round?"}
            </h2>
            <p className="text-[15px]">
                {count > 0
                    ? `${count === 1 ? "The question" : `All ${count} questions`}, the answers and the hiding place are deleted.`
                    : "The questions, answers and hiding place are deleted."}{" "}
                The game area
                {inRoom ? ", stations and players" : " and stations"} stay.
            </p>
            {clock && !saved && (
                <p className="text-[15px] font-semibold">
                    {clock.foundAt === null
                        ? "The clock is running, and its time is lost."
                        : "The time of this round is not saved and is lost."}
                </p>
            )}
            <RoleForRound role={role} onChange={setRole} />
            <div className="flex gap-2 [&>button]:h-11 [&>button]:min-w-0 [&>button]:flex-1">
                <Button type="button" variant="outline" onClick={onClose}>
                    Cancel
                </Button>
                <Button
                    type="button"
                    onClick={() => {
                        newRound();
                        begin(role);
                        onClose();
                    }}
                >
                    <Flag aria-hidden />
                    Start new round
                </Button>
            </div>
        </Sheet>
    );
};

/** Ends the round and starts the next one, after asking. */
export const NewRoundButton = ({ className }: { className?: string }) => {
    const [asking, setAsking] = useState(false);
    return (
        <>
            <Button
                type="button"
                variant="outline"
                className={cn("h-11", className)}
                onClick={() => setAsking(true)}
            >
                <Flag aria-hidden />
                New round
            </Button>
            {asking && <ConfirmSheet onClose={() => setAsking(false)} />}
        </>
    );
};

const NewsSheet = ({ by }: { by: string }) => {
    const planned = planRole(
        useStore(roundPlan),
        useStore(room)?.clientId ?? "",
    );
    const [picked, setRole] = useState<Role | null>(null);
    const role = picked ?? planned ?? currentRole();
    const close = () => roundNews.set(null);
    return (
        <Sheet label="New round" onDismiss={close}>
            <h2 className="text-[17px] font-semibold">
                {by ? `${by} started a new round` : "A new round has started"}
            </h2>
            <Note>The questions and the hiding place are cleared.</Note>
            <RoleForRound role={role} onChange={setRole} />
            <Button
                type="button"
                className="h-11"
                onClick={() => {
                    begin(role);
                    close();
                }}
            >
                Ready
            </Button>
        </Sheet>
    );
};

/** Tells about a round another player started, and asks for the role. */
export const NewRoundNews = () => {
    const news = useStore(roundNews);
    // With the whole game over, there is no next round to choose a role for
    const over = !!useStore(gameOver);
    useEffect(() => {
        if (over && news) roundNews.set(null);
    }, [over, news]);
    return news && !over ? <NewsSheet by={news.by} /> : null;
};
