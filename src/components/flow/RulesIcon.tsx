import { BookOpen } from "@/components/icons";
import { openRulebook } from "@/components/rulebook/Rulebook";

/** A book at the end of a heading; its margins keep the row as low as before. */
export const RulesIcon = ({ section }: { section: string }) => (
    <button
        type="button"
        aria-label="Rules"
        title="Rules"
        className="-my-2.5 flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={(event) => {
            event.stopPropagation();
            openRulebook(section);
        }}
    >
        <BookOpen aria-hidden className="size-4" />
    </button>
);
