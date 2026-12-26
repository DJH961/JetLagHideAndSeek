import { useStore } from "@nanostores/react";
import { ChevronsDownUp, ChevronsUpDown } from "lucide-react";

import { autoSave, questions, save, triggerLocalRefresh } from "@/lib/context";

import { AddQuestion } from "./AddQuestionDialog";
import { BUTTON } from "./cards/shared";
import {
    MatchingQuestionComponent,
    MeasuringQuestionComponent,
    RadiusQuestionComponent,
    TentacleQuestionComponent,
    ThermometerQuestionComponent,
} from "./QuestionCards";

const setAllCollapsed = (collapsed: boolean) => {
    // Saved with the next change; the map doesn't care
    for (const question of questions.get()) {
        question.data.collapsed = collapsed;
    }
    triggerLocalRefresh.set(Math.random());
};

export const QuestionList = () => {
    useStore(triggerLocalRefresh);
    const $questions = useStore(questions);
    const $autoSave = useStore(autoSave);
    const allCollapsed = $questions.every((q) => q.data.collapsed);

    return (
        <div className="flex min-h-full flex-col bg-background text-foreground">
            <div data-tutorial-id="question-list" className="flex-1">
                {$questions.length >= 3 && (
                    <div className="flex justify-end px-2 pt-2">
                        <button
                            type="button"
                            className={BUTTON}
                            onClick={() => setAllCollapsed(!allCollapsed)}
                        >
                            {allCollapsed ? (
                                <ChevronsUpDown
                                    aria-hidden
                                    className="size-4"
                                />
                            ) : (
                                <ChevronsDownUp
                                    aria-hidden
                                    className="size-4"
                                />
                            )}
                            {allCollapsed ? "Expand all" : "Collapse all"}
                        </button>
                    </div>
                )}
                {$questions.length === 0 && (
                    <p className="p-4 text-[15px]">
                        No questions yet. Add the first one, or press and hold
                        on the map.
                    </p>
                )}
                {$questions.map((question) => {
                    const props = {
                        key: question.key,
                        questionKey: question.key,
                    };
                    switch (question.id) {
                        case "radius":
                            return (
                                <RadiusQuestionComponent
                                    {...props}
                                    data={question.data}
                                />
                            );
                        case "thermometer":
                            return (
                                <ThermometerQuestionComponent
                                    {...props}
                                    data={question.data}
                                />
                            );
                        case "tentacles":
                            return (
                                <TentacleQuestionComponent
                                    {...props}
                                    data={question.data}
                                />
                            );
                        case "matching":
                            return (
                                <MatchingQuestionComponent
                                    {...props}
                                    data={question.data}
                                />
                            );
                        case "measuring":
                            return (
                                <MeasuringQuestionComponent
                                    {...props}
                                    data={question.data}
                                />
                            );
                    }
                })}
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
