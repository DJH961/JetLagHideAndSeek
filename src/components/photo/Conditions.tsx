import { useState } from "react";

import { actionClass } from "@/components/hider/styles";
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

/** A row of buttons ending in "Rules", which opens them below. */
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
            <div className="flex flex-wrap gap-2 [&>button]:flex-1">
                {children}
                <button
                    type="button"
                    aria-expanded={open}
                    className={cn(actionClass, "text-[13px]")}
                    onClick={() => setOpen(!open)}
                >
                    {open ? "Hide rules" : "Photo rules"}
                </button>
            </div>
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
