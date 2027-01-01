/** For seekers: a Trickster lets the hiders lie on this answer. */
import { useStore } from "@nanostores/react";

import { VenetianMask } from "@/components/icons";
import { cursedBy } from "@/lib/game/curseEffects";
import { asks, curses } from "@/lib/game/ledger";
import { hider } from "@/lib/hider";

export const TrickMark = ({ askKey }: { askKey: number }) => {
    useStore(curses);
    useStore(asks);
    const hiding = useStore(hider).enabled;
    if (hiding || !cursedBy("trickster", askKey)) return null;
    return (
        <p className="flex items-center gap-2 text-[13px] font-semibold">
            <VenetianMask aria-hidden className="size-4 shrink-0" />
            May be untrue
        </p>
    );
};
