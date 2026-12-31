import { useStore } from "@nanostores/react";
import { useState } from "react";

import { CircleCheck, Loader, TriangleAlert, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { questions } from "@/lib/context";
import { compareQuestions } from "@/lib/share/compare";
import {
    closeComparison,
    comparedMap,
    compareEffects,
    compareResult,
    decisions,
    effectsFor,
    removeComparison,
    runComparison,
    takeTheirs,
    undoDecision,
    zoneChecks,
} from "@/lib/share/compareSession";

import { Chosen, DifferenceCard } from "./compare/DifferenceCard";
import { LayerBar } from "./compare/LayerBar";
import { buildCards, isDecided, RANK, verdict } from "./compare/model";
import { SendBack } from "./compare/SendBack";
import { Note, Problem, Rows } from "./parts";

const ICONS = { wait: Loader, ok: CircleCheck, act: TriangleAlert };

export const CompareView = () => {
    const theirs = useStore(comparedMap);
    const mine = useStore(questions);
    const result = useStore(compareResult);
    const checks = useStore(zoneChecks);
    const effects = useStore(compareEffects);
    const sigs = useStore(effectsFor);
    const chosen = useStore(decisions);
    const [showMinor, setShowMinor] = useState(false);
    if (!theirs) return null;

    const areas = result.status === "ready" ? result.areas : null;
    const cards = buildCards(compareQuestions(mine, theirs.questions), {
        checks,
        effects,
        effectsFor: sigs,
        failed: result.status === "error",
    });
    const top = verdict({
        cards,
        decisions: chosen,
        loading: result.status === "loading",
        gameAreaDiffers: !!areas?.gameAreaDiffers,
    });
    const Icon = ICONS[top.tone];

    const minor = cards.filter(
        (card) => card.kind === "minor" && !isDecided(card, chosen),
    );
    // Choices which took theirs, as long as the question is still there
    const taken = Object.entries(chosen).flatMap(([id, decision]) => {
        if (decision.kind === "kept") return [];
        const key =
            decision.kind === "took"
                ? decision.pair.mine.key
                : decision.theirs.key;
        const question = mine.find((q) => q.key === key);
        const open = cards.some((card) => card.id === id);
        return question && !open ? [{ id, decision, question }] : [];
    });
    const minorTaken = taken.filter((x) => x.decision.rank === RANK.minor);
    const entries = [
        ...cards
            .filter((card) => card.kind !== "minor")
            .map((card) => ({
                rank: card.rank,
                node: isDecided(card, chosen) ? (
                    <Chosen
                        key={card.id}
                        id={card.id}
                        question={(card.mine ?? card.theirs)!}
                        decision={chosen[card.id]}
                    />
                ) : (
                    <DifferenceCard
                        key={card.id}
                        card={card}
                        mapData={areas?.mapData ?? null}
                    />
                ),
            })),
        ...taken
            .filter((x) => x.decision.rank !== RANK.minor)
            .map((x) => ({
                rank: x.decision.rank,
                node: <Chosen key={x.id} {...x} />,
            })),
    ].sort((a, b) => a.rank - b.rank);

    return (
        <div className="flex flex-col gap-3">
            <div className="sticky top-0 z-10 -mx-4 -mt-4 flex items-center gap-2 bg-background px-4 py-2">
                <Icon aria-hidden className="size-6 shrink-0" />
                <p
                    role="status"
                    className="min-w-0 flex-1 text-[17px] font-semibold"
                >
                    {top.text}
                </p>
                <Button
                    type="button"
                    variant="outline"
                    className="h-11 shrink-0"
                    onClick={closeComparison}
                >
                    <X aria-hidden />
                    Close
                </Button>
            </div>

            {areas && <LayerBar areas={areas} />}
            {result.status === "error" && (
                <>
                    <Problem>
                        Could not work out the areas. Check your connection and
                        try again.
                    </Problem>
                    <Button
                        type="button"
                        variant="outline"
                        className="h-11"
                        onClick={runComparison}
                    >
                        Try again
                    </Button>
                </>
            )}
            {areas?.gameAreaDiffers && (
                <Note>The two maps have different game areas.</Note>
            )}
            {areas?.approximate && (
                <Note>
                    Their area is approximate: it may use places from your game
                    area.
                </Note>
            )}

            <Rows>
                {entries.map((entry) => entry.node)}
                {minorTaken.length > 0 && (
                    <li className="flex items-center gap-2 py-2 text-[13px]">
                        <span className="min-w-0 flex-1">
                            Using their pins for {minorTaken.length}
                        </span>
                        <Button
                            type="button"
                            variant="ghost"
                            className="h-11"
                            onClick={() =>
                                minorTaken.forEach((x) => undoDecision(x.id))
                            }
                        >
                            Undo
                        </Button>
                    </li>
                )}
                {minor.length > 0 && (
                    <li className="flex flex-wrap items-center gap-2 py-2">
                        <button
                            type="button"
                            aria-expanded={showMinor}
                            onClick={() => setShowMinor(!showMinor)}
                            className="min-h-11 min-w-0 flex-1 rounded-md text-left text-[13px] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {minor.length === 1
                                ? "1 pin differs"
                                : `${minor.length} pins differ`}{" "}
                            slightly, no real effect
                        </button>
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11"
                            onClick={() =>
                                takeTheirs(
                                    minor.map((card) => card.pair!),
                                    RANK.minor,
                                )
                            }
                        >
                            Use all theirs
                        </Button>
                    </li>
                )}
                {showMinor &&
                    minor.map((card) => (
                        <DifferenceCard
                            key={card.id}
                            card={card}
                            mapData={areas?.mapData ?? null}
                        />
                    ))}
            </Rows>

            <SendBack />
            <Button
                type="button"
                variant="ghost"
                className="h-11 text-muted-foreground"
                onClick={removeComparison}
            >
                Remove their map
            </Button>
        </div>
    );
};
