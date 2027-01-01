/** The fields for starting and joining a room. */
import { useStore } from "@nanostores/react";
import { useId } from "react";

import { HiderIcon, SeekerIcon } from "@/components/icons";
import { Checkbox } from "@/components/ui/checkbox";
import { followMe } from "@/lib/context";
import { hider } from "@/lib/hider";
import { setHiderEnabled } from "@/lib/hiderController";
import { type Role, shareLocation } from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import { choose, roomChoice } from "@/lib/share/roomChoice";
import { turnOnLocation } from "@/lib/share/seekerLocation";
import { cn } from "@/lib/utils";

import { inputClass } from "./parts";

/** Name, role and location choice for starting and joining. */
export const useRoomChoice = () => {
    const { name, role, share } = useStore(roomChoice);
    return {
        name,
        setName: (name: string) => choose({ name }),
        role,
        setRole: (role: Role) => choose({ role }),
        share,
        setShare: (share: boolean) => choose({ share }),
        shares: role === "seeker" && share,
        /** Call from the tap itself; returns how to take it back. */
        apply: (as = role) => {
            const before = hider.get().enabled;
            if (!as) return () => {};
            roomName.set(name.trim());
            setHiderEnabled(as === "hider");
            // Also counts for a hider who becomes a seeker in a later round
            if (!share) shareLocation.set(false);
            else if (as === "seeker") {
                turnOnLocation();
                // The others are on the map, so I should be as well
                followMe.set(true);
            }
            return () => setHiderEnabled(before);
        },
    };
};

const ROLES = [
    { role: "seeker", name: "Seeker", task: "I search", icon: SeekerIcon },
    { role: "hider", name: "Hider", task: "I hide", icon: HiderIcon },
] as const;

export const RoleButtons = ({
    role: chosen,
    onChoose,
}: {
    role: Role | null;
    onChoose: (role: Role) => void;
}) => (
    <div role="group" aria-label="I am" className="grid grid-cols-2 gap-1">
        {ROLES.map(({ role, name, task, icon: Icon }) => (
            <button
                key={role}
                type="button"
                aria-pressed={chosen === role}
                className={cn(
                    "flex min-h-[52px] min-w-0 items-center gap-3 rounded-md border px-3 py-1 text-left leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    chosen === role
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-card hover:bg-accent",
                )}
                onClick={() => onChoose(role)}
            >
                <Icon aria-hidden className="size-5 shrink-0" />
                <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">
                        {name}
                    </span>
                    <span className="block text-xs">{task}</span>
                </span>
            </button>
        ))}
    </div>
);

export const NameField = ({
    choice,
}: {
    choice: ReturnType<typeof useRoomChoice>;
}) => (
    <label className="flex">
        <span className="sr-only">Your name</span>
        <input
            placeholder="Your name"
            required
            maxLength={40}
            autoComplete="given-name"
            value={choice.name}
            onChange={(e) => choice.setName(e.target.value)}
            className={inputClass}
        />
    </label>
);

export const LocationField = ({
    choice,
    label = "Share my live location",
}: {
    choice: ReturnType<typeof useRoomChoice>;
    label?: string;
}) => {
    const hint = useId();
    return (
        <label className="flex min-h-11 items-start gap-3 py-1">
            <Checkbox
                className="mt-0.5 size-5"
                aria-describedby={hint}
                checked={choice.share}
                onCheckedChange={(v) => choice.setShare(v === true)}
            />
            <span className="flex flex-col text-[15px]">
                {label}
                <span id={hint} className="text-[13px] text-muted-foreground">
                    For teammates and the endgame warning.
                </span>
            </span>
        </label>
    );
};
