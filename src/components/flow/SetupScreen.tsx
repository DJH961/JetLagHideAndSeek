import { useStore } from "@nanostores/react";
import {
    Check,
    ChevronDown,
    EyeOff,
    Play,
    Search,
    Users,
    X,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { openHouseRules } from "@/components/game/HouseRules";
import {
    LuxembourgCards,
    useLocalCardsText,
} from "@/components/game/LuxembourgCards";
import { Minutes } from "@/components/game/ProposePenalty";
import { Rests, restsText } from "@/components/game/Rests";
import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { Note } from "@/components/share/parts";
import { panel, panelSize } from "@/lib/appearance";
import {
    customStations,
    disabledStations,
    displayHidingZonesOptions,
    hidingRadius,
    hidingRadiusUnits,
    includeDefaultStations,
    mapGeoLocation,
    polyGeoJSON,
    useCustomStations,
} from "@/lib/context";
import { edition, type GameSize, gameSize } from "@/lib/edition";
import { defaultTeam, joinNames } from "@/lib/game/clock";
import { expertNames, isFullExpert } from "@/lib/game/expertParts";
import {
    agree,
    agreementState,
    distanceText,
    hidingMinutesOf,
    myRole,
    planRole,
    see,
    setupKey,
    setupNow,
    setupScreen,
    setupSentences,
    startRound,
    stationKinds,
    takeRole,
    toggleHider,
    writePlan,
} from "@/lib/game/flow";
import { agreements, houseRules, results, roundPlan } from "@/lib/game/ledger";
import { type HouseRules, UNDO_SECONDS } from "@/lib/game/model";
import { photosInPlay } from "@/lib/game/photoRules";
import { answerMinutes, freeDistance, hasTentacles } from "@/lib/game/rules";
import { hider } from "@/lib/hider";
import { players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { areaLabel } from "@/maps/lakeConstance";

import { CurseCards } from "./CurseCards";
import { RulesIcon } from "./RulesIcon";
import { Screen, sideBySide } from "./Screen";

type Target = "map" | "stations" | "settings";

/** Leaves the screen to change something; a button leads back. */
const change = (to: Target) => {
    setupScreen.set("closed");
    panelSize.set(to === "settings" ? "full" : "half");
    panel.set(to);
};

/** To the house rules themselves, and back once the settings are left. */
const changeRules = () => {
    change("settings");
    openHouseRules();
    const stop = panel.listen((open) => {
        if (open === "settings") return;
        stop();
        if (setupScreen.get() === "closed") setupScreen.set("open");
    });
};

const linkClass =
    "h-11 shrink-0 px-1 text-[13px] font-semibold underline underline-offset-4";

const Row = ({
    label,
    value,
    to,
}: {
    label: string;
    value: string;
    to?: Target;
}) => (
    <li className="flex min-h-11 items-center gap-2 py-1">
        <span className="w-28 shrink-0 text-[13px] text-muted-foreground">
            {label}
        </span>
        <span className="min-w-0 flex-1 break-words text-[15px]">{value}</span>
        {to && (
            <button
                type="button"
                aria-label={`Change ${label.toLowerCase()}`}
                className={linkClass}
                onClick={() => change(to)}
            >
                Change
            </button>
        )}
    </li>
);

const ruleRows = (rules: HouseRules, size: GameSize) => {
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
        size === "small" && hasTentacles(size, rules) && "Tentacles allowed",
    ].filter(Boolean);
    const late = [
        rules.clockStops !== false && "Clock stops",
        rules.noCards !== false && "No cards",
    ].filter(Boolean);
    const undo = rules.undoSeconds ?? UNDO_SECONDS;
    return [
        ...(expertNames(rules).length
            ? [
                  isFullExpert(rules)
                      ? ["Expert mode", "On"]
                      : ["Extra rules", expertNames(rules).join(", ")],
              ]
            : []),
        [
            "After a veto",
            rules.xOnce
                ? "May be asked again"
                : rules.veto === "block"
                  ? "Blocked"
                  : "Again, 2x cost",
        ],
        [
            "Time to answer",
            `${answerMinutes("radius", size, rules)} min, photos ${answerMinutes("photo", size, rules)} min`,
        ],
        ["Late answers", late.join(", ") || "No consequence"],
        [
            "Randomize",
            `${rules.randomizeSame !== false ? "Can repeat" : "Never the same"}, ${rules.randomizeTime === "rest" ? "rest of the time" : "new time"}`,
        ],
        ["Undo", undo ? `${undo} s` : "Off"],
        [
            "Map edge",
            rules.edge === "zone" ? "Full zone, also outside" : "Only inside",
        ],
        ["Distances", own.join("; ") || "As in the rulebook"],
        [
            "Photos",
            `${photosInPlay(size, rules.photos, rules.xPhotos).length} questions`,
        ],
    ];
};

/** A row which opens what can be changed right here. */
const Fold = ({ title, children }: { title: string; children: ReactNode }) => {
    const [open, setOpen] = useState(false);
    return (
        <div>
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="flex min-h-11 w-full items-center justify-between gap-3 py-1.5 text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <span className="min-w-0 break-words">{title}</span>
                <ChevronDown
                    aria-hidden
                    className={cn("size-5 shrink-0", open && "rotate-180")}
                />
            </button>
            {open && children}
        </div>
    );
};

const Details = () => {
    const location = useStore(mapGeoLocation);
    const drawn = useStore(polyGeoJSON);
    const types = useStore(displayHidingZonesOptions);
    const left = useStore(disabledStations).length;
    const listed = useStore(customStations).length;
    const withMap = useStore(includeDefaultStations);
    const own = useStore(useCustomStations) && !withMap;
    const radius = useStore(hidingRadius);
    const unit = useStore(hidingRadiusUnits);
    const size = useStore(gameSize);
    const chosen = useStore(edition) ?? "metric";
    const rules = useStore(houseRules);
    const localCards = useLocalCardsText();
    return (
        <>
            <ul className="divide-y divide-border">
                <Row
                    label="Area"
                    value={drawn ? areaLabel(drawn) : location.properties.name}
                    to="map"
                />
                <Row
                    label="Stations"
                    value={`${own ? `${listed} from the list` : stationKinds(types) || "None chosen"}${left ? `, ${left} left out` : ""}`}
                    to="stations"
                />
                <Row
                    label="Zone radius"
                    value={distanceText({ value: radius, unit })}
                    to="settings"
                />
                <Row
                    label="Game size"
                    value={`${size[0].toUpperCase()}${size.slice(1)}, ${chosen}`}
                    to="settings"
                />
            </ul>
            <div className="mt-3 flex items-center gap-1">
                <h3 className="text-[15px] font-semibold">House rules</h3>
                <span className="flex-1" />
                <button
                    type="button"
                    className={linkClass}
                    onClick={changeRules}
                >
                    Change
                </button>
            </div>
            <ul className="divide-y divide-border">
                {ruleRows(rules, size).map(([label, value]) => (
                    <Row key={label} label={label} value={value} />
                ))}
            </ul>
            <div className="divide-y divide-border border-t border-border">
                <Fold title={`Rest times: ${restsText(rules).toLowerCase()}`}>
                    <Rests />
                </Fold>
                <CurseCards />
                {localCards && (
                    <Fold
                        title={`Luxembourg curse cards: ${localCards.toLowerCase()}`}
                    >
                        <LuxembourgCards />
                    </Fold>
                )}
            </div>
        </>
    );
};

export const SetupScreen = () => {
    const session = useStore(room);
    const list = useStore(players);
    const plan = useStore(roundPlan);
    const what = useStore(setupNow);
    const given = useStore(agreements);
    const size = useStore(gameSize);
    const done = useStore(results);
    useStore(hider);
    if (!session) return null;

    const hiderIds = plan?.hiders ?? [];
    const state = agreementState(list, hiderIds, given, what);
    const mine = given.find((a) => a.clientId === session.clientId);
    const agreed = mine?.what === what;
    const changed = mine && !agreed ? setupSentences(mine.what, what) : [];
    const role = planRole(plan, session.clientId);
    const hiders = list.filter((p) => hiderIds.includes(p.clientId));
    const close = () => {
        see({ setup: setupKey(what, hiderIds) });
        setupScreen.set("off");
    };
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
        <Screen
            label="Set up the game"
            onDismiss={close}
            footer={
                <div className="flex flex-col gap-2">
                    {state.waiting.length > 0 && (
                        <Note>
                            Not agreed yet:{" "}
                            {joinNames(
                                state.waiting.map((p) => p.name || "Unnamed"),
                            )}
                        </Note>
                    )}
                    {missing && <Note>{missing}</Note>}
                    <div className={sideBySide}>
                        <button
                            type="button"
                            className={agreed ? actionClass : primaryClass}
                            disabled={agreed || !role}
                            onClick={() => {
                                takeRole(role);
                                agree();
                                see({ setup: setupKey(what, hiderIds) });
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
                            onClick={() => {
                                if (startRound()) setupScreen.set("off");
                            }}
                        >
                            <Play aria-hidden className="size-4 shrink-0" />
                            Start
                        </button>
                    </div>
                </div>
            }
        >
            <div className="flex items-center gap-1">
                <h2 className="text-[20px] font-bold">
                    {done.length ? "Next round" : "Set up the game"}
                </h2>
                <RulesIcon section="round" />
                <span className="flex-1" />
                <button
                    type="button"
                    aria-label="Close"
                    className="flex size-11 shrink-0 items-center justify-center rounded-md"
                    onClick={close}
                >
                    <X aria-hidden className="size-5" />
                </button>
            </div>
            {changed.length > 0 && (
                <p
                    role="status"
                    className="mb-2 rounded-md border-2 border-primary p-2 text-[15px]"
                >
                    Changed since you agreed: {changed.join(", ")}
                </p>
            )}
            <h3 className="pb-1 text-[15px] font-semibold">
                Who hides {done.length ? "next" : "first"}
            </h3>
            <div className="pb-1">
                <Note>Tap everyone who hides</Note>
            </div>
            <div className="grid grid-cols-2 gap-2">
                {list.map((p) => {
                    const hides = hiderIds.includes(p.clientId);
                    const Icon = hides ? EyeOff : Search;
                    return (
                        <button
                            key={p.clientId}
                            type="button"
                            aria-pressed={hides}
                            onClick={() => toggleHider(p.clientId)}
                            className={cn(
                                "flex min-h-14 min-w-0 items-center gap-2 rounded-md border px-2 text-left",
                                hides
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-input",
                            )}
                        >
                            <Icon aria-hidden className="size-5 shrink-0" />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-[15px] font-semibold">
                                    {p.name || "Unnamed"}
                                </span>
                                <span className="block text-[13px]">
                                    {p.isMe
                                        ? hides
                                            ? "You hide"
                                            : "You seek"
                                        : hides
                                          ? "Hides"
                                          : "Seeks"}
                                </span>
                            </span>
                            {state.agreed.some(
                                (a) => a.clientId === p.clientId,
                            ) && (
                                <Check
                                    role="img"
                                    aria-label="Agreed"
                                    className="size-4 shrink-0"
                                />
                            )}
                        </button>
                    );
                })}
            </div>
            {role && role !== myRole() && (
                <div className="mt-2 flex items-center gap-2">
                    <p className="min-w-0 flex-1 text-[15px]">
                        You {role === "hider" ? "hide" : "seek"} this round.
                    </p>
                    <button
                        type="button"
                        className={cn(actionClass, "shrink-0")}
                        onClick={() => takeRole(role)}
                    >
                        Switch to {role}
                    </button>
                </div>
            )}
            <div className="mt-3 flex flex-col gap-2">
                <Minutes
                    label="Hiding time in minutes"
                    value={hidingMinutesOf(plan, size)}
                    onChange={(minutes) => writePlan({ minutes })}
                />
                <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
                    <Users aria-hidden className="size-4 shrink-0" />
                    Team
                    <input
                        maxLength={60}
                        className={inputClass}
                        placeholder={defaultTeam(hiders, done)}
                        value={plan?.team ?? ""}
                        onChange={(e) =>
                            writePlan({ team: e.target.value || undefined })
                        }
                    />
                </label>
            </div>
            <div className="mt-3">
                {state.ready && done.length > 0 ? (
                    <details>
                        <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-semibold">
                            Set-up unchanged, show it
                        </summary>
                        <Details />
                    </details>
                ) : (
                    <Details />
                )}
            </div>
        </Screen>
    );
};
