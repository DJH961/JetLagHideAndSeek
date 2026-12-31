import { Note } from "@/components/share/parts";
import { kindId, kindOf } from "@/lib/game/hiderDeck";

import { HandTray } from "./CardTile";
import { GameCard } from "./GameCard";

/** The cards of the hand which count at the end. */
export const BonusCards = ({ hand }: { hand: string[] }) => {
    const bonus = hand.filter((c) => kindOf(c).type === "bonus");
    const cards = bonus.length
        ? [...bonus, ...hand.filter((c) => kindId(c) === "duplicate")]
        : [];
    return cards.length ? (
        <HandTray count={cards.length} only>
            {cards.map((card) => (
                <GameCard key={card} kind={kindOf(card)} mini />
            ))}
        </HandTray>
    ) : (
        <Note>No time bonus is left in your hand.</Note>
    );
};
