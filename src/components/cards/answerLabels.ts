import { currentAnswerId } from "@/maps/answers";
import { isLineQuestion, type LineData, lineText } from "@/maps/lines";
import { canBeNone, NONE_LABEL } from "@/maps/none";
import type { Question } from "@/maps/schema";

/** With "There is none" last where that can be; see `useNone`. */
export const answerOptions = (
    question: Question,
): { id: string; label: string }[] => [
    ...plainOptions(question),
    ...(canBeNone(question) ? [{ id: "none", label: NONE_LABEL }] : []),
];

const plainOptions = (question: Question): { id: string; label: string }[] => {
    const options = (...ids: string[]) =>
        ids.map((id) => ({
            id,
            label:
                id === "yes"
                    ? "Inside"
                    : id === "no"
                      ? "Outside"
                      : id[0].toUpperCase() + id.slice(1),
        }));
    switch (question.id) {
        case "radius":
            return options("yes", "no");
        case "thermometer":
            return options("warmer", "colder");
        case "matching":
            if (isLineQuestion(question)) {
                return [
                    { id: "same", label: "Yes" },
                    { id: "different", label: "No" },
                ];
            }
            return question.data.type === "same-length-station" &&
                question.data.lengthComparison
                ? options("shorter", "same", "longer")
                : options("same", "different");
        case "measuring":
            return options("closer", "further");
        case "weather":
            return options("higher", "lower");
        case "tentacles":
            return [];
    }
};

/** What is asked, for a question about the seekers' line. */
export const lineQuestionText = (data: LineData) => {
    if (!data.line) return "Can our line reach your station?";
    const text = lineText(data);
    return data.type === "same-mode"
        ? `Does a ${text.toLowerCase()} stop at your station?`
        : data.type === "same-line"
          ? `Does ${text} stop at your station?`
          : `Do any of ${text} stop at your station?`;
};

/** The saved answer in words, or null while not answered. */
export const answerText = (question: Question) => {
    const id = currentAnswerId(question);
    if (id === null) return null;
    if (question.id === "tentacles") {
        const { location } = question.data;
        return location
            ? String(location.properties.name || "Unnamed place")
            : "Not within reach";
    }
    return answerOptions(question).find((x) => x.id === id)?.label ?? id;
};
