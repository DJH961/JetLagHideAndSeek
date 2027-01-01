/** What is rarely needed, sorted by what it is about. */
import { useStore } from "@nanostores/react";
import { type ReactNode, useRef } from "react";
import { toast } from "react-toastify";

import { DeckSettings } from "@/components/deck/DeckSettings";
import { actionClass, inputClass } from "@/components/hider/styles";
import {
    ClipboardCopy,
    ClipboardPaste,
    Download,
    ExternalLink,
    Upload,
} from "@/components/icons";
import PresetsDialog from "@/components/PresetsDialog";
import { openRulebook } from "@/components/rulebook/Rulebook";
import { HiderStations } from "@/components/stations/HiderStations";
import { Heading, Row, Rows, SwitchRow } from "@/components/tabs/parts";
import { Select } from "@/components/ui/select";
import { AppVersion } from "@/components/UpdateNotice";
import {
    allowGooglePlusCodes,
    autoSave,
    customInitPreference,
    defaultCustomQuestions,
    overpassCustomHost,
    overpassHost,
    permanentOverlay,
    thunderforestApiKey,
} from "@/lib/context";
import { deckSets } from "@/lib/game/hiderDeck";
import { hider } from "@/lib/hider";
import { OVERPASS_HOSTS } from "@/maps/api/constants";

import { clipboardText, copyMap, loadMap, saveToFile } from "./mapFile";

/** A row with a control, which goes below the title where it is narrow. */
const Setting = ({
    title,
    hint,
    children,
}: {
    title: string;
    hint?: string;
    children: ReactNode;
}) => (
    <div className="flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1">
        <span className="min-w-0 flex-1 basis-28 leading-tight">
            <span className="block break-words text-[15px]">{title}</span>
            {hint && (
                <span className="mt-0.5 block text-[13px] text-muted-foreground">
                    {hint}
                </span>
            )}
        </span>
        <div className="flex max-w-full flex-wrap gap-1">{children}</div>
    </div>
);

const Playing = () => {
    const hiding = useStore(hider).enabled;
    const cards = useStore(deckSets);
    if (!hiding && !cards) return null;
    return (
        <>
            <Heading big>Hiding</Heading>
            <Rows>
                <HiderStations />
                <DeckSettings />
            </Rows>
        </>
    );
};

const Questions = () => {
    const init = useStore(customInitPreference);
    const custom = useStore(defaultCustomQuestions);
    const plusCodes = useStore(allowGooglePlusCodes);
    const saves = useStore(autoSave);
    return (
        <>
            <Heading big>Questions</Heading>
            <Rows>
                <Setting title="New custom questions">
                    <div className="w-44">
                        <Select
                            trigger="New custom questions"
                            options={{
                                ask: "Ask each time",
                                blank: "Start blank",
                                prefill: "Copy from current",
                            }}
                            value={init}
                            onValueChange={customInitPreference.set}
                        />
                    </div>
                </Setting>
                <SwitchRow
                    title="Default to custom questions"
                    checked={custom}
                    onChange={defaultCustomQuestions.set}
                />
                <Setting title="Presets">
                    <PresetsDialog
                        presetTypeHint=""
                        trigger={
                            <button type="button" className={actionClass}>
                                Manage presets
                            </button>
                        }
                    />
                </Setting>
                <SwitchRow
                    title="Allow Google Plus codes"
                    checked={plusCodes}
                    onChange={allowGooglePlusCodes.set}
                />
                <SwitchRow
                    title="Auto save"
                    checked={saves}
                    onChange={autoSave.set}
                />
            </Rows>
        </>
    );
};

const pasteOverlay = async () => {
    const text = await clipboardText();
    if (text === null) return;
    try {
        permanentOverlay.set(JSON.parse(text));
    } catch {
        toast.error("The clipboard holds no GeoJSON");
    }
};

