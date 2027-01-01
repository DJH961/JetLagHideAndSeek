/** What a curse does to the game, as a few signs instead of a sentence. */
import {
    Ban,
    Check,
    Gift,
    Hourglass,
    type LucideIcon,
} from "@/components/icons";
import { cn } from "@/lib/utils";

const Fact = ({
    Icon,
    strong = false,
    children,
}: {
    Icon: LucideIcon;
    strong?: boolean;
    children: string;
}) => (
    <li
        className={cn(
            "flex min-h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-semibold tabular-nums",
            strong ? "bg-curse text-curse-foreground" : "bg-secondary",
        )}
    >
        <Icon aria-hidden className="size-4 shrink-0" />
        {children}
    </li>
);

export const CurseFacts = ({
    blocks,
    stops,
    time,
    bonus,
}: {
    blocks: boolean;
    /** What else is not allowed. */
    stops?: string;
    time: string;
    /** What the hiders get if it is not done. */
    bonus?: string;
}) => (
    <ul className="flex flex-wrap gap-1.5">
        <Fact Icon={blocks || stops ? Ban : Check} strong={blocks}>
            {blocks
                ? stops
                    ? `No questions, ${stops[0].toLowerCase()}${stops.slice(1)}`
                    : "No questions"
                : (stops ?? "Questions allowed")}
        </Fact>
        <Fact Icon={Hourglass}>{time}</Fact>
        {bonus && <Fact Icon={Gift}>{bonus}</Fact>}
    </ul>
);
