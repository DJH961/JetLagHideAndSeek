/**
 * The page "Set-up and house rules": who hides, what is played by, and the
 * agreement of both sides. What a cell or tile opens is a page of its own.
 */
import { useStore } from "@nanostores/react";
import * as turf from "@turf/turf";
import { Fragment, useEffect, useState } from "react";

import { useAskBar } from "@/components/game/AskBar";
import { RULE_PAGES, useRuleGroups } from "@/components/game/HouseRules";
import { Minutes } from "@/components/game/ProposePenalty";
import { useRulesInUse } from "@/components/game/SavedRules";
import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import {
    Check,
    CirclePause,
    ClipboardCheck,
    Hourglass,
    Layers,
    type LucideIcon,
    Map as MapIcon,
    MapPin,
    MessageCircleQuestion,
    Play,
    Save,
    Skull,
    Timer,
    TrainFront,
    Users,
} from "@/components/icons";
import { PreloadRow } from "@/components/PreloadRow";
import { Note, Sheet } from "@/components/share/parts";
import { StationSetupPanel } from "@/components/stations/StationSetupPanel";
import { ChoiceRow } from "@/components/tabs/ChoiceRow";
import { PlayerMarker } from "@/components/tabs/markers";
import {
    Cell,
    CellTable,
    Heading,
    NeedsYou,
    Pair,
    Row,
    Rows,
} from "@/components/tabs/parts";
import type { TabPage } from "@/components/tabs/TabPages";
import { RawInput } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { UnitSelect } from "@/components/UnitSelect";
import { applyEdition } from "@/lib/applyEdition";
import { areaLabel, readyPackOf } from "@/lib/areas";
import {
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoLocation,
    polyGeoJSON,
    trainStations,
    useCustomStations,
} from "@/lib/context";
import {
    type Distance,
    type Edition,
    edition,
    EDITIONS,
    formatDistance,
    type GameSize,
    gameSize,
} from "@/lib/edition";
import { defaultTeam, hidersNow } from "@/lib/game/clock";
import { curseGroups } from "@/lib/game/curseGroups";
import {
    agree,
    agreementState,
    distanceText,
    hidingMinutesOf,
    myRole,
    planRole,
    setupNow,
    setupSentences,
    startRound,
    stationKinds,
    takeRole,
    toggleHider,
    writePlan,
} from "@/lib/game/flow";
import {
    agreements,
    gameClock,
    houseRules,
    isLocked,
    results,
    roundPlan,
    sizeNow,
} from "@/lib/game/ledger";
import { regionalPacks } from "@/lib/game/localCurses";
import { dropProposal, proposals, propose } from "@/lib/game/proposals";
import { regionHere } from "@/lib/game/regionalGame";
import { type Preset, PRESET_NAMES, presetOf } from "@/lib/game/ruleChoices";
import { HIDING_MINUTES, regionOn } from "@/lib/game/rules";
import { applyPreset } from "@/lib/game/ruleSets";
import {
    groupSummary,
    ownChoices,
    type RuleGroupId,
} from "@/lib/game/ruleSummary";
import { radiusText } from "@/lib/game/setupChange";
import { seeSetup, setupOnMap } from "@/lib/game/setupPage";
import { SETUP_SECTIONS, type SetupPage } from "@/lib/gameTab";
import { hider } from "@/lib/hider";
import { openPage } from "@/lib/panelPages";
import { currentAreaKey } from "@/lib/prepareArea";
import { type Player, players, type Role } from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import { room } from "@/lib/share/roomSession";
import {
    chooseSize,
    isAsSuggested,
    RADIUS_CHOICES,
    suggested,
} from "@/lib/startValues";
import { teamText } from "@/lib/team";
import { cn } from "@/lib/utils";

const open = (page: SetupPage) => () => openPage("share", `setup-${page}`);

const upper = (text: string) => text && text[0].toUpperCase() + text.slice(1);

