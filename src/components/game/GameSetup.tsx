/** All that the players agree on before a round; also without a room. */
import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { PrepareAreaButton } from "@/components/PrepareAreaButton";
import { Row, Section } from "@/components/settingsParts";
import { RawInput } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { UnitSelect } from "@/components/UnitSelect";
import { StationSetupPanel } from "@/components/ZoneSidebar";
import { applyEdition, applyGameSize } from "@/lib/applyEdition";
import { hidingRadius, hidingRadiusUnits } from "@/lib/context";
import { type Edition, edition, EDITIONS, type GameSize } from "@/lib/edition";
import { isLocked, sizeNow } from "@/lib/game/ledger";
import { dropProposal, proposals, propose } from "@/lib/game/proposals";
import { radiusText } from "@/lib/game/setupChange";
import { SETUP_SECTIONS } from "@/lib/gameTab";

import { AskBar } from "./AskBar";
import { HouseRules } from "./HouseRules";

const RadiusInput = () => {
    const $radius = useStore(hidingRadius);
    const $unit = useStore(hidingRadiusUnits);
    const locked = useStore(isLocked);
    const asked = useStore(proposals).radius?.change.records?.radius as
        | { value: number; unit: typeof $unit }
        | undefined;
    const [draft, setDraft] = useState(String($radius));

    useEffect(() => {
        setDraft(String($radius));
    }, [$radius]);

    const ask = (value: number, unit: typeof $unit) => {
        if (value === $radius && unit === $unit) return dropProposal("radius");
        propose(
            "radius",
            `Hiding radius: ${radiusText($radius, $unit)} to ${radiusText(value, unit)}`,
            { records: { radius: { value, unit } } },
        );
    };

    const commit = () => {
        const value = Number(draft.replace(",", "."));
        const valid =
            draft.trim() !== "" && Number.isFinite(value) && value >= 0;
        // Stays until agreed to
        if (locked || !valid) setDraft(String($radius));
        if (!valid || draft === String($radius)) return;
        if (locked) ask(value, asked?.unit ?? $unit);
        else hidingRadius.set(value);
    };

    return (
        <div className="flex shrink-0 gap-2">
            <RawInput
                aria-label="Hiding zone radius"
                inputMode="decimal"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => e.key === "Enter" && commit()}
                className="w-16 tabular-nums"
            />
            <div className="w-28">
                <UnitSelect
                    unit={$unit}
                    onChange={(unit) =>
                        locked
                            ? ask(asked?.value ?? $radius, unit)
                            : hidingRadiusUnits.set(unit)
                    }
                />
            </div>
        </div>
    );
};

const NAMES = {
    metric: "Metric",
    imperial: "Imperial",
    small: "Small",
    medium: "Medium",
    large: "Large",
};

/** Edition or size during a game, with the radius which comes with it. */
const askSize = (key: "size" | "edition", value: Edition | GameSize) => {
    const now = {
        edition: edition.get() ?? "metric",
        size: sizeNow.get(),
    };
    if (value === now[key]) return dropProposal(key);
    const next = { ...now, [key]: value } as typeof now;
    const radius = EDITIONS[next.edition].hidingRadius[next.size];
    propose(
        key,
        `${key === "size" ? "Game size" : "Edition"}: ${NAMES[now[key]]} to ${NAMES[value]}, radius ${radiusText(hidingRadius.get(), hidingRadiusUnits.get())} to ${radiusText(radius.value, radius.unit)}`,
        { records: { [key]: value } },
    );
};

/** Its sections have their own padding, hence the margins. */
export const GameSetup = () => {
    const locked = useStore(isLocked);
    const $edition = useStore(edition);
    const $size = useStore(sizeNow);
    return (
        <div className="-mx-3 -mt-2">
            {locked && (
                <p className="px-4 pt-3 text-[13px] text-muted-foreground">
                    A game is running, so the other side has to agree to a
                    change.
                </p>
            )}
            <Section title="Size and area">
                <div className="divide-y">
                    <Row label="Edition">
                        <Segmented
                            label="Edition"
                            value={$edition}
                            options={[
                                { value: "metric", label: "Metric" },
                                { value: "imperial", label: "Imperial" },
                            ]}
                            onChange={(value) =>
                                locked
                                    ? askSize("edition", value)
                                    : applyEdition(value)
                            }
                            className="shrink-0"
                        />
                    </Row>
                    <Row label="Game size">
                        <Segmented
                            label="Game size"
                            value={$size}
                            options={[
                                { value: "small", label: "Small" },
                                { value: "medium", label: "Medium" },
                                { value: "large", label: "Large" },
                            ]}
                            onChange={(value) =>
                                locked
                                    ? askSize("size", value)
                                    : applyGameSize(value)
                            }
                            className="shrink-0"
                        />
                    </Row>
                    <Row label="Hiding zone radius">
                        <RadiusInput />
                    </Row>
                </div>
                <PrepareAreaButton />
            </Section>
            <Section title={<span id={SETUP_SECTIONS.stations}>Stations</span>}>
                <StationSetupPanel />
            </Section>
            <HouseRules />
            <AskBar className="sticky bottom-0 z-10 mx-2" />
        </div>
    );
};
