import { useStore } from "@nanostores/react";

import { Flag, type LucideIcon } from "@/components/icons";
import { hidingRadiusUnits, questions } from "@/lib/context";
import {
    type EndgameMark,
    guessedPhoto,
    markOfPhoto,
    markOfQuestion,
} from "@/lib/endgameMark";
import { asks } from "@/lib/game/ledger";
import { hider, hidesLocation } from "@/lib/hider";
import { searchState, sharedEndgame, stationSearch } from "@/lib/searchStation";
import { zoneRadius } from "@/lib/zoneRadius";

/** A small word beside the state of a question. */
export const FlagWord = ({
    icon: Icon,
    children,
}: {
    icon: LucideIcon;
    children: string;
}) => (
    <span className="mr-1.5 inline-flex items-center gap-1 whitespace-nowrap text-xs font-normal">
        <Icon aria-hidden className="size-3 shrink-0" />
        {children}
    </span>
);

const Mark = ({ mark }: { mark: EndgameMark }) => {
    // With the place of the question it tells where the zone is
    const hidden = useStore(hidesLocation);
    return mark && !hidden ? <FlagWord icon={Flag}>{mark}</FlagWord> : null;
};

/** That a question was asked in the endgame, small beside its state. */
export const EndgameFlag = ({ askKey }: { askKey: number }) => {
    const question = useStore(questions).find((q) => q.key === askKey);
    const state = useStore(hider);
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const search = useStore(stationSearch);
    const found = useStore(searchState);
    return question ? (
        <Mark
            mark={markOfQuestion(question, state, radius, unit, search, found)}
        />
    ) : null;
};

export const PhotoEndgameFlag = ({ askKey }: { askKey: number }) => {
    const all = useStore(asks);
    const ask = all.find((a) => a.key === askKey);
    const state = useStore(hider);
    const search = useStore(stationSearch);
    const found = useStore(searchState);
    const shared = useStore(sharedEndgame);
    if (!ask) return null;
    return (
        <Mark
            mark={
                state.enabled
                    ? markOfPhoto(ask.at, state)
                    : guessedPhoto(ask.at, search, found, shared, all)
            }
        />
    );
};