/* What holds now, in a few words */

const useAreaText = () => {
    const location = useStore(mapGeoLocation);
    const drawn = useStore(polyGeoJSON);
    return drawn ? areaLabel(drawn) : location.properties.name;
};

const useStationsText = () => {
    const types = useStore(displayHidingZonesOptions);
    const left = useStore(disabledStations).length;
    const listed = useStore(customStations).length;
    const withMap = useStore(includeDefaultStations);
    const own = useStore(useCustomStations) && !withMap;
    const count = useStore(trainStations).length;
    const kinds = own
        ? `${listed} from the list`
        : stationKinds(types) || "None chosen";
    return [
        !own && count > 0 ? `${count}, ${kinds.toLowerCase()}` : kinds,
        left && `${left} left out`,
    ]
        .filter(Boolean)
        .join(", ");
};

export const useRadiusText = () =>
    distanceText({
        value: useStore(hidingRadius),
        unit: useStore(hidingRadiusUnits),
    });

const AllRules = () =>
    useRuleGroups().map(({ id, title, lines }) => (
        <Fragment key={id}>
            <Heading>{title}</Heading>
            <Rows label={title}>
                {lines.map((x) => (
                    <Row
                        key={x.title}
                        title={x.title}
                        hint={x.text}
                        onClick={open(x.page)}
                    />
                ))}
            </Rows>
        </Fragment>
    ));

const GROUP_ICONS: Record<RuleGroupId, LucideIcon> = {
    questions: MessageCircleQuestion,
    asking: Timer,
    cards: Skull,
    map: CirclePause,
};

const PRESET_HINTS: Record<Preset, string> = {
    standard: "The rulebook as printed",
    common: "The rulebook with the usual house rules",
    expert: "Harder: other questions, short lists, more curses",
};

const PresetSheet = ({
    preset,
    onClose,
}: {
    preset: Preset;
    onClose: () => void;
}) => {
    const groups = useRuleGroups();
    const locked = useStore(isLocked);
    const others = useStore(hider).enabled ? "seekers" : "hiders";
    return (
        <Sheet label={`Change to ${PRESET_NAMES[preset]}`} onDismiss={onClose}>
            <h2 className="text-[17px] font-semibold">
                Change to {PRESET_NAMES[preset]}?
            </h2>
            <p className="text-[15px]">
                Your own choices of questions, asking and cards go. Rests, map
                edge, undo and what cards you play with stay. To get your rules
                back later, save them first under Saved rules.
            </p>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-[15px]">
                {ownChoices(groups).map((line) => (
                    <li key={line} className="break-words">
                        {line}
                    </li>
                ))}
            </ul>
            <Pair>
                <button type="button" className={actionClass} onClick={onClose}>
                    Keep mine
                </button>
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => {
                        applyPreset(preset);
                        onClose();
                    }}
                >
                    {locked ? `Ask the ${others}` : "Change"}
                </button>
            </Pair>
        </Sheet>
    );
};

/** What a place with questions or curses of its own starts with. */
const RegionalNote = () => {
    const rules = useStore(houseRules);
    const pack = useStore(regionHere);
    const curses = useStore(curseGroups).find((x) => x.id === "area");
    const [first] = useStore(regionalPacks);
    const place = pack ?? first;
    if (!place || (!pack && !curses)) return null;
    const what = [pack && "questions", curses && "curses"]
        .filter(Boolean)
        .join(" and ");
    const on = pack ? regionOn(rules) === pack : !!curses!.on.length;
    return (
        <p className="flex gap-2 px-4 py-2 text-[13px] leading-snug text-muted-foreground">
            <MapPin aria-hidden className="mt-px size-4 shrink-0" />
            <span>
                Preset for {place.name}:{" "}
                <b className="font-semibold text-foreground">
                    {PRESET_NAMES.common} + regional {what}
                </b>
                {!on && `. The regional ${what} are switched off`}
            </span>
        </p>
    );
};

