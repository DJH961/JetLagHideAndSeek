import { useStore } from "@nanostores/react";
import {
    Check,
    ChevronDown,
    ClipboardCopy,
    ClipboardPaste,
    Download,
    ExternalLink,
    GraduationCap,
    TrainFront,
    Trash2,
    Upload,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import { colorblindMode, panel, theme } from "@/lib/appearance";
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
    questions,
    showTutorial,
    thunderforestApiKey,
    tutorialStep,
} from "@/lib/context";
import { edition, gameSize } from "@/lib/edition";
import {
    parseMapState,
    readMapState,
    replaceMap,
    serializeMapState,
    undoReplace,
} from "@/lib/share/mapState";
import { cn } from "@/lib/utils";
import { CARTO_API_KEY, OVERPASS_HOSTS } from "@/maps/api/constants";

import { applyEdition, applyGameSize } from "./EditionDialog";
import { PrepareAreaButton } from "./PrepareAreaButton";
import PresetsDialog from "./PresetsDialog";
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
    <section className="border-b px-4 pb-4 pt-5">
        <h3 className="mb-1 text-[17px] font-semibold">{title}</h3>
        <div className="flex flex-col">{children}</div>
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
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5">
        <div className="min-w-0 flex-1 basis-28">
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
        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-md py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
        <div className="flex gap-2">
            <RawInput
                aria-label="Hiding zone radius"
                inputMode="decimal"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => e.key === "Enter" && commit()}
                className="w-20 tabular-nums"
            />
            <div className="w-32">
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

const clearQuestions = () => {
    const before = questions.get();
    if (!before.length) return;
    questions.set([]);
    toast.info(
        <UndoMessage
            text="Questions cleared"
            undo={() => questions.set([...before, ...questions.get()])}
        />,
        { autoClose: 8000, toastId: "questions-cleared" },
    );
};

const fileButton = "h-11 justify-start";

export const SettingsPanel = () => {
    const $edition = useStore(edition);
    const $size = useStore(gameSize);
    const $theme = useStore(theme);
    const $colorblind = useStore(colorblindMode);
    const $tiles = useStore(baseTileLayer);
    const $animate = useStore(animateMapMovements);
    const $autoZoom = useStore(autoZoom);
    const $followMe = useStore(followMe);
    const $host = useStore(overpassHost);
    const $customHost = useStore(overpassCustomHost);
    const $thunderforestKey = useStore(thunderforestApiKey);
    const $overlay = useStore(permanentOverlay);
    const $customInit = useStore(customInitPreference);
    const $defaultCustom = useStore(defaultCustomQuestions);
    const $plusCodes = useStore(allowGooglePlusCodes);
    const $autoSave = useStore(autoSave);
    const questionCount = useStore(questions).length;
    const fileInput = useRef<HTMLInputElement>(null);

    return (
        <div className="pb-6">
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
                        className="w-48"
                    />
                </Row>
                <Row label="Game size" hint="Sets the zone radius">
                    <Segmented
                        label="Game size"
                        value={$size}
                        options={[
                            { value: "small", label: "Small" },
                            { value: "medium", label: "Medium" },
                            { value: "large", label: "Large" },
                        ]}
                        onChange={applyGameSize}
                        className="w-56"
                    />
                </Row>
                <Row label="Hiding zone radius">
                    <RadiusInput />
                </Row>
                <div className="flex flex-col gap-2 py-2">
                    <Button
                        variant="outline"
                        className={fileButton}
                        onClick={() => panel.set("stations")}
                    >
                        <TrainFront aria-hidden /> Choose stations
                    </Button>
                </div>
                <div className="py-2">
                    <PrepareAreaButton />
                </div>
                <Button
                    variant="outline"
                    className={cn(fileButton, "mt-2 text-destructive")}
                    disabled={questionCount === 0}
                    onClick={clearQuestions}
                >
                    <Trash2 aria-hidden /> Clear all questions
                </Button>
            </Section>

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
                        className="w-56"
                    />
                </Row>
                <Switch
                    label="Colourblind mode"
                    hint="Safer colours, patterns and colour names on this phone. Friends see the usual ones."
                    checked={$colorblind}
                    onChange={colorblindMode.set}
                />
                <Row label="Map style">
                    <div className="w-52">
                        <Select
                            trigger="Map style"
                            options={{
                                ...(CARTO_API_KEY && {
                                    voyager: "Standard (follows theme)",
                                    light: "Light",
                                    dark: "Dark",
                                }),
                                transport: "Transport",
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
                <Switch
                    label="Follow me"
                    hint="Shows your GPS position on the map"
                    checked={$followMe}
                    onChange={followMe.set}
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
                <div className="grid grid-cols-2 gap-2 py-2">
                    <Button
                        variant="outline"
                        className={fileButton}
                        onClick={saveToFile}
                    >
                        <Download aria-hidden /> Save file
                    </Button>
                    <Button
                        variant="outline"
                        className={fileButton}
                        onClick={() => fileInput.current?.click()}
                    >
                        <Upload aria-hidden /> Load file
                    </Button>
                    <Button
                        variant="outline"
                        className={fileButton}
                        onClick={copyMap}
                    >
                        <ClipboardCopy aria-hidden /> Copy map
                    </Button>
                    <Button
                        variant="outline"
                        className={fileButton}
                        onClick={async () => {
                            const text = await clipboardText();
                            if (text !== null) loadMap(text);
                        }}
                    >
                        <ClipboardPaste aria-hidden /> Paste map
                    </Button>
                </div>
                <Button
                    variant="outline"
                    className={fileButton}
                    onClick={() => {
                        tutorialStep.set(0);
                        showTutorial.set(true);
                    }}
                >
                    <GraduationCap aria-hidden /> Tutorial
                </Button>
                <a
                    href="https://github.com/taibeled/JetLagHideAndSeek"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 flex min-h-10 items-center gap-1.5 text-[13px] text-muted-foreground underline underline-offset-4"
                >
                    Based on the original project by taibeled
                    <ExternalLink className="size-3.5" aria-hidden />
                </a>
            </Section>

            <details className="group/advanced border-b px-4">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-[17px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                    Advanced
                    <ChevronDown
                        className="size-5 group-open/advanced:rotate-180"
                        aria-hidden
                    />
                </summary>
                <div className="flex flex-col pb-4">
                    <Row
                        label="Overpass server"
                        hint="Others are used if it fails"
                    >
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
                    <Row
                        label="Thunderforest key"
                        hint="For the Transport and Neighbourhood maps"
                    >
                        <Input
                            aria-label="Thunderforest key"
                            value={$thunderforestKey}
                            onChange={(e) =>
                                thunderforestApiKey.set(e.target.value)
                            }
                            placeholder="Paste your key"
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
                        hint="When off, save from the Questions panel"
                        checked={$autoSave}
                        onChange={autoSave.set}
                    />
                </div>
            </details>
        </div>
    );
};
