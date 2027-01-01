/** Small pieces the curse sheets share. */
import { useStore } from "@nanostores/react";
import { type ReactNode, useState } from "react";

import { distanceText } from "@/components/EndgameBanner";
import { actionClass, inputClass } from "@/components/hider/styles";
import { ChevronDown } from "@/components/icons";
import { edition } from "@/lib/edition";
import { taskText } from "@/lib/game/curses";
import { forSize, type HandOver, specOf } from "@/lib/game/curseSpecs";
import { gameNow, second, sizeNow } from "@/lib/game/ledger";
import { seekerGroups } from "@/lib/game/travelAgent";
import { hider, hidesLocation } from "@/lib/hider";
import { seekerDistances, seekerTeams } from "@/lib/seekersOnMap";
import { type Player, players } from "@/lib/share/gameRoom";
import { teamText } from "@/lib/team";
import { cn } from "@/lib/utils";

/** Only when the seekers are apart: whom the curse is for. */
export const WhichSeeker = ({
    value,
    onChange,
}: {
    value?: string;
    onChange: (seeker: Player) => void;
}) => {
    useStore(second);
    const groups = seekerGroups(useStore(players), gameNow());
    if (!groups.length) return null;
    return (
        <div className="flex flex-col gap-1">
            <p className="text-[15px]">
                The seekers are apart. Where do you play it?
            </p>
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1">
                {groups.map((p) => (
                    <button
                        key={p.clientId}
                        type="button"
                        aria-pressed={p.clientId === value}
                        className={cn(
                            actionClass,
                            "aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground",
                        )}
                        onClick={() => onChange(p)}
                    >
                        <span className="truncate">{p.name || "Seeker"}</span>
                    </button>
                ))}
            </div>
        </div>
    );
};

/** Puts a sheet away while something is tapped on the map. */
export type CustomShown = (hidden: boolean) => void;

export const Fold = ({
    title,
    children,
}: {
    title: ReactNode;
    children: ReactNode;
}) => {
    const [open, setOpen] = useState(false);
    return (
        <div className="border-t border-border">
            <button
                type="button"
                aria-expanded={open}
                className="flex min-h-11 w-full items-center gap-2 text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setOpen(!open)}
            >
                <span className="min-w-0 flex-1">{title}</span>
                <ChevronDown
                    aria-hidden
                    className={cn("size-5 shrink-0", open && "rotate-180")}
                />
            </button>
            {open && children}
        </div>
    );
};

/** The finer rules of a card, folded away. */
export const FinePrint = ({ card }: { card: string | undefined }) => {
    const size = useStore(sizeNow);
    useStore(edition);
    const { details, link } = specOf(card);
    if (!details.length) return null;
    return (
        <Fold title="Rules in detail">
            <ul className="flex list-disc flex-col gap-1 pb-2 pl-5 text-[15px]">
                {details.map((line) => (
                    <li key={line}>{taskText(line, size)}</li>
                ))}
            </ul>
            {link && (
                <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(actionClass, "mb-2")}
                >
                    {link.label}
                </a>
            )}
        </Fold>
    );
};

export const HandOverFields = ({
    fields,
    values,
    onChange,
}: {
    fields: HandOver[];
    values: Record<string, string>;
    onChange: (values: Record<string, string>) => void;
}) => (
    <div className="flex flex-wrap gap-2">
        {fields.map(({ id, label, type, unit, options = [] }) => {
            const props = {
                value: values[id] ?? "",
                "aria-label": unit ? `${label}, ${unit}` : label,
                onChange: (
                    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
                ) => onChange({ ...values, [id]: e.target.value }),
            };
            return type === "choice" ? (
                <select key={id} className={inputClass} {...props}>
                    <option value="">{label}</option>
                    {options.map((option) => (
                        <option key={option}>{option}</option>
                    ))}
                </select>
            ) : (
                <label
                    key={id}
                    className="flex min-w-0 basis-full items-center gap-2 text-[15px]"
                >
                    {type === "number" && (
                        <span className="min-w-0 flex-1">{label}</span>
                    )}
                    <input
                        type={type}
                        inputMode={type === "number" ? "decimal" : undefined}
                        min={type === "number" ? 0 : undefined}
                        maxLength={80}
                        placeholder={type === "text" ? label : undefined}
                        className={cn(inputClass, type === "number" && "w-24")}
                        {...props}
                    />
                    {unit}
                </label>
            );
        })}
    </div>
);

export const PlaceHidden = () => (
    <p className="text-[15px] font-semibold">
        Your location is hidden on this phone. Show it again first, in the Hider
        panel.
    </p>
);

/** How far the seekers are now, for a card which asks for a distance. */
export const SeekersFar = ({ far }: { far: [number, number, number] }) => {
    useStore(second);
    const state = useStore(hider);
    const size = useStore(sizeNow);
    const found = seekerDistances(useStore(players), state, gameNow());
    // For screenshots nothing may tell where the hider is
    const secret = useStore(hidesLocation);
    const known = secret
        ? []
        : (found?.seekers.filter((s) => s.metres !== null) ?? []);
    const need = forSize(far, size);
    if (!known.length) {
        return (
            <p className="text-[15px]">
                Check that the seekers are at least {distanceText(need)} away.
            </p>
        );
    }
    // An old location proves nothing, neither near nor far
    const close = known.find((s) => !s.stale && s.metres! < need);
    const old = known.some((s) => s.stale);
    return (
        <p role="status" className="text-[15px]">
            {seekerTeams(known)
                .map(
                    (s) =>
                        `${teamText(s.seekers.map((x) => x.name))} ${distanceText(s.metres!)}${s.stale ? " (old)" : ""}`,
                )
                .join(", ")}{" "}
            from your {found!.from}.{" "}
            <b>
                {close
                    ? `Not far enough, it takes ${distanceText(need)}.`
                    : old
                      ? `Old location. Check that it is ${distanceText(need)}.`
                      : "Far enough."}
            </b>
        </p>
    );
};
