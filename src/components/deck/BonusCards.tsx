import { Note } from "@/components/share/parts";
import { kindId, kindOf } from "@/lib/game/hiderDeck";

import { GameCard } from "./GameCard";

/** The cards of the hand which count at the end. */
export const BonusCards = ({ hand }: { hand: string[] }) => {
    const bonus = hand.filter((c) => kindOf(c).type === "bonus");
    const cards = bonus.length
        ? [...bonus, ...hand.filter((c) => kindId(c) === "duplicate")]
        : [];
    return cards.length ? (
        <div className="jl-table flex flex-wrap justify-center gap-2 py-1">
            {cards.map((card) => (
                <span key={card} className="w-16">
                    <GameCard kind={kindOf(card)} />
                </span>
            ))}
        </div>
    ) : (
        <Note>No time bonus is left in your hand.</Note>
    );
};
