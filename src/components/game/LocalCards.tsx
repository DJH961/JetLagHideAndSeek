/** Which of the local cards of the place the hiders may play. */
import { useStore } from "@nanostores/react";

import { boxClass, checkClass } from "@/components/hider/styles";
import { SwitchRow } from "@/components/tabs/parts";
import { houseRules } from "@/lib/game/ledger";
import { localCards, packsHere } from "@/lib/game/localCurses";
import { requestRules } from "@/lib/game/requests";
import { cn } from "@/lib/utils";

/** The heading and "All 6 on"; null where there are none. */
export const useLocalCardsText = () => {
    const cards = useStore(localCards);
    const packs = useStore(packsHere);
    const off = useStore(houseRules).cardsOff ?? [];
    if (!cards.length) return null;
    const on = cards.filter((c) => !off.includes(c.id)).length;
    const names = packs
        .filter((x) => cards.some((c) => c.pack === x.id))
        .map((x) => x.name);
    return {
        title: `${names.join(" and ")} curse cards`,
        text:
            on === cards.length
                ? `All ${on} on`
                : on
                  ? `${on} of ${cards.length} on`
                  : "Off",
    };
};

export const LocalCards = () => {
    const cards = useStore(localCards);
    const off = useStore(houseRules).cardsOff ?? [];
    const turn = (ids: string[], on: boolean, label: string) => {
        const next = off.filter((id) => !ids.includes(id));
        if (!on) next.push(...ids);
        requestRules(
            { cardsOff: next.length ? next : undefined },
            `${label}: ${on ? "on" : "off"}`,
        );
    };
    return (
        <>
            <SwitchRow
                title="Use these cards"
                hint="Hiders can play them besides the standard ones"
                checked={cards.some((c) => !off.includes(c.id))}
                onChange={(on) =>
                    turn(
                        cards.map((c) => c.id),
                        on,
                        "Local curse cards",
                    )
                }
            />
            {cards.map((card) => (
                <label key={card.id} className={cn(checkClass, "px-4")}>
                    <input
                        type="checkbox"
                        className={boxClass}
                        checked={!off.includes(card.id)}
                        onChange={(e) =>
                            turn([card.id], e.target.checked, card.name)
                        }
                    />
                    <span className="min-w-0 break-words py-1">
                        {card.name}
                    </span>
                </label>
            ))}
        </>
    );
};
