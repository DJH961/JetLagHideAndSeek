/**
 * The page "Set-up and house rules": who hides, what is played by, and the
 * agreement of both sides. What a cell or tile opens is a page of its own.
 */
import { useStore } from "@nanostores/react";
import {
    Camera,
    Check,
    CirclePause,
    Clapperboard,
    ClipboardCheck,
    Dices,
    GraduationCap,
    Hourglass,
    Layers,
    Map as MapIcon,
    MapPin,
    Play,
    Radar,
    Save,
    Skull,
    Timer,
    TrainFront,
    Undo2,
    Users,
} from "lucide-react";
import { useEffect, useState } from "react";

import { useDeckRulesText } from "@/components/deck/DeckRules";
import { useAskBar } from "@/components/game/AskBar";
import { RULE_PAGES } from "@/components/game/HouseRules";
import { useLocalCardsText } from "@/components/game/LocalCards";
import { Minutes } from "@/components/game/ProposePenalty";
import { restsText } from "@/components/game/Rests";
import { useRulesInUse } from "@/components/game/SavedRules";
import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { PrepareAreaButton } from "@/components/PrepareAreaButton";
import { Note } from "@/components/share/parts";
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
    Tile,
    Tiles,
} from "@/components/tabs/parts";
import type { TabPage } from "@/components/tabs/TabPages";
import { RawInput } from "@/components/ui/input";
import { UnitSelect } from "@/components/UnitSelect";
import { applyEdition, applyGameSize } from "@/lib/applyEdition";
import { areaLabel } from "@/lib/areas";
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
import { type Edition, edition, EDITIONS, type GameSize } from "@/lib/edition";
import { defaultTeam, hidersNow, startHiding } from "@/lib/game/clock";
import { expertNames, expertState, isFullExpert } from "@/lib/game/expertParts";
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
    writeRecords,
} from "@/lib/game/ledger";
import { type HouseRules, UNDO_SECONDS } from "@/lib/game/model";
import { photosInPlay } from "@/lib/game/photoRules";
import { dropProposal, proposals, propose } from "@/lib/game/proposals";
import {
    answerMinutes,
    freeDistance,
    hasExtras,
    tentacleText,
} from "@/lib/game/rules";
import { radiusText } from "@/lib/game/setupChange";
import { seeSetup, setupOnMap } from "@/lib/game/setupPage";
import { SETUP_SECTIONS, type SetupPage } from "@/lib/gameTab";
import { hider } from "@/lib/hider";
import { openPage, resetPages } from "@/lib/panelPages";
import { type Player, players, type Role } from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import { room } from "@/lib/share/roomSession";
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

const useRadiusText = () =>
    distanceText({
        value: useStore(hidingRadius),
        unit: useStore(hidingRadiusUnits),
    });

/** Every rule in words, and where it is changed. */
const ruleRows = (
    rules: HouseRules,
    size: GameSize,
    chosen: Edition,
    cards: string,
): [string, string, SetupPage][] => {
    const tentacles = tentacleText(chosen, size, rules);
    const own = [
        rules.distances?.radius &&
            `Radar ${rules.distances.radius.map(distanceText).join(", ")}`,
        rules.distances?.thermometer &&
            `Thermometer ${rules.distances.thermometer.map(distanceText).join(", ")}`,
        freeDistance("radius", rules)
            ? "Any radar distance"
            : "Listed radars only",
        rules.longRadars && "Wide radars allowed",
        rules.freeThermometer && "Any thermometer distance",
        tentacles === "none" ? "No tentacles" : `Tentacles ${tentacles}`,
    ].filter(Boolean);
    const late = [
        rules.clockStops !== false && "Clock stops",
        rules.noCards !== false && "No cards",
    ].filter(Boolean);
    const undo = rules.undoSeconds ?? UNDO_SECONDS;
    return [
        [
            "Time to answer",
            `${answerMinutes("radius", size, rules)} min, photos ${answerMinutes("photo", size, rules)} min`,
            "answers",
        ],
        ["Late answers", late.join(", ") || "No consequence", "answers"],
        [
            "After a veto",
            rules.xOnce
                ? "May be asked again"
                : rules.veto === "block"
                  ? "Blocked"
                  : "Again, 2x cost",
            "veto",
        ],
        [
            "Randomize",
            `${rules.randomizeSame !== false ? "Can repeat" : "Never the same"}, ${rules.randomizeTime === "rest" ? "rest of the time" : "new time"}`,
            "veto",
        ],
        [
            "Photos",
            `${photosInPlay(size, rules.photos, rules.xPhotos).length} questions`,
            "photos",
        ],
        ["Distances", own.join("; "), "sizes"],
        [
            "Questions of the show",
            hasExtras(rules) && !rules.xBook ? "In play" : "Left out",
            "extras",
        ],
        [
            "Expert mode",
            isFullExpert(rules)
                ? "On"
                : upper(expertNames(rules).join(", ")) || "Off",
            "expert",
        ],
        ["Hider cards", cards, "cards"],
        ["Rest times", restsText(rules), "rests"],
        ["Undo", undo ? `${undo} s` : "Off", "undo"],
        [
            "Map edge",
            rules.edge === "zone" ? "Full zone, also outside" : "Only inside",
            "undo",
        ],
    ];
};

