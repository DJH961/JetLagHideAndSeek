/** The top of the Stations, Game and Hider panels: the parts, and the rules. */
import { RulesIcon } from "./curses/RulesIcon";
import { Segmented } from "./ui/segmented";

export const PanelTabs = <T extends string>({
    label,
    value,
    options,
    onChange,
    rules,
}: {
    label: string;
    value: T;
    options: { value: T; label: string }[];
    onChange: (value: T) => void;
    /** The section of the rulebook which fits what is open. */
    rules: string;
}) => (
    <div className="flex items-center gap-1">
        <Segmented
            label={label}
            value={value}
            options={options}
            onChange={onChange}
            className="min-w-0 flex-1"
        />
        <RulesIcon section={rules} />
    </div>
);
