import { useStore } from "@nanostores/react";
import {
    BookOpen,
    Check,
    ChevronDown,
    ClipboardCopy,
    ClipboardPaste,
    Download,
    ExternalLink,
    GraduationCap,
    Upload,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import { colorblindMode, panel, theme } from "@/lib/appearance";
import { applyEdition, applyGameSize } from "@/lib/applyEdition";
import {
    allowGooglePlusCodes,
    animateMapMovements,
    autoSave,
    autoZoom,
    baseTileLayer,
    customInitPreference,
    defaultCustomQuestions,
    followMe,
    hidingRadius,
    hidingRadiusUnits,
    overpassCustomHost,
    overpassHost,
    permanentOverlay,
    showTutorial,
    thunderforestApiKey,
    tutorialStep,
} from "@/lib/context";
import { edition, gameSize } from "@/lib/edition";
import { hider } from "@/lib/hider";
import { followGps, gpsError } from "@/lib/hiderController";
import { locationState, shareLocation } from "@/lib/share/gameRoom";
import {
    parseMapState,
    readMapState,
    replaceMap,
    serializeMapState,
    undoReplace,
} from "@/lib/share/mapState";
import { room } from "@/lib/share/roomSession";
import { turnOnLocation } from "@/lib/share/seekerLocation";
import { cn } from "@/lib/utils";
import { CARTO_API_KEY, OVERPASS_HOSTS } from "@/maps/api/constants";

import { HouseRules } from "./game/HouseRules";
import { NotificationSettings } from "./game/NotificationSettings";
import { PrepareAreaButton } from "./PrepareAreaButton";
import PresetsDialog from "./PresetsDialog";
import { openRulebook } from "./rulebook/Rulebook";
import { Button } from "./ui/button";
import { Input, RawInput } from "./ui/input";
import { Segmented } from "./ui/segmented";
import { Select } from "./ui/select";
import { UnitSelect } from "./UnitSelect";

const Section = ({
    title,
    children,
}: {
    title: string;
    children: ReactNode;
}) => (
    <section className="border-b px-4 pb-2 pt-5">
        <h3 className="text-[17px] font-semibold">{title}</h3>
        <div className="flex flex-col divide-y">{children}</div>
    </section>
);

const Row = ({
    label,
    hint,
    children,
}: {
    label: string;
    hint?: string;
    children: ReactNode;
}) => (
    <div className="flex min-h-12 items-center justify-between gap-2 py-1">
        <div className="min-w-0">
            <p className="text-[15px]">{label}</p>
            {hint && (
                <p className="text-[13px] text-muted-foreground">{hint}</p>
            )}
        </div>
        {children}
    </div>
);

const Switch = ({
    label,
    hint,
    checked,
    onChange,
}: {
    label: string;
    hint?: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}) => (
    <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="flex min-h-12 w-full items-center justify-between gap-3 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
        <span className="min-w-0">
            <span className="block text-[15px]">{label}</span>
            {hint && (
                <span className="block text-[13px] text-muted-foreground">
                    {hint}
                </span>
            )}
        </span>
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
    </button>
);

const RadiusInput = () => {
    const $radius = useStore(hidingRadius);
    const $unit = useStore(hidingRadiusUnits);
    const [draft, setDraft] = useState(String($radius));

    useEffect(() => setDraft(String($radius)), [$radius]);

    const commit = () => {
        const value = Number(draft.replace(",", "."));
        if (draft.trim() !== "" && Number.isFinite(value) && value >= 0) {
            hidingRadius.set(value);
        } else {
            setDraft(String($radius));
        }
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
                <UnitSelect unit={$unit} onChange={hidingRadiusUnits.set} />
            </div>
        </div>
    );
};

const clipboardText = async () => {
    try {
        return await navigator.clipboard.readText();
    } catch {
        toast.error("Could not read the clipboard. Allow pasting and retry.");
        return null;
    }
};

const errorText = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

/** Swaps the whole map for the given data, with a way back. */
const loadMap = (text: string) => {
    try {
        replaceMap(parseMapState(text));
    } catch (error) {
        toast.error(`Could not load the map: ${errorText(error)}`);
        return;
    }
    toast.success(<UndoMessage text="Map loaded" undo={undoReplace} />, {
        autoClose: 8000,
    });
};

const UndoMessage = ({ text, undo }: { text: string; undo: () => unknown }) => (
    <div className="flex items-center justify-between gap-2">
        <span>{text}</span>
        <Button variant="outline" size="sm" onClick={() => undo()}>
            Undo
        </Button>
    </div>
);

const saveToFile = () => {
    try {
        const url = URL.createObjectURL(
            new Blob([serializeMapState(readMapState())], {
                type: "application/json",
            }),
        );
        const link = document.createElement("a");
        const time = new Date()
            .toISOString()
            .replace(/[:.]/g, "-")
            .slice(0, 19);
        link.href = url;
        link.download = `jetlag-hiding-zone-${time}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        toast.success("Map saved to a file");
    } catch (error) {
        toast.error(`Could not save the file: ${errorText(error)}`);
    }
};

const copyMap = async () => {
    try {
        await navigator.clipboard.writeText(serializeMapState(readMapState()));
        toast.success("Map copied");
    } catch (error) {
        toast.error(`Could not copy the map: ${errorText(error)}`);
    }
};

const quietRow =
    "flex min-h-12 w-full items-center gap-2 text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

const BLOCKED =
    "Location is blocked. Tap the icon beside the address, allow Location, then turn it on again.";

/** Whether the browser refuses this site the location. */
const useLocationBlocked = () => {
    const [blocked, setBlocked] = useState(false);
    useEffect(() => {
        let status: PermissionStatus | undefined;
        let gone = false;
        const read = () => setBlocked(status?.state === "denied");
        navigator.permissions
            ?.query({ name: "geolocation" })
            .then((result) => {
                if (gone) return;
                status = result;
                status.addEventListener("change", read);
                read();
            })
            .catch(() => {});
        return () => {
            gone = true;
            status?.removeEventListener("change", read);
        };
    }, []);
    return blocked;
};

/** Everything about where this phone is, for both roles. */
const LiveLocation = () => {
    const $room = useStore(room);
    const isHider = useStore(hider).enabled;
    const $followMe = useStore(followMe);
    const $share = useStore(shareLocation);
    const { state } = useStore(locationState);
    const follow = useStore(followGps);
    const problem = useStore(gpsError);
    const blocked = useLocationBlocked();
    const sharing = $share && state !== "off";
    const shareHint = !sharing
        ? "Off. Teammates cannot see you, and hiders get no endgame warning."
        : {
              waiting: "Finding your location",
              sharing:
                  "Teammates see you on their map. Hiders need it for the endgame warning.",
              blocked: "Blocked by the browser",
              failed: "No GPS signal",
          }[state as "waiting" | "sharing" | "blocked" | "failed"];

    return (
        <Section title="Live location">
            <Switch
                label="Show me on the map"
                hint="Your own position, on this phone"
                checked={$followMe}
                onChange={followMe.set}
            />
            {isHider ? (
                <>
                    <Switch
                        label="Keep my spot up to date"
                        hint="With GPS while this page is open"
                        checked={follow}
                        onChange={(on) => {
                            gpsError.set(null);
                            followGps.set(on);
                        }}
                    />
                    <p className="py-2 text-[13px]">
                        You are hiding: your location is never sent to anyone.
                    </p>
                </>
            ) : (
                $room && (
                    <Switch
                        label="Share with the room"
                        hint={shareHint}
                        checked={sharing}
                        onChange={(on) =>
                            on ? turnOnLocation() : shareLocation.set(false)
                        }
                    />
                )
            )}
            {(blocked || state === "blocked" || (isHider && problem)) && (
                <p role="status" className="py-2 text-[13px] text-destructive">
                    {blocked || state === "blocked" ? BLOCKED : problem}
                </p>
            )}
        </Section>
    );
};

export const SettingsPanel = () => {
    const $edition = useStore(edition);
    const $size = useStore(gameSize);
    const $theme = useStore(theme);
    const $colorblind = useStore(colorblindMode);
    const $tiles = useStore(baseTileLayer);
    const $animate = useStore(animateMapMovements);
    const $autoZoom = useStore(autoZoom);
    const $host = useStore(overpassHost);
    const $customHost = useStore(overpassCustomHost);
    const $thunderforestKey = useStore(thunderforestApiKey);
    const $overlay = useStore(permanentOverlay);
    const $customInit = useStore(customInitPreference);
    const $defaultCustom = useStore(defaultCustomQuestions);
    const $plusCodes = useStore(allowGooglePlusCodes);
    const $autoSave = useStore(autoSave);
    const fileInput = useRef<HTMLInputElement>(null);

    return (
        <div className="pb-6">
            <LiveLocation />
            <NotificationSettings />
            <Section title="Game">
                <Row label="Edition">
                    <Segmented
                        label="Edition"
                        value={$edition}
                        options={[
                            { value: "metric", label: "Metric" },
                            { value: "imperial", label: "Imperial" },
                        ]}
                        onChange={applyEdition}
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
                        onChange={applyGameSize}
                        className="shrink-0"
                    />
                </Row>
                <Row label="Hiding zone radius">
                    <RadiusInput />
                </Row>
                <Row label="Stations">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => panel.set("stations")}
                    >
                        Choose
                    </Button>
                </Row>
                <PrepareAreaButton />
            </Section>

            <HouseRules />
            <div className="border-b px-4">
                <button
                    type="button"
                    className={quietRow}
                    onClick={() => openRulebook()}
                >
                    <BookOpen className="size-4" aria-hidden />
                    Rules
                </button>
            </div>

            <Section title="Appearance">
                <Row label="Theme">
                    <Segmented
                        label="Theme"
                        value={$theme}
                        options={[
                            { value: "system", label: "System" },
                            { value: "light", label: "Light" },
                            { value: "dark", label: "Dark" },
                        ]}
                        onChange={theme.set}
                        className="shrink-0"
                    />
                </Row>
                <Switch
                    label="Colourblind mode"
                    hint="Colours and patterns, this phone only"
                    checked={$colorblind}
                    onChange={colorblindMode.set}
                />
                <Row label="Map style">
                    <div className="w-44 shrink-0">
                        <Select
                            trigger="Map style"
                            options={{
                                ...(CARTO_API_KEY && {
                                    voyager: "Standard",
                                    light: "Light",
                                    dark: "Dark",
                                }),
                                transport: "Transport (default)",
                                neighbourhood: "Neighbourhood",
                                osmcarto: "OpenStreetMap",
                            }}
                            value={$tiles}
                            onValueChange={baseTileLayer.set}
                        />
                    </div>
                </Row>
                <Switch
                    label="Animate map movements"
                    checked={$animate}
                    onChange={animateMapMovements.set}
                />
                <Switch
                    label="Auto zoom"
                    checked={$autoZoom}
                    onChange={autoZoom.set}
                />
            </Section>

            <Section title="Files and help">
                <input
                    ref={fileInput}
                    type="file"
                    accept="application/json,.json,.geojson"
                    className="hidden"
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        file
                            ?.text()
                            .then(loadMap)
                            .catch(() =>
                                toast.error("Could not read the file"),
                            );
                    }}
                />
                <Row label="Map file">
                    <div className="flex gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={saveToFile}
                        >
                            <Download aria-hidden /> Save
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => fileInput.current?.click()}
                        >
                            <Upload aria-hidden /> Load
                        </Button>
                    </div>
                </Row>
                <Row label="Map as text">
                    <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={copyMap}>
                            <ClipboardCopy aria-hidden /> Copy
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={async () => {
                                const text = await clipboardText();
                                if (text !== null) loadMap(text);
                            }}
                        >
                            <ClipboardPaste aria-hidden /> Paste
                        </Button>
                    </div>
                </Row>
                <button
                    type="button"
                    className={quietRow}
                    onClick={() => {
                        tutorialStep.set(0);
                        showTutorial.set(true);
                    }}
                >
                    <GraduationCap className="size-4" aria-hidden />
                    Tutorial
                </button>
                <a
                    href="https://github.com/taibeled/JetLagHideAndSeek"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-12 items-center gap-1.5 text-[13px] text-muted-foreground underline underline-offset-4"
                >
                    Based on the original project by taibeled
                    <ExternalLink className="size-3.5" aria-hidden />
                </a>
                <p className="text-xs text-muted-foreground">
                    Maps by Leaflet, OpenStreetMap contributors, Thunderforest
                    and CARTO. Geometry powered by Esri and Turf.js.
                </p>
            </Section>

            <details className="group/advanced border-b px-4">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-[17px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                    Advanced
                    <ChevronDown
                        className="size-5 group-open/advanced:rotate-180"
                        aria-hidden
                    />
                </summary>
                <div className="flex flex-col divide-y pb-4">
                    <Row label="Overpass server">
                        <div className="w-52">
                            <Select
                                trigger="Overpass server"
                                options={{
                                    ...Object.fromEntries(
                                        Object.entries(OVERPASS_HOSTS).map(
                                            ([label, url]) => [url, label],
                                        ),
                                    ),
                                    custom: "Custom URL",
                                }}
                                value={$host}
                                onValueChange={overpassHost.set}
                            />
                        </div>
                    </Row>
                    {$host === "custom" && (
                        <Input
                            aria-label="Custom Overpass server"
                            value={$customHost}
                            onChange={(e) =>
                                overpassCustomHost.set(e.target.value)
                            }
                            placeholder="https://example.org/api/interpreter"
                        />
                    )}
                    <Row label="Thunderforest key">
                        <Input
                            aria-label="Thunderforest key"
                            value={$thunderforestKey}
                            onChange={(e) =>
                                thunderforestApiKey.set(e.target.value)
                            }
                            placeholder="Preset, or paste your own"
                        />
                        <a
                            href="https://manage.thunderforest.com/users/sign_up?price=hobby-project-usd"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex min-h-10 items-center gap-1.5 text-[13px] underline underline-offset-4"
                        >
                            Get a free key
                            <ExternalLink className="size-3.5" aria-hidden />
                        </a>
                    </Row>
                    <Row
                        label="Map overlay"
                        hint={$overlay ? "An overlay is shown" : "None"}
                    >
                        <div className="flex gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={async () => {
                                    const text = await clipboardText();
                                    if (text === null) return;
                                    try {
                                        permanentOverlay.set(JSON.parse(text));
                                    } catch {
                                        toast.error(
                                            "The clipboard holds no GeoJSON",
                                        );
                                    }
                                }}
                            >
                                Paste GeoJSON
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={!$overlay}
                                onClick={() => permanentOverlay.set(null)}
                            >
                                Remove
                            </Button>
                        </div>
                    </Row>
                    <Row label="New custom questions">
                        <div className="w-52">
                            <Select
                                trigger="New custom questions"
                                options={{
                                    ask: "Ask each time",
                                    blank: "Start blank",
                                    prefill: "Copy from current",
                                }}
                                value={$customInit}
                                onValueChange={customInitPreference.set}
                            />
                        </div>
                    </Row>
                    <Switch
                        label="Default to custom questions"
                        checked={$defaultCustom}
                        onChange={defaultCustomQuestions.set}
                    />
                    <Row label="Presets">
                        <div>
                            <PresetsDialog
                                presetTypeHint=""
                                triggerLabel="Manage presets"
                            />
                        </div>
                    </Row>
                    <Switch
                        label="Allow Google Plus codes"
                        checked={$plusCodes}
                        onChange={allowGooglePlusCodes.set}
                    />
                    <Switch
                        label="Auto save"
                        checked={$autoSave}
                        onChange={autoSave.set}
                    />
                </div>
            </details>
        </div>
    );
};
