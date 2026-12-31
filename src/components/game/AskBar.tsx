/** Changes to a running game: to be asked for, or waiting for a yes or no. */
import { useStore } from "@nanostores/react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import { Hourglass } from "@/components/icons";
import { mySide } from "@/lib/game/clock";
import { isLocked, requests } from "@/lib/game/ledger";
import { askProposals, dropProposals, proposals } from "@/lib/game/proposals";
import { withdrawRequest } from "@/lib/game/requests";
import { hider } from "@/lib/hider";
import { cn } from "@/lib/utils";

const useAsking = () => {
    const locked = useStore(isLocked);
    const draft = Object.entries(useStore(proposals));
    const side = mySide(useStore(hider).enabled);
    const waiting = useStore(requests).filter(
        (r) =>
            (r.type === "rules" || r.type === "setup") &&
            r.state === "open" &&
            r.by === side,
    );
    return {
        draft,
        side,
        waiting,
        any: locked && draft.length + waiting.length > 0,
    };
};

/** The bar at the bottom of a page, or nothing. */
export const useAskBar = () =>
    useAsking().any ? <AskBar className="rounded-none border-0" /> : undefined;

export const AskBar = ({ className }: { className?: string }) => {
    const { draft, side, waiting, any } = useAsking();
    const other = side === "hiders" ? "seekers" : "hiders";
    if (!any) return null;
    return (
        <div
            className={cn(
                "flex max-h-[45dvh] flex-col gap-1 overflow-y-auto rounded-md border-2 border-primary bg-card p-2 text-card-foreground",
                className,
            )}
        >
            {waiting.map((r) => (
                <div
                    key={r.id}
                    role="status"
                    className="flex items-center gap-2 pl-2"
                >
                    <Hourglass aria-hidden className="size-4 shrink-0" />
                    <p className="min-w-0 flex-1 break-words text-[13px]">
                        {r.label}. Waiting for the {other}.
                    </p>
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0 text-[13px]")}
                        onClick={() => withdrawRequest(r.id)}
                    >
                        Withdraw
                    </button>
                </div>
            ))}
            {draft.length > 0 && (
                <>
                    <ul className="px-2 text-[13px] font-semibold">
                        {draft.map(([key, { label }]) => (
                            <li key={key} className="break-words">
                                {label}
                            </li>
                        ))}
                    </ul>
                    <div className="grid grid-cols-2 gap-1">
                        <button
                            type="button"
                            className={primaryClass}
                            onClick={askProposals}
                        >
                            Ask the {other}
                        </button>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={dropProposals}
                        >
                            Cancel
                        </button>
                    </div>
                </>
            )}
        </div>
    );
};
