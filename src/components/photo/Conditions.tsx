import { useState } from "react";

import { TEXT_BUTTON } from "@/components/cards/shared";
import { RulebookButton } from "@/components/rulebook/Rulebook";
import { PHOTO_GENERAL, type PhotoRule } from "@/lib/game/photoRules";
import { cn } from "@/lib/utils";

/** What the photo must show, in as little space as possible. */
export const Musts = ({ rule }: { rule: PhotoRule }) => (
    <p className="text-[13px]">
        {rule.must.join(" · ")}
        {rule.note && ` (${rule.note})`}
    </p>
);

export const Conditions = ({ rule }: { rule: PhotoRule }) => (
    <div className="flex flex-col gap-1">
        <Musts rule={rule} />
        <p className="text-[13px] text-muted-foreground">
            {PHOTO_GENERAL.join(". ")}.
        </p>
    </div>
);

/** A row of buttons, and below it a link which opens the rules. */
export const RulesRow = ({
    rule,
    children,
}: {
    rule: PhotoRule | undefined;
    children?: React.ReactNode;
}) => {
    const [open, setOpen] = useState(false);
    return (
        <>
            <div className="flex flex-wrap gap-2 empty:hidden [&>button]:flex-1">
                {children}
            </div>
            <button
                type="button"
                aria-expanded={open}
                className={cn(TEXT_BUTTON, "min-h-11")}
                onClick={() => setOpen(!open)}
            >
                {open ? "Hide rules" : "Photo rules"}
            </button>
            {open && (
                <>
                    {rule && <Conditions rule={rule} />}
                    <RulebookButton
                        section="photo"
                        className="self-start font-normal"
                    />
                </>
            )}
        </>
    );
};
