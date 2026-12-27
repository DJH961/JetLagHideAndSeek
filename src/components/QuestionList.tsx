import { useStore } from "@nanostores/react";

import { autoSave, questions, save, triggerLocalRefresh } from "@/lib/context";
import { hider } from "@/lib/hider";
import { type Stage, stageOf, visibleTo } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import type { Question } from "@/maps/schema";

import { adding, AddQuestion, AddQuestionButton } from "./AddQuestionDialog";
import { BUTTON } from "./cards/shared";
import { NewRoundButton } from "./NewRound";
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

/** By stage, with headings when there is more than one. */
const grouped = (list: Question[], isHider: boolean) => {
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
            list: list.filter((q) => stageOf(q) === stage),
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
        ...(stage === "submitted"
            ? [...list].sort((a, b) => submittedAt(b) - submittedAt(a))
            : list
        ).map(card),
    ]);
};

export const QuestionList = () => {
    useStore(triggerLocalRefresh);
    const $questions = useStore(questions);
    const $autoSave = useStore(autoSave);
    const inRoom = !!useStore(room);
    const isHider = useStore(hider).enabled;
    const hiding = inRoom && isHider;
    // Hidden, not removed: the cards keep their state
    const picking = useStore(adding) && !hiding;
    const list = hiding
        ? $questions.filter((q) => visibleTo("hider", q))
        : $questions;

    return (
        <div className="flex min-h-full flex-col bg-background text-foreground">
            <div
                data-tutorial-id="question-list"
                hidden={picking}
                className="flex-1"
            >
                {list.length === 0 && (
                    <>
                        <p className="p-4 text-[15px]">
                            {hiding
                                ? "No questions yet. Questions appear here once the seekers submit them."
                                : "No questions yet. Add the first one, or press and hold on the map."}
                        </p>
                        <AddQuestionButton />
                    </>
                )}
                {inRoom ? grouped(list, isHider) : list.map(card)}
                {$questions.length > 0 && (
                    <div className="px-2 py-2">
                        <NewRoundButton className="w-full" />
                    </div>
                )}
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
