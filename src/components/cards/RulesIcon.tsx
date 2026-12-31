import { BookOpen } from "@/components/icons";
import { openRulebook } from "@/components/rulebook/Rulebook";

import { BUTTON } from "./shared";

/** The book at the end of a heading. */
export const RulesIcon = ({ section }: { section: string }) => (
    <button
        data-no-drag
        type="button"
        aria-label="Rules"
        className={`${BUTTON} min-w-11 shrink-0`}
        onClick={() => openRulebook(section)}
    >
        <BookOpen aria-hidden className="size-5" />
    </button>
);