const RuleGroups = () => {
    const now = presetOf(useStore(houseRules), useStore(sizeNow));
    const [inUse] = useRulesInUse();
    const [wanted, setWanted] = useState<Preset | null>(null);
    return (
        <Rows label="House rules">
            <ChoiceRow
                title="Rules"
                hint={now ? PRESET_HINTS[now] : "Own rules, none of the three"}
                value={now}
                options={[
                    { value: "standard", label: PRESET_NAMES.standard },
                    { value: "expert", label: PRESET_NAMES.expert },
                    { value: "common", label: PRESET_NAMES.common },
                ]}
                onChange={(next) => {
                    if (next === now) return;
                    // Nothing of your own to lose
                    if (now) applyPreset(next);
                    else setWanted(next);
                }}
            />
            <RegionalNote />
            {useRuleGroups().map((group) => (
                <Row
                    key={group.id}
                    icon={GROUP_ICONS[group.id]}
                    title={group.title}
                    hint={groupSummary(group, now)}
                    onClick={open(group.id)}
                />
            ))}
            <Row
                icon={Save}
                title="Saved rules"
                hint={
                    inUse
                        ? `“${inUse.name}” is in use`
                        : "Keep these rules, or use others"
                }
                onClick={open("saved")}
            />
            {wanted && (
                <PresetSheet preset={wanted} onClose={() => setWanted(null)} />
            )}
        </Rows>
    );
};

/* Who hides, and who agreed */

const PersonTile = ({
    player,
    hides,
    agreed,
}: {
    player: Player;
    hides: boolean;
    agreed: boolean;
}) => (
    <button
        type="button"
        aria-pressed={hides}
        onClick={() => toggleHider(player.clientId)}
        className={cn(
            "relative flex min-h-[52px] min-w-0 items-center gap-1.5 rounded-md border px-1.5 py-1 text-left leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            hides
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input bg-card hover:bg-accent",
        )}
    >
        <PlayerMarker name={player.name} role={hides ? "hider" : "seeker"} />
        <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold">
                {player.name || "Unnamed"}
            </span>
            <span className="flex items-center gap-1 text-xs">
                {player.isMe
                    ? hides
                        ? "You hide"
                        : "You seek"
                    : hides
                      ? "Hides"
                      : "Seeks"}
                {agreed && (
                    <Check
                        role="img"
                        aria-label="Agreed"
                        className="size-3.5 shrink-0"
                    />
                )}
            </span>
        </span>
    </button>
);

const useAgreement = () => {
    const session = useStore(room);
    const list = useStore(players);
    const plan = useStore(roundPlan);
    const what = useStore(setupNow);
    const given = useStore(agreements);
    // The role of this phone
    useStore(hider);
    const hiderIds = plan?.hiders ?? [];
    const mine = given.find((a) => a.clientId === session?.clientId);
    const agreed = mine?.what === what;
    return {
        list,
        hiderIds,
        state: agreementState(list, hiderIds, given, what),
        agreed,
        changed: mine && !agreed ? setupSentences(mine.what, what) : [],
        role: planRole(plan, session?.clientId ?? ""),
    };
};

const WhoHides = () => {
    const { list, hiderIds, state, role, changed } = useAgreement();
    return (
        <>
            {changed.length > 0 && (
                <NeedsYou
                    icon={ClipboardCheck}
                    title="Changed since you agreed"
                    text={changed.join(", ")}
                />
            )}
            <Heading
                plain
                right={
                    <span className="text-[13px] text-muted-foreground">
                        Tap everyone who hides
                    </span>
                }
            >
                Who hides?
            </Heading>
            <div className="-mt-1 mx-2 grid shrink-0 grid-cols-[repeat(auto-fit,minmax(max(7.25em,calc((100%-9px)/3)),1fr))] gap-1 text-[15px]">
                {list.map((p) => (
                    <PersonTile
                        key={p.clientId}
                        player={p}
                        hides={hiderIds.includes(p.clientId)}
                        agreed={state.agreed.some(
                            (a) => a.clientId === p.clientId,
                        )}
                    />
                ))}
            </div>
            {role && role !== myRole() && (
                <Rows>
                    <Row
                        title={`You ${role === "hider" ? "hide" : "seek"} this round`}
                        end={
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => takeRole(role)}
                            >
                                Switch to {role}
                            </button>
                        }
                    />
                </Rows>
            )}
        </>
    );
};

