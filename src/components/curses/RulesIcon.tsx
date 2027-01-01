import { BookOpen } from "@/components/icons";
import { openRulebook, rulebookAt } from "@/components/rulebook/Rulebook";

const open = (section: string) => {
    if (rulebookAt.get() === null) return openRulebook(section);
    // Already open below this sheet: opened again, it comes on top
    rulebookAt.set(null);
    setTimeout(() => openRulebook(section));
};

/** The rules of one topic, for the end of a heading. */
export const RulesIcon = ({ section }: { section: string }) => (
    <button
        type="button"
        aria-label="Rules"
        onClick={() => open(section)}
        className="-my-2 flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
        <BookOpen aria-hidden className="size-5" />
    </button>
);
