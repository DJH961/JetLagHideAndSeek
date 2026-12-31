/** The red bar over the top of a card while it is being sent. */
import { useSending } from "@/lib/game/sending";
import type { Sent } from "@/lib/share/handshake";

/** Put it into the top of the card, which must be positioned. */
export const SendingBar = ({
    what,
    askKey,
}: {
    what: Sent;
    askKey: number;
}) => {
    if (!useSending(what, askKey)) return null;
    return (
        // Taps go through: nothing is blocked meanwhile
        <div
            role="status"
            className="jl-sending pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-4 bg-[#ee353d] text-[17px] text-white"
        >
            <span>Sending</span>
            <span aria-hidden className="flex gap-[13px]">
                <i />
                <i />
                <i />
            </span>
        </div>
    );
};