const AgreeBar = () => {
    const { hiderIds, state, agreed, role } = useAgreement();
    const waiting = state.waiting.map((p) => p.name || "Unnamed");
    const missing = !hiderIds.length
        ? "Choose who hides."
        : !state.hidersOk && !state.seekersOk
          ? "One of each side has to agree."
          : !state.hidersOk
            ? "A hider has to agree."
            : !state.seekersOk
              ? "A seeker has to agree."
              : null;
    return (
        <div className="p-2">
            {(waiting.length > 0 || missing) && (
                <p
                    role="status"
                    className="px-2 pb-1.5 text-[13px] text-muted-foreground"
                >
                    {waiting.length > 0 &&
                        `${teamText(waiting)} ${waiting.length === 1 ? "has" : "have"} not agreed yet. `}
                    {missing}
                </p>
            )}
            <Pair>
                <button
                    type="button"
                    className={agreed ? actionClass : primaryClass}
                    disabled={agreed || !role}
                    onClick={() => {
                        takeRole(role as Role);
                        agree();
                        seeSetup();
                    }}
                >
                    <Check aria-hidden className="size-4 shrink-0" />
                    {agreed
                        ? "Agreed"
                        : role
                          ? `Agree, I ${role === "hider" ? "hide" : "seek"}`
                          : "Agree"}
                </button>
                <button
                    type="button"
                    className={state.ready ? primaryClass : actionClass}
                    disabled={!state.ready}
                    onClick={startRound}
                >
                    <Play aria-hidden className="size-4 shrink-0" />
                    Start round
                </button>
            </Pair>
        </div>
    );
};

/** The name for the result of the round. */
export const useTeam = () => {
    useStore(roomName);
    const plan = useStore(roundPlan);
    const done = useStore(results);
    const list = useStore(players);
    const hiders = useStore(room)
        ? list.filter((p) => plan?.hiders.includes(p.clientId))
        : hidersNow();
    const usual = defaultTeam(hiders, done);
    return { usual, name: plan?.team || usual, typed: plan?.team ?? "" };
};

/* The page itself */

const Setup = () => {
    const inRoom = !!useStore(room);
    const locked = useStore(isLocked);
    const clock = useStore(gameClock);
    const plan = useStore(roundPlan);
    const size = useStore(sizeNow);
    const area = useAreaText();
    const stations = useStationsText();
    const radius = useRadiusText();
    const { name } = useTeam();
    return (
        <>
            {locked && (
                <div className="px-4">
                    <Note>
                        A game is running, so the other side has to agree to a
                        change.
                    </Note>
                </div>
            )}
            {inRoom && !clock && <WhoHides />}
            <Heading>The game</Heading>
            <div className="-mt-1">
                <CellTable>
                    <Cell
                        icon={MapIcon}
                        title="Area"
                        value={area}
                        onClick={open("area")}
                    />
                    <Cell
                        icon={Layers}
                        title="Size"
                        value={`${upper(size)}, ${radius}`}
                        onClick={open("size")}
                    />
                    <Cell
                        // No half row is left empty
                        wide={!!clock}
                        icon={TrainFront}
                        title="Stations"
                        value={stations}
                        onClick={open("stations")}
                    />
                    {!clock && (
                        <Cell
                            icon={Hourglass}
                            title="Hiding time"
                            value={`${hidingMinutesOf(plan, size)} min`}
                            onClick={open("time")}
                        />
                    )}
                    {!clock && (
                        <Cell
                            wide
                            icon={Users}
                            title="Team name"
                            value={name}
                            onClick={open("team")}
                        />
                    )}
                </CellTable>
            </div>
            <Heading
                id={SETUP_SECTIONS.rules}
                right={
                    <button
                        type="button"
                        className="-my-2 min-h-11 px-1 text-[13px] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={open("all")}
                    >
                        All in words
                    </button>
                }
            >
                House rules
            </Heading>
            <div className="-mt-1">
                <RuleGroups />
            </div>
            {inRoom && !locked && (
                <div className="px-4">
                    <Note>These apply to everybody in the room.</Note>
                </div>
            )}
            <Heading>Map data on this phone</Heading>
            <Rows>
                <PreloadRow />
            </Rows>
        </>
    );
};

