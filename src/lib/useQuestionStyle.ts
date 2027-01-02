import { useStore } from "@nanostores/react";

import { colorblindMode, questionColours } from "@/lib/appearance";
import { questions } from "@/lib/context";
import type { Kind } from "@/lib/kinds";
import { kindStyle, questionStyle } from "@/lib/questionStyle";
import type { Question } from "@/maps/schema";

/**
 * The colours of a question, given itself or its key. Those of its kind for a
 * photo, and without a question, as in the menus.
 */
export const useQuestionStyle = (kind: Kind, of?: Question | number) => {
    const colorblind = useStore(colorblindMode);
    useStore(questionColours);
    const list = useStore(questions);
    const question =
        typeof of === "number" ? list.find((q) => q.key === of) : of;
    return question
        ? questionStyle(question, colorblind)
        : kindStyle(kind, colorblind);
};
