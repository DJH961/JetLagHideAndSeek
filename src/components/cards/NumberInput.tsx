import { useState } from "react";

import { Input } from "@/components/ui/input";

/**
 * Number field that can be emptied or half-typed while editing. Only finite
 * numbers are reported; the stored value is shown again on blur.
 */
export const NumberInput = ({
    value,
    onChange,
    ...props
}: Omit<
    React.ComponentProps<typeof Input>,
    "value" | "onChange" | "type" | "onBlur"
> & {
    value: number;
    onChange: (value: number) => void;
}) => {
    const [draft, setDraft] = useState<string | null>(null);

    return (
        <Input
            {...props}
            type="number"
            inputMode="decimal"
            value={draft ?? value}
            onChange={(e) => {
                setDraft(e.target.value);
                const next = parseFloat(e.target.value);
                if (Number.isFinite(next)) onChange(next);
            }}
            onBlur={() => setDraft(null)}
        />
    );
};