const MapData = () => {
    const host = useStore(overpassHost);
    const ownHost = useStore(overpassCustomHost);
    const key = useStore(thunderforestApiKey);
    const overlay = useStore(permanentOverlay);
    return (
        <>
            <Heading big>Map data</Heading>
            <Rows>
                <Setting title="Overpass server">
                    <div className="w-44">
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
                            value={host}
                            onValueChange={overpassHost.set}
                        />
                    </div>
                    {host === "custom" && (
                        <input
                            className={inputClass}
                            aria-label="Custom Overpass server"
                            value={ownHost}
                            onChange={(e) =>
                                overpassCustomHost.set(e.target.value)
                            }
                            placeholder="https://example.org/api/interpreter"
                        />
                    )}
                </Setting>
                <div className="px-4 pb-2">
                    <span className="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
                        <span className="text-[15px]">Thunderforest key</span>
                        <a
                            href="https://manage.thunderforest.com/users/sign_up?price=hobby-project-usd"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex min-h-11 items-center gap-1.5 text-[13px] underline underline-offset-4"
                        >
                            Get a free key
                            <ExternalLink className="size-3.5" aria-hidden />
                        </a>
                    </span>
                    <input
                        className={inputClass}
                        aria-label="Thunderforest key"
                        value={key}
                        onChange={(e) =>
                            thunderforestApiKey.set(e.target.value)
                        }
                        placeholder="Preset, or paste your own"
                    />
                </div>
                <Setting
                    title="Map overlay"
                    hint={overlay ? "An overlay is shown" : "None"}
                >
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => void pasteOverlay()}
                    >
                        Paste GeoJSON
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        disabled={!overlay}
                        onClick={() => permanentOverlay.set(null)}
                    >
                        Remove
                    </button>
                </Setting>
            </Rows>
        </>
    );
};

const SaveAndLoad = () => {
    const file = useRef<HTMLInputElement>(null);
    return (
        <>
            <Heading big>Save and load the map</Heading>
            <input
                ref={file}
                type="file"
                accept="application/json,.json,.geojson"
                className="hidden"
                onChange={(e) => {
                    const chosen = e.target.files?.[0];
                    e.target.value = "";
                    chosen
                        ?.text()
                        .then(loadMap)
                        .catch(() => toast.error("Could not read the file"));
                }}
            />
            <Rows>
                <Setting title="Map file">
                    <button
                        type="button"
                        className={actionClass}
                        onClick={saveToFile}
                    >
                        <Download className="size-4" aria-hidden />
                        Save
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => file.current?.click()}
                    >
                        <Upload className="size-4" aria-hidden />
                        Load
                    </button>
                </Setting>
                <Setting title="Map as text">
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => void copyMap()}
                    >
                        <ClipboardCopy className="size-4" aria-hidden />
                        Copy
                    </button>
                    <button
                        type="button"
                        className={actionClass}
                        onClick={async () => {
                            const text = await clipboardText();
                            if (text !== null) loadMap(text);
                        }}
                    >
                        <ClipboardPaste className="size-4" aria-hidden />
                        Paste
                    </button>
                </Setting>
            </Rows>
        </>
    );
};

export const AdvancedPage = () => (
    <>
        <Playing />
        <Questions />
        <MapData />
        <SaveAndLoad />
        <Heading big>About the app</Heading>
        <Rows>
            <AppVersion />
            <Row title="Rulebook" onClick={() => openRulebook()} />
            <a
                href="https://github.com/taibeled/JetLagHideAndSeek"
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[52px] items-center gap-3 px-4 py-1.5 text-[15px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
                <span className="min-w-0 flex-1 leading-tight">
                    Based on the original project by taibeled
                </span>
                <ExternalLink
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden
                />
            </a>
        </Rows>
        <p className="px-4 text-xs text-muted-foreground">
            Maps by Leaflet, OpenStreetMap contributors, Thunderforest and
            CARTO. Geometry powered by Esri and Turf.js.
        </p>
    </>
);
