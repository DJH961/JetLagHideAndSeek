import { useStore } from "@nanostores/react";
import { useEffect, useRef, useState } from "react";
import { ToastContainer } from "react-toastify";

import { AskSheet } from "@/components/game/AskSheet";
import { AskThere } from "@/components/game/AskThere";
import { CardReminder } from "@/components/game/CardReminder";
import { GameStrip } from "@/components/game/GameStrip";
import { toastSign } from "@/components/game/NoticeToast";
import { PinOffSheet } from "@/components/game/PinOffSheet";
import { HiderPanel } from "@/components/HiderPanel";
import { HiderIcon, MapPinOff, SeekerIcon } from "@/components/icons";
import { Map } from "@/components/Map";
import { QuestionList } from "@/components/QuestionList";
import { Rulebook } from "@/components/rulebook/Rulebook";
import { LinkOpener, SharePanel } from "@/components/SharePanel";
import { StationsPanel } from "@/components/stations/StationsPanel";
import { StopStrip } from "@/components/stations/StopLines";
import { isDark, panel, panelSize } from "@/lib/appearance";
import { applyDefaultEdition } from "@/lib/applyEdition";
import { leafletMapContext } from "@/lib/context";
import { areaCards } from "@/lib/game/areaCards";
import { gameClock, startLedger } from "@/lib/game/ledger";
import { startOwnPhotos } from "@/lib/game/ownPhotos";
import { blockedBy } from "@/lib/game/passenger";
import { startPlaces } from "@/lib/game/places";
import { startRegional } from "@/lib/game/regional";
import { watchSendings } from "@/lib/game/sending";
import { hider, hidesLocation } from "@/lib/hider";
import { openPage, resetPages, startPhoneBack } from "@/lib/panelPages";
import { startLooks } from "@/lib/portraits";
import { startSeekersOnMap } from "@/lib/seekersOnMap";
import { startRoomPrepare } from "@/lib/share/roomPrepare";
import { topItems } from "@/lib/topItems";
import { cn } from "@/lib/utils";
import { startWakeLock } from "@/lib/wakeLock";
import { startWarmUp } from "@/lib/warmUp";

import { AreaChangeBar } from "./AreaChangeBar";
import { BottomBar } from "./BottomBar";
import { CursePopup } from "./curses/Curses";
import { PassengerScreen } from "./curses/Passenger";
import { FlowScreens } from "./flow/FlowScreens";
import { PhotoChips } from "./game/PhotoChips";
import { DrawShow } from "./game/RandomDraw";
import { EventNotices } from "./GameNotices";
import { Reminders } from "./hider/Reminders";
import { NewRoundNews } from "./NewRound";
import { PanelSheet } from "./PanelSheet";
import { PlacePicker } from "./PlacePicker";
import { RoleDialog } from "./RoleDialog";
import { Safe } from "./Safe";
import { SettingsPanel } from "./SettingsPanel";
import { EndgameSlot } from "./stations/EndgameBar";
import { ThemeController } from "./ThemeController";
import { TutorialDialog } from "./TutorialDialog";
import { UpdateNotice } from "./UpdateNotice";

/** The part of the screen left by the on-screen keyboard, while it is open. */
const useKeyboardViewport = () => {
    const [area, setArea] = useState<{ top: number; height: number } | null>(
        null,
    );

    useEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) return;
        const update = () => {
            const open =
                viewport.scale < 1.05 &&
                window.innerHeight - viewport.height > 150;
            setArea(
                open
                    ? { top: viewport.offsetTop, height: viewport.height }
                    : null,
            );
        };
        viewport.addEventListener("resize", update);
        viewport.addEventListener("scroll", update);
        return () => {
            viewport.removeEventListener("resize", update);
            viewport.removeEventListener("scroll", update);
        };
    }, []);

    return area;
};

/** So that nobody wonders where their zone went. It tells nothing itself. */
const HiddenChip = () =>
    useStore(hidesLocation) ? (
        <button
            type="button"
            aria-label="Your location is hidden. Open Hideout"
            onClick={() => openPage("hider", undefined, "half")}
            className="pointer-events-auto flex size-11 shrink-0 items-center justify-center rounded-md border border-input bg-card text-card-foreground shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <MapPinOff aria-hidden className="size-4" />
        </button>
    ) : null;

const TopBar = () => {
    const { enabled } = useStore(hider);
    // A strip above the map already keeps clear of the notch
    const clock = useStore(gameClock);
    const strip = useStore(topItems).length > 0 || !!clock;
    const [confirming, setConfirming] = useState(false);
    const Icon = enabled ? HiderIcon : SeekerIcon;
    const role = enabled ? "hider" : "seeker";

    return (
        <div
            className={cn(
                "pointer-events-none absolute inset-x-0 top-0 z-[1020] flex flex-col items-center gap-2 p-2 group-[.fullscreen]:hidden md:max-w-xl",
                !strip && "pt-[calc(env(safe-area-inset-top)+0.5rem)]",
            )}
        >
            <div className="flex w-full gap-2">
                <PlacePicker className="pointer-events-auto min-w-0 flex-1" />
                <HiddenChip />
                <div
                    className="pointer-events-auto shrink-0"
                    data-tutorial-id="role-switch"
                >
                    <button
                        type="button"
                        aria-haspopup="dialog"
                        aria-label={`You are a ${role}. Change role`}
                        onClick={() => setConfirming(true)}
                        className="flex h-11 items-center gap-2 rounded-md border border-input bg-card px-3 font-show text-[13px] text-card-foreground shadow-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <Icon aria-hidden className="size-4" />
                        {enabled ? "Hider" : "Seeker"}
                    </button>
                </div>
            </div>
            <AreaChangeBar />
            <PhotoChips />
            <EndgameSlot />
            <RoleDialog open={confirming} onOpenChange={setConfirming} />
        </div>
    );
};

