import { Square } from "lucide-react";

import { PHOTO_GENERAL, type PhotoRule } from "@/lib/game/photoRules";

export const Conditions = ({ rule }: { rule: PhotoRule }) => (
    <div className="flex flex-col gap-1">
        <ul className="flex flex-col gap-1 text-[15px]">
            {rule.must.map((item) => (
                <li key={item} className="flex items-start gap-2">
                    <Square aria-hidden className="mt-1 size-3 shrink-0" />
                    <span className="min-w-0">{item}</span>
                </li>
            ))}
        </ul>
        {rule.note && <p className="text-[13px]">{rule.note}</p>}
        <p className="text-[13px] text-muted-foreground">
            {PHOTO_GENERAL.join(". ")}.
        </p>
    </div>
);
