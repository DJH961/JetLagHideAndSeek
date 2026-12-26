import { useStore } from "@nanostores/react";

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

export const QuestionList = () => {
    useStore(triggerLocalRefresh);
    const $questions = useStore(questions);
    const $autoSave = useStore(autoSave);

    return (
        <div className="flex min-h-full flex-col bg-background text-foreground">
            <div data-tutorial-id="question-list" className="flex-1">
                {$questions.length === 0 && (
                    <p className="p-4 text-[15px]">
                        No questions yet. Add the first one, or press and hold
                        on the map.
                    </p>
                )}
                {$questions.map((question) => {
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