export const AppShell = () => {
    const $panel = useStore(panel);
    const $size = useStore(panelSize);
    const $isDark = useStore(isDark);
    const mapArea = useRef<HTMLDivElement>(null);
    const [typing, setTyping] = useState(false);
    const keyboard = useKeyboardViewport();
    const hiding = useStore(hider).enabled;
    // This seeker may not use the app: only the clock, alerts and a notice
    const blocked = !!useStore(blockedBy);

    // The Hideout tab only exists while hiding
    useEffect(() => {
        if (hiding) return;
        resetPages("hider");
        if ($panel === "hider") panel.set("map");
    }, [hiding, $panel]);

    useEffect(applyDefaultEdition, []);
    useEffect(startSeekersOnMap, []);
    useEffect(startPlaces, []);
    useEffect(() => startPhoneBack(), []);
    useEffect(startWarmUp, []);
    useEffect(startWakeLock, []);
    useEffect(startRoomPrepare, []);
    useEffect(startLedger, []);
    useEffect(watchSendings, []);
    useEffect(startLooks, []);
    useEffect(startRegional, []);
    // Shows the regional curses everywhere once they are loaded
    useStore(areaCards);
    useEffect(startOwnPhotos, []);

    // Leaflet only notices window resizes by itself
    useEffect(() => {
        const observer = new ResizeObserver(() =>
            leafletMapContext.get()?.invalidateSize(),
        );
        observer.observe(mapArea.current!);
        return () => observer.disconnect();
    }, []);

    return (
        <div
            className="fixed inset-x-0 top-0 flex h-[100dvh] flex-col overflow-hidden bg-background text-foreground"
            style={keyboard ?? undefined}
        >
            <ThemeController />
            <div className="contents" inert={blocked}>
                <Safe>
                    <GameStrip blocked={blocked} />
                </Safe>
            </div>
            {!blocked && (
                <Safe>
                    <StopStrip />
                </Safe>
            )}
            <div
                className="relative min-h-0 flex-1 md:flex"
                data-sheet={$panel === "map" ? "closed" : $size}
            >
                <main className="group relative h-full w-full min-w-0 md:flex-1">
                    {blocked ? (
                        <Safe>
                            <PassengerScreen />
                        </Safe>
                    ) : (
                        <Safe name="the top bar">
                            <TopBar />
                        </Safe>
                    )}
                    <div
                        ref={mapArea}
                        inert={blocked}
                        id="map-modal-dialog-container-leaflet"
                        className={cn("h-full w-full", blocked && "invisible")}
                    >
                        <Safe name="the map">
                            <Map className="h-full w-full" />
                        </Safe>
                    </div>
                    <UpdateNotice />
                    <ToastContainer
                        position="top-center"
                        limit={2}
                        pauseOnFocusLoss={false}
                        autoClose={3000}
                        hideProgressBar
                        closeOnClick
                        icon={toastSign}
                        theme={$isDark ? "dark" : "light"}
                    />
                </main>
                {!blocked && (
                    <PanelSheet
                        typing={typing && $panel !== "map"}
                        onTypingChange={setTyping}
                        panels={{
                            questions: (
                                <Safe name="the questions">
                                    <QuestionList />
                                </Safe>
                            ),
                            stations: (
                                <Safe name="the stations">
                                    <StationsPanel />
                                </Safe>
                            ),
                            hider: (
                                <Safe name="the hider panel">
                                    <HiderPanel />
                                </Safe>
                            ),
                            share: (
                                <Safe name="the room panel">
                                    <SharePanel />
                                </Safe>
                            ),
                            settings: (
                                <Safe name="the settings">
                                    <SettingsPanel />
                                </Safe>
                            ),
                        }}
                    />
                )}
            </div>
            {!typing && !blocked && (
                <Safe name="the menu">
                    <BottomBar />
                </Safe>
            )}
            {!blocked && (
                <>
                    <Safe>
                        <LinkOpener />
                    </Safe>
                    <Safe>
                        <TutorialDialog />
                    </Safe>
                </>
            )}
            <Safe>
                <EventNotices />
            </Safe>
            <Safe>
                <NewRoundNews />
            </Safe>
            {!blocked && (
                <Safe>
                    <CardReminder />
                    <Reminders />
                    <AskSheet />
                    <PinOffSheet />
                    <AskThere />
                    <DrawShow />
                </Safe>
            )}
            <Safe>
                <CursePopup />
            </Safe>
            {!blocked && (
                <>
                    <Safe name="the game screens">
                        <FlowScreens />
                    </Safe>
                    <Safe name="the rules">
                        <Rulebook />
                    </Safe>
                </>
            )}
        </div>
    );
};
