import { useStore } from "@nanostores/react";
import { useRef, useState } from "react";
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import { panel, panelSize, showQuestion } from "@/lib/appearance";
import { questions, showTutorial, updateQuestionData } from "@/lib/context";
import { isLocked } from "@/lib/game/ledger";
import { hider } from "@/lib/hider";
import { copyQuestion } from "@/lib/share/compare";
import { startComparison } from "@/lib/share/compareSession";
import type { Role } from "@/lib/share/gameRoom";
import { dismissIncoming, incoming } from "@/lib/share/incoming";
import type { AnswerLinkData, OpenedLink } from "@/lib/share/links";
import { type MapState, replaceMap } from "@/lib/share/mapState";
import { forgetChoice } from "@/lib/share/roomChoice";
import { joinRoom, room, roomStatus } from "@/lib/share/roomSession";
import { questionTitle } from "@/lib/share/send";
import { answerChoices } from "@/maps/answers";
import { questionHash } from "@/maps/hiderAnswer";
import type { Question } from "@/maps/schema";

import { Note, Problem, Sheet } from "./parts";
import { LocationField, NameField, useRoomChoice } from "./RoomChoice";

/** A join under way changes the map, so it can't be dismissed. */
let joining = false;
const dismiss = () => {
    if (!joining) dismissIncoming();
};

const Cancel = ({ label = "Cancel" }: { label?: string }) => (
    <Button
        type="button"
        variant="ghost"
        className="h-11"
        onClick={dismissIncoming}
    >
        {label}
    </Button>
);

const Title = ({ children }: { children: string }) => (
    <h2 className="text-[17px] font-semibold">{children}</h2>
);

const MapChoice = ({ state }: { state: MapState }) => {
    const $room = useStore(room);
    const locked = useStore(isLocked);
    const count = state.questions.length;
    return (
        <>
            <Title>Someone sent you a map</Title>
            <p className="text-[15px] tabular-nums">
                It has {count} {count === 1 ? "question" : "questions"}. Nothing
                changes until you choose.
            </p>
            <Button
                type="button"
                className="h-11"
                onClick={() => {
                    startComparison(state);
                    panel.set("share");
                    dismissIncoming();
                }}
            >
                Compare with mine
            </Button>
            <Button
                type="button"
                variant="outline"
                className="h-11"
                disabled={locked}
                onClick={() => {
                    replaceMap(state);
                    dismissIncoming();
                    toast.info(
                        "Map replaced. Undo it in Game, under Share or save map.",
                    );
                }}
            >
                Replace mine
            </Button>
            {locked ? (
                <Note>
                    It would replace this game&apos;s questions, so only after
                    the round.
                </Note>
            ) : (
                $room && <Note>Replacing your map leaves the live room.</Note>
            )}
            <Cancel />
        </>
    );
};

const QuestionOffer = ({ question }: { question: Question }) => {
    const $questions = useStore(questions);
    const $room = useStore(room);
    const $hider = useStore(hider);
    const exists = $questions.some((q) => q.key === question.key);
    if ($room && $hider.enabled) {
        return (
            <>
                <Title>{questionTitle(question)}</Title>
                <p className="text-[15px]">
                    In a live room, questions reach you once the seekers submit
                    them.
                </p>
                <Cancel label="Close" />
            </>
        );
    }
    return (
        <>
            <Title>{questionTitle(question)}</Title>
            <p className="text-[15px]">
                {exists
                    ? "You already have this question. Update it with theirs?"
                    : "Someone sent you this question."}
            </p>
            <Button
                type="button"
                className="h-11"
                onClick={() => {
                    copyQuestion(question);
                    dismissIncoming();
                    if (hider.get().enabled) {
                        showQuestion(question.key, "questions");
                    } else {
                        toast.success(
                            exists ? "Question updated." : "Question added.",
                        );
                    }
                }}
            >
                {exists ? "Update" : "Add to my map"}
            </Button>
            <Cancel />
        </>
    );
};

const AnswerOffer = ({ answer }: { answer: AnswerLinkData }) => {
    const $questions = useStore(questions);
    const [state, setState] = useState<"idle" | "busy" | string>("idle");
    const question = $questions.find((q) => q.key === answer.questionKey);
    const changed = question && questionHash(question) !== answer.questionHash;

    const apply = async () => {
        setState("busy");
        try {
            const choice = (await answerChoices(question!)).find(
                (x) => x.id === answer.answerId,
            );
            if (!choice) {
                setState("This answer no longer fits the question.");
                return;
            }
            updateQuestionData(answer.questionKey, choice.patch);
            dismissIncoming();
            showQuestion(answer.questionKey, "questions");
        } catch {
            setState(
                "Could not load the places for this question. Check your connection and try again.",
            );
        }
    };

    return (
        <>
            <Title>
                {question
                    ? `${questionTitle(question)}: ${answer.label}`
                    : `Answer: ${answer.label}`}
            </Title>
            {!question && (
                <Problem>
                    The question this answers is not on your map. Ask for a map
                    or question link first.
                </Problem>
            )}
            {changed && (
                <Problem>
                    Your question has changed since it was answered. Send it to
                    the hider again.
                </Problem>
            )}
            {state !== "idle" && state !== "busy" && <Problem>{state}</Problem>}
            {question && !changed && (
                <Button
                    type="button"
                    className="h-11"
                    disabled={state === "busy"}
                    onClick={apply}
                >
                    Apply answer
                </Button>
            )}
            <Cancel />
        </>
    );
};

