/** Search by name or line, with its sign. */
import { inputClass } from "@/components/hider/styles";
import { Search } from "@/components/icons";
import { cn } from "@/lib/utils";

export const SearchField = ({
    label,
    value,
    onChange,
    className,
}: {
    /** For screen readers. */
    label: string;
    value: string;
    onChange: (value: string) => void;
    className?: string;
}) => (
    <span className={cn("relative block min-w-0", className)}>
        <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
            type="search"
            className={cn(inputClass, "pl-9")}
            placeholder="Name or line"
            aria-label={label}
            value={value}
            onChange={(e) => onChange(e.target.value)}
        />
    </span>
);
