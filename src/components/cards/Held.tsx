/** What another seeker is changing right now is theirs until they let go. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { touch, touches } from "@/lib/share/drafting";
import { cn } from "@/lib/utils";

import { holderOf, looking, playerColor } from "./holding";

/** Who holds one control of a question, if not me. */
export const useHolder = (questionKey: number, control: string) => {
    const all = useStore(touches);
    return holderOf(all, questionKey, control);
};

export const Held = ({
    questionKey,
    control,
    className,
    children,
}: {
    questionKey: number;
    control: string;
    className?: string;
    children: React.ReactNode;
}) => {
    const holder = useHolder(questionKey, control);
    // Taken over, until they touch it again
    const [taken, setTaken] = useState(0);
    const [asking, setAsking] = useState(false);
    const by = holder && holder.at > taken ? holder : null;
    const onlyLooking = useStore(looking) === questionKey;
    const use = () => {
        if (!by) touch(questionKey, control);
    };
    return (
        <div
            className={cn("relative", className, onlyLooking && "opacity-80")}
            inert={onlyLooking}
            onPointerDownCapture={use}
            onKeyDownCapture={use}
        >
            {children}
            {by && (
                <button
                    type="button"
                    aria-label={`${by.name} is changing this. Take over`}
                    className="absolute inset-0 z-10 flex items-center justify-center rounded-md bg-background/60"
                    onClick={(event) => {
                        event.stopPropagation();
                        if (!asking) return setAsking(true);
                        setAsking(false);
                        setTaken(by.at);
                        touch(questionKey, control);
                    }}
                    onBlur={() => setAsking(false)}
                >
                    <span
                        className="max-w-full truncate rounded-md px-2 py-0.5 text-[13px] font-semibold text-white"
                        style={{ backgroundColor: playerColor(by.name) }}
                    >
                        {asking ? "Take over" : by.name}
                    </span>
                </button>
            )}
        </div>
    );
};
