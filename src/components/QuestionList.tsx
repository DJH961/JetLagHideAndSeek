import { useStore } from "@nanostores/react";
import { computed } from "nanostores";

import { QueueNotice } from "@/components/game/QueueNotice";
import { PhotoCard } from "@/components/photo/PhotoCard";
import { autoSave, questions, save, triggerLocalRefresh } from "@/lib/context";
import { asks, gameNow, replies, second } from "@/lib/game/ledger";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { type Stage, stageOf, visibleTo } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import type { Question } from "@/maps/schema";

import { adding, AddQuestion, AddQuestionButton } from "./AddQuestionDialog";
import { BUTTON } from "./cards/shared";
import {
    MatchingQuestionComponent,
    MeasuringQuestionComponent,
    RadiusQuestionComponent,
    TentacleQuestionComponent,
    ThermometerQuestionComponent,
} from "./QuestionCards";

const card = (question: Question) => {
    switch (question.id) {
        case "radius":
            return (
                <RadiusQuestionComponent
                    key={question.key}
                    questionKey={question.key}
                    data={question.data}
                />
            );
        case "thermometer":
            return (
                <ThermometerQuestionComponent
                    key={question.key}
                    questionKey={question.key}
                    data={question.data}
                />
            );
        case "tentacles":
            return (
                <TentacleQuestionComponent
                    key={question.key}
                    questionKey={question.key}
                    data={question.data}
                />
            );
        case "matching":
            return (
                <MatchingQuestionComponent
                    key={question.key}
                    questionKey={question.key}
                    data={question.data}
                />
            );
        case "measuring":
            return (
                <MeasuringQuestionComponent
                    key={question.key}
                    questionKey={question.key}
                    data={question.data}
                />
            );
    }
};

const submittedAt = (question: Question) =>
    (question.data as { submittedAt?: number }).submittedAt ?? 0;

/** Keys of the replies the seekers may see, as text to compare. */
const revealed = computed([replies, second], (all, now) =>
    all
        .filter((r) => r.revealAt <= (now || gameNow()))
        .map((r) => r.key)
        .join(" "),
);

interface Item {
    key: number;
    /** When it was asked. */
    at: number;
    stage: Stage;
    node: React.ReactNode;
}

/** By stage, with headings when there is more than one. */
const grouped = (list: Item[], isHider: boolean) => {
    const headings: [Stage, string][] = isHider
        ? [
              ["submitted", "To answer"],
              ["answered", "Answered"],
          ]
        : [
              ["draft", "Drafts"],
              ["submitted", "Waiting for answer"],
              ["answered", "Answered"],
          ];
    const groups = headings
        .map(([stage, heading]) => ({
            stage,
            heading,
            list: list.filter((x) => x.stage === stage),
        }))
        .filter((group) => group.list.length > 0);

    // One flat list, so that a card keeps its state when it changes group
    return groups.flatMap(({ stage, heading, list }) => [
        groups.length > 1 && (
            <h3
                key={stage}
                className="px-3 pt-2 text-xs font-semibold text-muted-foreground"
            >
                {heading}
            </h3>
        ),
        ...[...list]
            .sort((a, b) =>
                stage === "submitted"
                    ? b.at - a.at
                    : stage === "answered"
                      ? a.at - b.at
                      : 0,
            )
            .map((x) => x.node),
    ]);
};

export const QuestionList = () => {
    useStore(triggerLocalRefresh);
    const $questions = useStore(questions);
    const $numbers = useStore(numbers);
    const $autoSave = useStore(autoSave);
    const inRoom = !!useStore(room);
    const isHider = useStore(hider).enabled;
    const hiding = inRoom && isHider;
    // Hidden, not removed: the cards keep their state
    const picking = useStore(adding) && !hiding;
    const list = hiding
        ? $questions.filter((q) => visibleTo("hider", q))
        : $questions;
    const photos = useStore(asks).filter((a) => a.type === "photo");
    const shown = new Set(useStore(revealed).split(" ").map(Number));
    // A veto or a randomized question is closed although it has no answer
    const closed = new Set(
        useStore(replies)
            .filter((r) => r.outcome !== "answered" && shown.has(r.key))
            .map((r) => r.key),
    );
    const items: Item[] = [
        ...list.map((q) => ({
            key: q.key,
            at: submittedAt(q),
            stage: closed.has(q.key) ? ("answered" as const) : stageOf(q),
            node: card(q),
        })),
        ...photos.map((a) => ({
            key: a.key,
            at: a.at,
            stage: shown.has(a.key)
                ? ("answered" as const)
                : ("submitted" as const),
            node: <PhotoCard key={`photo-${a.key}`} askKey={a.key} />,
        })),
    ];

    return (
        <div className="flex min-h-full flex-col bg-background text-foreground">
            <div
                data-tutorial-id="question-list"
                hidden={picking}
                className="flex-1"
            >
                {!isHider && <QueueNotice />}
                <AddQuestionButton />
                {items.length === 0 && (
                    <p className="p-4 text-[15px]">
                        {hiding
                            ? "No questions yet. Questions appear here once the seekers submit them."
                            : "No questions yet. Add the first one, or press and hold on the map."}
                    </p>
                )}
                {inRoom
                    ? grouped(items, isHider)
                    : [...items]
                          .sort(
                              (a, b) =>
                                  ($numbers.get(a.key) ?? 0) -
                                  ($numbers.get(b.key) ?? 0),
                          )
                          .map((x) => x.node)}
                {!$autoSave && (
                    <div className="px-2 py-1">
                        <button
                            type="button"
                            className={`${BUTTON} w-full font-semibold`}
                            onClick={save}
                        >
                            Save changes to the map
                        </button>
                    </div>
                )}
            </div>
            <AddQuestion />
        </div>
    );
};
