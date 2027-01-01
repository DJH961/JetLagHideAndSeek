/** One question of the book, chosen from a list by category. */
import { useStore } from "@nanostores/react";

import { useEdition } from "@/components/cards/shared";
import { inputClass } from "@/components/hider/styles";
import { catalog } from "@/lib/game/catalog";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import { QUESTION_LABELS } from "@/lib/questionStyle";

const NAMES = { ...QUESTION_LABELS, photo: "Photo" };

const typeOf = (subject: string) => subject.split(":")[0];

export const QuestionSelect = ({
    label,
    value,
    onChange,
    without = [],
    not,
}: {
    label: string;
    value: string;
    onChange: (subject: string) => void;
    /** Categories already taken. */
    without?: string[];
    /** One question which cannot be chosen. */
    not?: string;
}) => {
    const rules = useStore(houseRules);
    const entries = catalog(
        useEdition(),
        useStore(sizeNow),
        undefined,
        rules.photos,
        rules,
    );
    const taken = without.filter(Boolean).map(typeOf);
    const types = [...new Set(entries.map((e) => e.type))].filter(
        (type) => !taken.includes(type),
    );
    return (
        <select
            className={inputClass}
            aria-label={label}
            value={value}
            onChange={(e) => onChange(e.target.value)}
        >
            <option value="">{label}</option>
            {types.map((type) => (
                <optgroup key={type} label={NAMES[type]}>
                    {entries
                        .filter((e) => e.type === type && e.subject !== not)
                        .map((e) => (
                            <option key={e.subject} value={e.subject}>
                                {NAMES[type]}: {e.name.replace(/^.*?: /, "")}
                            </option>
                        ))}
                </optgroup>
            ))}
        </select>
    );
};

/** Curses for which a question is chosen which never leaves this phone. */
export const SECRET: Record<string, string> = {
    "gilded-inquiry": "Secret question, stays on this phone",
    soothsayer: "Your prediction, stays on this phone",
};
