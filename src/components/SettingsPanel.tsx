/** The Settings tab: what is only for this phone. */
import { useStore } from "@nanostores/react";

import {
    Eye,
    GraduationCap,
    Map as MapIcon,
    RotateCcw,
    Settings,
    SunMoon,
} from "@/components/icons";
import { colorblindMode, questionColours, theme } from "@/lib/appearance";
import { baseTileLayer, showTutorial, tutorialStep } from "@/lib/context";
import { openGameSetup } from "@/lib/gameTab";
import { openPage } from "@/lib/panelPages";

import { Resets } from "./flow/Resets";
import { NotificationRows, SoundPage } from "./game/NotificationSettings";
import { KeepScreenOn } from "./KeepScreenOn";
import { AdvancedPage } from "./settings/AdvancedPage";
import { LocationRows } from "./settings/LocationRows";
import { MapStylePage, styleName } from "./settings/MapStylePage";
import { ChoiceRow } from "./tabs/ChoiceRow";
import { Heading, Row, Rows, SwitchRow, Tile, Tiles } from "./tabs/parts";
import { TabPages } from "./tabs/TabPages";
import { Segmented } from "./ui/segmented";

const Main = () => {
    const $theme = useStore(theme);
    const colorblind = useStore(colorblindMode);
    const colours = useStore(questionColours);
    const tiles = useStore(baseTileLayer);
    return (
        <>
            <Heading big>Notifications and screen</Heading>
            <Rows>
                <NotificationRows />
                <KeepScreenOn />
            </Rows>
            <Heading big>Map and look</Heading>
            <Rows>
                <div className="flex min-h-[52px] items-center gap-3 px-4 py-1">
                    <SunMoon className="size-5 shrink-0" aria-hidden />
                    <Segmented
                        label="Theme"
                        value={$theme}
                        options={[
                            { value: "system", label: "System" },
                            { value: "light", label: "Light" },
                            { value: "dark", label: "Dark" },
                        ]}
                        onChange={theme.set}
                        className="min-w-0 flex-1"
                    />
                </div>
                <LocationRows />
                <Row
                    icon={MapIcon}
                    title="Map style"
                    value={styleName(tiles)}
                    onClick={() => openPage("settings", "map-style")}
                />
                <SwitchRow
                    icon={Eye}
                    title="Colorblind mode"
                    hint="Patterns as well as colors"
                    checked={colorblind}
                    onChange={colorblindMode.set}
                />
                <ChoiceRow
                    title="Question colors"
                    value={colours}
                    options={[
                        { value: "kind", label: "By kind" },
                        { value: "own", label: "One per question" },
                    ]}
                    onChange={questionColours.set}
                />
            </Rows>
            <Tiles cols={3}>
                <Tile
                    icon={GraduationCap}
                    label="Tutorial"
                    onClick={() => {
                        tutorialStep.set(0);
                        showTutorial.set(true);
                    }}
                />
                <Tile
                    icon={Settings}
                    label="Advanced"
                    onClick={() => openPage("settings", "advanced")}
                />
                <Tile
                    icon={RotateCcw}
                    label="Reset"
                    onClick={() => openPage("settings", "reset")}
                />
            </Tiles>
            <button
                type="button"
                className="-mt-1 min-h-11 px-4 text-left text-[13px] text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                onClick={() => openGameSetup()}
            >
                Rules and size are in{" "}
                <span className="underline underline-offset-4">
                    Game, under Set-up
                </span>
                .
            </button>
        </>
    );
};

export const SettingsPanel = () => (
    <TabPages
        panel="settings"
        root={{ content: <Main /> }}
        pages={{
            sound: { title: "Sound and vibration", content: <SoundPage /> },
            "map-style": { title: "Map style", content: <MapStylePage /> },
            advanced: { title: "Advanced", content: <AdvancedPage /> },
            reset: { title: "Reset", content: <Resets /> },
        }}
    />
);