const JOIN: [Role, string, string][] = [
    ["seeker", "Join as seeker", "I search"],
    ["hider", "Join as hider", "I hide"],
];

const JoinOffer = ({ id, roomKey }: { id: string; roomKey: string }) => {
    const $room = useStore(room);
    const $status = useStore(roomStatus);
    const choice = useRoomChoice();
    // Decided once: joining itself fills the map
    const [hadQuestions] = useState(() => questions.get().length > 0);
    const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
    // Another room's map would take over while a game runs here
    const locked = useStore(isLocked);
    const [leave, setLeave] = useState(false);
    const form = useRef<HTMLDivElement>(null);

    if ($room?.id === id && $status.state !== "gone" && state !== "busy") {
        return (
            <>
                <Title>You are already in this room</Title>
                <Cancel label="Close" />
            </>
        );
    }

    const named = !!choice.name.trim();
    /** Instead of the task on both buttons. */
    const missing = !named
        ? "Enter your name"
        : locked && !leave
          ? "Leave your game first"
          : null;
    const join = async (role: Role) => {
        if (missing) {
            form.current
                ?.querySelector<HTMLElement>(
                    named ? "[data-leave]" : "input:not([type=checkbox])",
                )
                ?.focus();
            return;
        }
        setState("busy");
        joining = true;
        const before = incoming.get();
        // From the tap itself, so that the browser may ask for the location
        const undo = choice.apply(role);
        try {
            await joinRoom(id, roomKey, choice.name.trim());
            forgetChoice();
            joining = false;
            // Whoever was invited wants to play now; Settings has the tour
            showTutorial.set(false);
            // Not if it was cancelled or another link came meanwhile
            if (incoming.get() === before) dismissIncoming();
            panelSize.set("half");
            panel.set(role === "hider" ? "hider" : "map");
        } catch {
            joining = false;
            undo();
            setState("failed");
        }
    };

    if (state === "busy") {
        return (
            <p role="status" className="py-4 text-center text-[17px]">
                Joining…
            </p>
        );
    }

    return (
        <div ref={form} className="flex flex-col gap-3">
            <Title>Join the game</Title>
            <NameField choice={choice} />
            <LocationField
                choice={choice}
                label="As a seeker, share my live location"
            />
            {state === "failed" && (
                <Problem>
                    Could not join. The room may have expired, or you are
                    offline. Your map is unchanged.
                </Problem>
            )}
            <div className="grid grid-cols-2 gap-2">
                {JOIN.map(([role, label, task]) => (
                    <Button
                        key={role}
                        type="button"
                        className="h-16 flex-col gap-0"
                        onClick={() => void join(role)}
                    >
                        <span className="text-[17px] font-semibold">
                            {label}
                        </span>
                        <span className="text-[13px]">{missing ?? task}</span>
                    </Button>
                ))}
            </div>
            <Note>Hiders never share their location.</Note>
            {locked && !leave && (
                <div className="flex items-center gap-2">
                    <Note>A game is running in your room.</Note>
                    <Button
                        type="button"
                        variant="outline"
                        className="h-11 shrink-0"
                        data-leave
                        onClick={() => setLeave(true)}
                    >
                        Leave it
                    </Button>
                </div>
            )}
            {hadQuestions && (
                <Note>
                    The room&apos;s map replaces yours. You can restore yours in
                    Game, under Share or save map.
                </Note>
            )}
            <Cancel />
        </div>
    );
};

const Offer = ({ opened }: { opened: OpenedLink }) => {
    switch (opened.kind) {
        case "map":
            return <MapChoice state={opened.state} />;
        case "question":
            return <QuestionOffer question={opened.question} />;
        case "answer":
            return <AnswerOffer answer={opened} />;
        case "room":
            return <JoinOffer id={opened.id} roomKey={opened.key} />;
    }
};

export const IncomingSheet = () => {
    const $incoming = useStore(incoming);
    if (!$incoming) return null;
    return (
        <Sheet label="Opened link" onDismiss={dismiss}>
            {$incoming.status === "loading" && (
                <>
                    <p role="status" className="text-[15px]">
                        Opening the link…
                    </p>
                    <Cancel />
                </>
            )}
            {$incoming.status === "error" && (
                <>
                    <Problem>{$incoming.message}</Problem>
                    <Cancel label="Close" />
                </>
            )}
            {$incoming.status === "ready" && (
                <Offer opened={$incoming.opened} />
            )}
        </Sheet>
    );
};