const Area = () => (
    <>
        <Rows>
            <Row
                icon={MapIcon}
                title={useAreaText()}
                hint="Changed on the map, at its top"
                end={
                    <button
                        type="button"
                        className={actionClass}
                        onClick={setupOnMap}
                    >
                        Open map
                    </button>
                }
            />
        </Rows>
    </>
);

const radiusKey = ({ value, unit }: Distance) => `${value} ${unit}`;

/** As the rulebook writes them. */
const FRACTIONS: Record<string, string> = {
    "0.125 miles": "⅛ mi",
    "0.25 miles": "¼ mi",
    "0.5 miles": "½ mi",
};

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

    const choices = RADIUS_CHOICES[useStore(edition) ?? "metric"];
    const now = turf.convertLength($radius, $unit, "meters");

    return (
        <div className="flex flex-auto flex-wrap gap-1">
            <Segmented
                label="Hiding zone radius"
                className="flex-auto"
                value={
                    choices
                        .map(radiusKey)
                        .find(
                            (_, i) =>
                                Math.abs(
                                    turf.convertLength(
                                        choices[i].value,
                                        choices[i].unit,
                                        "meters",
                                    ) - now,
                                ) < 1,
                        ) ?? null
                }
                options={choices.map((x) => ({
                    value: radiusKey(x),
                    label: FRACTIONS[radiusKey(x)] ?? formatDistance(x),
                }))}
                onChange={(key) => {
                    const { value, unit } = choices.find(
                        (x) => radiusKey(x) === key,
                    )!;
                    if (locked) return ask(value, unit);
                    hidingRadius.set(value);
                    hidingRadiusUnits.set(unit);
                }}
            />
            <div className="flex flex-auto gap-1">
                <RawInput
                    aria-label="Hiding zone radius, own"
                    inputMode="decimal"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={commit}
                    onKeyDown={(e) => e.key === "Enter" && commit()}
                    className="h-11 w-16 flex-1 tabular-nums"
                />
                <div className="w-[7.25rem] [&>button]:h-11 [&>button]:px-2">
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

/** Why it starts like this; null once somebody has changed it. */
const useSuggested = () => {
    const last = useStore(suggested);
    const area = useStore(polyGeoJSON);
    const imperial = useStore(edition) === "imperial";
    useStore(currentAreaKey);
    useStore(gameSize);
    useStore(hidingRadius);
    useStore(hidingRadiusUnits);
    useStore(roundPlan);
    if (!last || !isAsSuggested()) return null;
    const pack = readyPackOf(area);
    if (pack?.ready?.start) return `Suggested for ${pack.name}`;
    const size = Math.round(imperial ? last.km2 / 2.589988 : last.km2);
    return [
        `Suggested for ${size.toLocaleString("en")} ${imperial ? "mi²" : "km²"}`,
        last.stations !== null && ` and ${last.stations} stations`,
        last.start.dense && ", which are close together",
    ]
        .filter(Boolean)
        .join("");
};

const Size = () => {
    const locked = useStore(isLocked);
    const why = useSuggested();
    return (
        <Rows>
            <ChoiceRow
                title="Game size"
                hint={why ?? undefined}
                value={useStore(sizeNow)}
                options={[
                    { value: "small", label: "Small" },
                    { value: "medium", label: "Medium" },
                    { value: "large", label: "Large" },
                ]}
                onChange={(value) =>
                    locked ? askSize("size", value) : chooseSize(value)
                }
            />
            <ChoiceRow
                title="Edition"
                value={useStore(edition)}
                options={[
                    { value: "metric", label: "Metric" },
                    { value: "imperial", label: "Imperial" },
                ]}
                onChange={(value) =>
                    locked ? askSize("edition", value) : applyEdition(value)
                }
            />
            <div className="flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5">
                <span className="flex-[1_1_9rem] text-[15px] leading-tight">
                    Hiding zone radius
                </span>
                <RadiusInput />
            </div>
        </Rows>
    );
};

const HidingTime = () => {
    const size = useStore(sizeNow);
    const minutes = hidingMinutesOf(useStore(roundPlan), size);
    const why = useSuggested();
    return (
        <>
            <div className="shrink-0 border-y bg-card px-4 py-3">
                <Minutes
                    label="Hiding time in minutes"
                    value={minutes}
                    onChange={(minutes) => writePlan({ minutes })}
                />
            </div>
            {why && minutes !== HIDING_MINUTES[size] && (
                <div className="px-4">
                    <Note>
                        {why}. The rulebook has {HIDING_MINUTES[size]} minutes
                        for a {size} game.
                    </Note>
                </div>
            )}
        </>
    );
};

const Team = () => {
    const { usual, name, typed } = useTeam();
    const before = [...new Set(useStore(results).map((r) => r.team))];
    return (
        <>
            <div className="shrink-0 border-y bg-card px-4 py-3">
                <input
                    aria-label="Team name"
                    maxLength={60}
                    className={inputClass}
                    placeholder={usual}
                    value={typed}
                    onChange={(e) =>
                        writePlan({ team: e.target.value || undefined })
                    }
                />
            </div>
            {before.length > 0 && (
                <>
                    <Heading>Names used before</Heading>
                    <Rows>
                        {before.map((team) => (
                            <Row
                                key={team}
                                title={team}
                                selected={team === name}
                                arrow={null}
                                onClick={() => writePlan({ team })}
                            />
                        ))}
                    </Rows>
                </>
            )}
            <div className="px-4">
                <Note>The result of the round is saved under this name.</Note>
            </div>
        </>
    );
};

/** The set-up and all behind it, by page of the Game panel. */
export const useSetupPages = (): Record<string, TabPage | false> => {
    const asking = useAskBar();
    const inRoom = !!useStore(room);
    const clock = useStore(gameClock);
    const pages: Partial<Record<SetupPage, TabPage | false>> = {
        area: { title: "Area", rules: "round", content: <Area /> },
        size: { title: "Size", rules: "round", content: <Size /> },
        stations: {
            title: "Stations of the game",
            rules: "hiding",
            className: "py-0",
            content: (
                <div id={SETUP_SECTIONS.stations}>
                    <StationSetupPanel />
                </div>
            ),
        },
        time: !clock && {
            title: "Hiding time",
            rules: "hiding",
            content: <HidingTime />,
        },
        team: !clock && { title: "Team name", content: <Team /> },
        all: { title: "House rules", rules: "round", content: <AllRules /> },
        ...RULE_PAGES,
    };
    return {
        setup: {
            title: "Set-up and house rules",
            rules: "round",
            content: <Setup />,
            foot: asking ?? (inRoom && !clock ? <AgreeBar /> : undefined),
        },
        ...Object.fromEntries(
            Object.entries(pages).map(([id, page]) => [
                `setup-${id}`,
                page && { ...page, foot: asking },
            ]),
        ),
    };
};
