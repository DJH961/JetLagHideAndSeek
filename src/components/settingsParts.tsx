import { Check } from "@/components/icons";
import { cn } from "@/lib/utils";

/** How a switch looks; the button is around it. */
export const SwitchMark = ({ checked }: { checked: boolean }) => (
    <span
        aria-hidden
        className={cn(
            "flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 transition-colors motion-reduce:transition-none",
            checked ? "border-primary bg-primary" : "border-input bg-muted",
        )}
    >
        <span
            className={cn(
                "flex size-5 items-center justify-center rounded-full transition-transform motion-reduce:transition-none",
                checked
                    ? "translate-x-5 bg-primary-foreground text-primary"
                    : "bg-muted-foreground",
            )}
        >
            {checked && <Check className="size-3.5" />}
        </span>
    </span>
);
