/** Set-up: which curses are in play, by where they come from. */
import { useStore } from "@nanostores/react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useId, useState } from "react";

import { boxClass, checkClass } from "@/components/hider/styles";
import { SwitchMark } from "@/components/settingsParts";
import { Heading, Row, Rows } from "@/components/tabs/parts";
import {
    chooseCurses,
    type CurseGroup,
    curseGroups,
} from "@/lib/game/curseGroups";
import { type CurseCard, ownCurses, taskText } from "@/lib/game/curses";
import { curseDeck, houseRules, sizeNow } from "@/lib/game/ledger";
import { requestRules } from "@/lib/game/requests";
import { openPage } from "@/lib/panelPages";
import { cn } from "@/lib/utils";

const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** What it is about; the rest is said once it is played. */
const firstSentence = (text: string) => text.replace(/([.!?]) .*$/s, "$1");

const Source = ({ group }: { group: CurseGroup }) => {
    const { id, title, hint, cards, on } = group;
    const [open, setOpen] = useState(false);
    const list = useId();
    const rules = useStore(houseRules);
    const size = useStore(sizeNow);
    const choose = (ids: string[], what: string, isOn: boolean) =>
        requestRules(
            chooseCurses(rules, group, ids),
            `${what}: ${isOn ? "on" : "off"}`,
        );
    const turn = (card: CurseCard, isOn: boolean) =>
        choose(
            isOn ? [...on, card.id] : on.filter((x) => x !== card.id),
            card.name,
            isOn,
        );
    const Arrow = open ? ChevronUp : ChevronDown;
    return (
        <div role="group" aria-label={title}>
            <div className="flex items-stretch">
                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={list}
                    className={cn(
                        "flex min-h-[52px] min-w-0 flex-1 items-center gap-3 py-2 pl-4 pr-2 text-left hover:bg-accent",
                        FOCUS,
                    )}
                    onClick={() => setOpen(!open)}
                >
                    <Arrow
                        aria-hidden
                        className="size-5 shrink-0 text-muted-foreground"
                    />
                    <span className="min-w-0 flex-1 leading-tight">
                        <span className="block break-words text-[15px] font-semibold">
                            {title}
                        </span>
                        <span className="mt-0.5 block text-[13px] tabular-nums">
                            {on.length} of {cards.length} in play
                        </span>
                        <span className="mt-0.5 block break-words text-[13px] text-muted-foreground">
                            {hint}
                        </span>
                    </span>
                </button>
                {id === "base" ? (
                    <span className="flex shrink-0 items-center px-4 text-[13px] text-muted-foreground">
                        Always
                    </span>
                ) : (
                    <button
                        type="button"
                        role="switch"
                        aria-checked={on.length > 0}
                        aria-label={title}
                        className={cn(
                            "flex shrink-0 items-center px-4 hover:bg-accent",
                            FOCUS,
                        )}
                        onClick={() =>
                            choose(
                                on.length ? [] : cards.map((c) => c.id),
                                title,
                                !on.length,
                            )
                        }
                    >
                        <SwitchMark checked={on.length > 0} />
                    </button>
                )}
            </div>
            <div id={list} hidden={!open} className="border-t bg-muted/40 py-1">
                {open &&
                    cards.map((card) => (
                        <label
                            key={card.id}
                            className={cn(
                                checkClass,
                                "items-start px-4 py-1.5",
                            )}
                        >
                            <input
                                type="checkbox"
                                className={cn(boxClass, "mt-0.5")}
                                checked={on.includes(card.id)}
                                onChange={(e) => turn(card, e.target.checked)}
                            />
                            <span className="min-w-0 break-words leading-tight">
                                <span className="block text-[15px]">
                                    {card.name}
                                </span>
                                <span className="mt-0.5 block text-[13px] text-muted-foreground">
                                    {firstSentence(taskText(card.task, size))}
                                </span>
                            </span>
                        </label>
                    ))}
            </div>
        </div>
    );
};

export const CurseChoice = () => {
    const app = !!useStore(houseRules).appCards;
    const numbered = useStore(curseDeck)?.cards.length ?? 0;
    const own = useStore(ownCurses).length;
    const yours = [
        numbered && `${numbered} numbered`,
        own && `${own} of your own`,
    ].filter(Boolean);
    return (
        <>
            <p className="px-4 pb-2 pt-3 text-[13px] text-muted-foreground">
                {app
                    ? "One of each curse in play goes into the deck of the app."
                    : "When hiders play a curse, they pick it from those in play."}{" "}
                Tap a group to see its curses. “You” in the texts are the
                seekers.
            </p>
            <Rows label="Curses in play">
                {useStore(curseGroups).map((group) => (
                    <Source key={group.id} group={group} />
                ))}
            </Rows>
            <Heading>Your own</Heading>
            <Rows>
                <Row
                    title="Own curses and card numbers"
                    hint={
                        yours.join(", ") ||
                        "Write a curse, or tell the app the numbers on your printed cards"
                    }
                    onClick={() => openPage("share", "setup-numbers")}
                />
            </Rows>
        </>
    );
};
