/** Before a question goes out whose pin is not where the seekers are. */
import { useStore } from "@nanostores/react";

import { distanceText } from "@/components/EndgameBanner";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { TriangleAlert, X } from "@/components/icons";
import { Note, Sheet } from "@/components/share/parts";
import { offPins } from "@/lib/game/ledger";
import { askThere, pinOffAsk } from "@/lib/game/pinCheck";
import { room } from "@/lib/share/roomSession";

import { IconTile } from "./Line";

/** For hiders, on the question itself. */
export const PinOffNote = ({ askKey }: { askKey: number }) => {
    const metres = useStore(offPins).get(askKey);
    if (!metres) return null;
    return (
        <p className="flex items-start gap-1.5 text-[13px] leading-snug">
            <TriangleAlert
                className="mt-px size-4 shrink-0 text-destructive"
                aria-hidden
            />
            <span>
                <b>Pin is off.</b> When they asked, the seekers&apos; GPS was{" "}
                {distanceText(metres)} from it.
            </span>
        </p>
    );
};

export const PinOffSheet = () => {
    const open = useStore(pinOffAsk);
    const inRoom = !!useStore(room);
    if (!open) return null;
    const close = () => pinOffAsk.set(null);
    const later = inRoom && open.later;
    return (
        <Sheet label="The pin is not where you are" onDismiss={close}>
            <div className="flex items-center gap-3">
                <IconTile Icon={TriangleAlert} tone="warn" />
                <h2 className="min-w-0 flex-1 font-show text-[17px] leading-tight">
                    Pin is {distanceText(open.metres)} away
                </h2>
                <button
                    type="button"
                    aria-label="Close"
                    className="-m-2 flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={close}
                >
                    <X aria-hidden className="size-5" />
                </button>
            </div>
            <p className="text-[15px] leading-snug">
                GPS sees no seeker there, and questions are asked from where you
                are.
                {inRoom &&
                    " If you ask anyway, the hiders see how far off it is."}
            </p>
            {later && (
                <Note>
                    The app can ask by itself once you or another seeker is
                    there. Keep it open on the way.
                </Note>
            )}
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => {
                        close();
                        open.go();
                    }}
                >
                    Ask anyway
                </button>
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => {
                        close();
                        if (later) askThere(open.key);
                    }}
                >
                    {later ? "Ask when I get there" : "Check the pin"}
                </button>
            </div>
        </Sheet>
    );
};
