import { useStore } from "@nanostores/react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { type ReactNode, useEffect, useState } from "react";

import { ChevronLeft, ChevronRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { type Panel, panel, panelSize } from "@/lib/appearance";
import { showTutorial, tutorialStep } from "@/lib/context";
import { openPage } from "@/lib/panelPages";
import { incoming } from "@/lib/share/incoming";
import { cn } from "@/lib/utils";

import { RadiusQuestionComponent } from "./QuestionCards";

interface TutorialStep {
    title: string;
    content: ReactNode;
    /** Panel that is opened for this step. */
    panel: Panel;
    /** Element to outline. */
    target?: string;
    /** Where the card sits, so it does not cover what it describes. */
    place: "top" | "center" | "bottom";
}

const byId = (id: string) => `[data-tutorial-id="${id}"]`;

const sampleQuestion = (
    <div inert className="mt-2">
        <RadiusQuestionComponent
            questionKey={-1000}
            data={{
                collapsed: false,
                hidden: false,
                drag: true,
                lat: 35.6762,
                lng: 139.6503,
                radius: 5,
                unit: "kilometers",
                color: "blue",
                within: false,
                answered: true,
            }}
        />
    </div>
);

/** The place picker opens itself in step 1. */
const STEPS: TutorialStep[] = [
    {
        title: "Hide & Seek Game Manager",
        content:
            "Set the game area, add the questions you ask, enter the answers. The map crosses out where the hider cannot be.",
        panel: "map",
        place: "center",
    },
    {
        title: "Set the game area",
        content:
            "Tap the place name at the top and search for a place. It becomes your game area, and its border and stations load by themselves. Add puts another place to it. You can also leave places out or draw your own shape.",
        panel: "map",
        target: byId("place-picker-content"),
        place: "bottom",
    },
    {
        title: "Add questions",
        content:
            "Add a question here, or long-press the map (right-click on a computer) to add one at that spot.",
        panel: "questions",
        target: byId("add-question"),
        place: "top",
    },
    {
        title: "Answer on the card",
        content: (
            <>
                Each card has location buttons and big answer buttons. Tap the
                chosen answer again to clear it. A card looks like this:
                {sampleQuestion}
            </>
        ),
        panel: "questions",
        target: byId("question-list"),
        place: "top",
    },
    {
        title: "Stations",
        content:
            "Choose at the top how the zones look on the map. Below are the stations which are still possible, by line. Which stations count is part of the set-up of a game, in the Game tab.",
        panel: "stations",
        target: byId("panel-sheet"),
        place: "top",
    },
    {
        title: "Hiding",
        content:
            "Tap Seeker at the top to become a hider. The Hideout tab appears: pick your station and exact spot to get the answer to each question. Both stay on this phone.",
        panel: "map",
        target: byId("role-switch"),
        place: "bottom",
    },
    {
        title: "Playing together",
        content:
            "In the Game tab you start or join a room and play live, as seeker or hider. A hider's spot stays on their phone. You can also send your map there, under Share or save map.",
        panel: "share",
        target: byId("panel-sheet"),
        place: "top",
    },
    {
        title: "Playing a game",
        content:
            "Once you play, the round and its clock are at the top of the Game tab. Below, Players shows who is live, and Set-up has the size, stations and house rules.",
        panel: "share",
        target: byId("panel-sheet"),
        place: "top",
    },
    {
        title: "Settings",
        content:
            "What is only for this phone: notifications, theme, location and map style. Saving to a file is under Advanced. This tutorial is here too.",
        panel: "settings",
        target: byId("panel-sheet"),
        place: "top",
    },
];

/** The outline around the described element, following it as it moves. */
const Highlight = ({ target }: { target?: string }) => {
    const [rect, setRect] = useState<DOMRect | null>(null);

    useEffect(() => {
        const update = () => {
            const box = target
                ? document.querySelector(target)?.getBoundingClientRect()
                : undefined;
            setRect(box?.height ? box : null);
        };
        update();
        const timer = window.setInterval(update, 250);
        return () => window.clearInterval(timer);
    }, [target]);

    return (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-[9999]">
            {rect ? (
                <div
                    className="absolute rounded-md border-2 border-ring shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]"
                    style={{
                        left: rect.left - 4,
                        top: rect.top - 4,
                        width: rect.width + 8,
                        height: rect.height + 8,
                    }}
                />
            ) : (
                <div className="absolute inset-0 bg-black/55" />
            )}
        </div>
    );
};

export const TutorialDialog = () => {
    // A map or room someone sent comes first; this would cover it
    const $incoming = useStore(incoming);
    const open = useStore(showTutorial) && $incoming === null;
    const $step = useStore(tutorialStep);
    const index = Math.min($step, STEPS.length - 1);
    const step = STEPS[index];
    const last = index === STEPS.length - 1;

    useEffect(() => {
        if (!open) return;
        panelSize.set("half");
        // At its first screen, which is what the text is about
        if (step.panel === "map") panel.set("map");
        else openPage(step.panel);
    }, [open, step]);

    const close = () => {
        showTutorial.set(false);
        tutorialStep.set(0);
        panel.set("map");
    };
    const go = (next: number) =>
        tutorialStep.set(Math.max(0, Math.min(next, STEPS.length - 1)));

    if (!open) return null;

    return (
        <>
            <Highlight target={step.target} />
            <AlertDialog.Root open onOpenChange={(next) => !next && close()}>
                <AlertDialog.Content
                    onKeyDown={(e) => {
                        if (e.key === "ArrowRight") go(index + 1);
                        if (e.key === "ArrowLeft") go(index - 1);
                    }}
                    className={cn(
                        "fixed inset-x-2 z-[10000] mx-auto flex max-w-md flex-col gap-3 rounded-md border bg-card p-4 text-card-foreground shadow-lg",
                        step.place === "top" &&
                            "top-[calc(env(safe-area-inset-top)+0.5rem)] max-h-[42dvh] md:left-auto md:right-4 md:top-4 md:max-h-[80dvh]",
                        step.place === "bottom" &&
                            "bottom-[calc(env(safe-area-inset-bottom)+0.5rem)] max-h-[40dvh]",
                        step.place === "center" &&
                            "top-1/2 max-h-[85dvh] -translate-y-1/2",
                    )}
                >
                    <AlertDialog.Title className="text-[17px] font-semibold">
                        {step.title}
                    </AlertDialog.Title>
                    <AlertDialog.Description asChild>
                        <div className="min-h-0 overflow-y-auto text-[15px]">
                            {step.content}
                        </div>
                    </AlertDialog.Description>
                    <div className="flex shrink-0 items-center gap-2">
                        <Button variant="ghost" onClick={close}>
                            Skip
                        </Button>
                        <span className="flex-1 text-[13px] tabular-nums text-muted-foreground">
                            {index + 1} of {STEPS.length}
                        </span>
                        <Button
                            variant="outline"
                            size="icon"
                            aria-label="Previous step"
                            disabled={index === 0}
                            onClick={() => go(index - 1)}
                        >
                            <ChevronLeft aria-hidden />
                        </Button>
                        {last ? (
                            <Button onClick={close}>Done</Button>
                        ) : (
                            <Button onClick={() => go(index + 1)}>
                                Next <ChevronRight aria-hidden />
                            </Button>
                        )}
                    </div>
                </AlertDialog.Content>
            </AlertDialog.Root>
        </>
    );
};
