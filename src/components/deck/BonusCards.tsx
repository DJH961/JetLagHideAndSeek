import type { CSSProperties } from "react";

import { Note } from "@/components/share/parts";
import { kindId, kindOf } from "@/lib/game/hiderDeck";

import { columns } from "./CardTile";
import { GameCard } from "./GameCard";

/** The cards of the hand which count at the end. */
export const BonusCards = ({ hand }: { hand: string[] }) => {
    const bonus = hand.filter((c) => kindOf(c).type === "bonus");
    const cards = bonus.length
        ? [...bonus, ...hand.filter((c) => kindId(c) === "duplicate")]
        : [];
    return cards.length ? (
        <div
            className="jl-row py-1"
            style={
                {
                    "--cols":
                        cards.length > 5 ? columns(cards.length) : cards.length,
                    "--most": "4rem",
                } as CSSProperties
            }
        >
            {cards.map((card) => (
                <span key={card} className="min-w-0">
                    <GameCard kind={kindOf(card)} mini />
                </span>
            ))}
        </div>
    ) : (
        <Note>No time bonus is left in your hand.</Note>
    );
};
