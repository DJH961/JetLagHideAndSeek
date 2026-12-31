/** The photo of the Veto or Randomize card, as with curses. */
import { useStore } from "@nanostores/react";

import { ProofPicker } from "@/components/curses/ProofPicker";
import { Pictures } from "@/components/photo/Pictures";
import { usesDeck } from "@/lib/game/hiderDeck";
import { replies } from "@/lib/game/ledger";
import { addReplyProof, lateProofs } from "@/lib/game/proof";
import { hider } from "@/lib/hider";

import { isPlayed } from "./VetoStamp";

/** Small, a tap shows it large. */
export const ProofThumb = ({ askKey }: { askKey: number }) => {
    const told = useStore(replies).find((r) => r.key === askKey);
    if (!told?.proof || !isPlayed(told.outcome)) return null;
    return (
        <div className="w-14 shrink-0">
            <Pictures photos={[told.proof]} small />
        </div>
    );
};

/** For hiders: an upload still under way or failed, or a photo sent later. */
export const LateProof = ({ askKey }: { askKey: number }) => {
    const told = useStore(replies).find((r) => r.key === askKey);
    const hiding = useStore(hider).enabled;
    const late = useStore(lateProofs)[askKey];
    // One from the app needs no photo
    const dealt = useStore(usesDeck);
    if (!hiding || !told || told.proof || !isPlayed(told.outcome)) return null;
    if (dealt && !late) return null;
    return (
        <ProofPicker
            key={told.at}
            start={late?.at === told.at ? late : undefined}
            onPhoto={(photo) => photo && addReplyProof(askKey, told.at, photo)}
        />
    );
};