const AllRules = () => {
    const rows = ruleRows(
        useStore(houseRules),
        useStore(sizeNow),
        useStore(edition) ?? "metric",
        useDeckRulesText(),
    );
    const local = useLocalCardsText();
    if (local) rows.push([local.title, local.text, "local"]);
    return (
        <Rows>
            {rows.map(([title, text, page]) => (
                <Row
                    key={title}
                    title={title}
                    hint={text}
                    onClick={open(page)}
                />
            ))}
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

/* The clock of this phone alone */

const useTeam = () => {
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

const StartAlone = () => {
    const minutes = hidingMinutesOf(useStore(roundPlan), useStore(sizeNow));
    const { name } = useTeam();
    return (
        <div className="flex flex-col p-2">
            <p className="px-2 pb-1.5 text-[13px] text-muted-foreground">
                Without a room the clock is only on this phone.
            </p>
            <button
                type="button"
                className={primaryClass}
                onClick={() => {
                    if (!startHiding({ minutes, team: name })) return;
                    writeRecords({ "q:plan": null });
                    resetPages("share");
                }}
            >
                <Play aria-hidden className="size-4" />
                Start hiding time
            </button>
        </div>
    );
};

/* The page itself */

const Setup = () => {
    const inRoom = !!useStore(room);
    const locked = useStore(isLocked);
    const clock = useStore(gameClock);
    const plan = useStore(roundPlan);
    const size = useStore(sizeNow);
    const rules = useStore(houseRules);
    const area = useAreaText();
    const stations = useStationsText();
    const radius = useRadiusText();
    const cards = useDeckRulesText();
    const { name } = useTeam();
    const local = useLocalCardsText();
    const [inUse] = useRulesInUse();
    const undo = rules.undoSeconds ?? UNDO_SECONDS;
    const rests = rules.rests?.length ?? 0;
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
                    <Cell
                        icon={Skull}
                        title="Hider cards"
                        value={cards}
                        onClick={open("cards")}
                    />
                    {!clock && (
                        <Cell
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
            <Tiles className="-mt-1">
                <Tile
                    icon={Timer}
                    label={`Answers ${answerMinutes("radius", size, rules)} min`}
                    onClick={open("answers")}
                />
                <Tile
                    icon={Dices}
                    label="Veto, random"
                    onClick={open("veto")}
                />
                <Tile
                    icon={Camera}
                    label={`${photosInPlay(size, rules.photos, rules.xPhotos).length} photos`}
                    onClick={open("photos")}
                />
                <Tile icon={Radar} label="Sizes" onClick={open("sizes")} />
                <Tile icon={Skull} label="Curses" onClick={open("curses")} />
                <Tile
                    icon={CirclePause}
                    label={
                        rests
                            ? `${rests} ${rests === 1 ? "rest" : "rests"}`
                            : "No rests"
                    }
                    onClick={open("rests")}
                />
                <Tile
                    icon={Undo2}
                    label={undo ? `Undo ${undo} s` : "No undo"}
                    onClick={open("undo")}
                />
                <Tile
                    icon={Clapperboard}
                    label={
                        hasExtras(rules) && !rules.xBook
                            ? "With show questions"
                            : "No show questions"
                    }
                    onClick={open("extras")}
                />
                <Tile
                    icon={GraduationCap}
                    label={
                        {
                            Off: "No expert rules",
                            On: "Expert mode on",
                        }[expertState(rules)] ?? "Some expert rules"
                    }
                    onClick={open("expert")}
                />
                <Tile icon={Save} label="Saved rules" onClick={open("saved")} />
                {local && (
                    <Tile
                        icon={MapPin}
                        label={
                            local.text === "Off"
                                ? "No local curses"
                                : "Local curses"
                        }
                        onClick={open("local")}
                    />
                )}
            </Tiles>
            {(inUse || (inRoom && !locked)) && (
                <div className="px-4">
                    <Note>
                        {inUse && `“${inUse.name}” is in use. `}
                        {inRoom &&
                            !locked &&
                            "These apply to everybody in the room."}
                    </Note>
                </div>
            )}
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
        <div className="shrink-0 border-y bg-card px-4">
            <PrepareAreaButton />
        </div>
    </>
);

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
        <div className="flex flex-auto gap-1">
            <RawInput
                aria-label="Hiding zone radius"
                inputMode="decimal"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => e.key === "Enter" && commit()}
                className="h-11 min-w-16 flex-1 tabular-nums"
            />
            <div className="w-32 [&>button]:h-11">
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

const Size = () => {
    const locked = useStore(isLocked);
    return (
        <Rows>
            <ChoiceRow
                title="Game size"
                value={useStore(sizeNow)}
                options={[
                    { value: "small", label: "Small" },
                    { value: "medium", label: "Medium" },
                    { value: "large", label: "Large" },
                ]}
                onChange={(value) =>
                    locked ? askSize("size", value) : applyGameSize(value)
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

const HidingTime = () => (
    <div className="shrink-0 border-y bg-card px-4 py-3">
        <Minutes
            label="Hiding time in minutes"
            value={hidingMinutesOf(useStore(roundPlan), useStore(sizeNow))}
            onChange={(minutes) => writePlan({ minutes })}
        />
    </div>
);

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
            foot:
                asking ??
                (clock ? undefined : inRoom ? <AgreeBar /> : <StartAlone />),
        },
        ...Object.fromEntries(
            Object.entries(pages).map(([id, page]) => [
                `setup-${id}`,
                page && { ...page, foot: asking },
            ]),
        ),
    };
};
