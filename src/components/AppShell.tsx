import { useStore } from "@nanostores/react";
import { EyeOff, MapPinOff, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ToastContainer } from "react-toastify";

import { AskSheet } from "@/components/game/AskSheet";
import { CardReminder } from "@/components/game/CardReminder";
import { GameStrip } from "@/components/game/GameStrip";
import { RequestPrompt } from "@/components/game/Requests";
import { HiderPanel } from "@/components/HiderPanel";
import { Map } from "@/components/Map";
import { QuestionList } from "@/components/QuestionList";
import { Rulebook } from "@/components/rulebook/Rulebook";
import { LinkOpener, SharePanel } from "@/components/SharePanel";
import { StopStrip } from "@/components/stations/StopLines";
import { StationsPanel } from "@/components/ZoneSidebar";
import { isDark, panel, panelSize } from "@/lib/appearance";
import { applyDefaultEdition } from "@/lib/applyEdition";
import { leafletMapContext } from "@/lib/context";
import { gameClock, startLedger } from "@/lib/game/ledger";
import { blockedBy } from "@/lib/game/passenger";
import { startPlaces } from "@/lib/game/places";
import { hider, hidesLocation } from "@/lib/hider";
import { setHiderEnabled } from "@/lib/hiderController";
import { startSeekersOnMap } from "@/lib/seekersOnMap";
import { startRoomPrepare } from "@/lib/share/roomPrepare";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { startWakeLock } from "@/lib/wakeLock";

import { BottomBar } from "./BottomBar";
import { CurseBanner, CursePopup } from "./curses/Curses";
import { PassengerScreen } from "./curses/Passenger";
import { EndgameBanner, EndgameChip, endgameNews } from "./EndgameBanner";
import { FlowScreens } from "./flow/FlowScreens";
import { AnswerTimer } from "./game/AnswerTimer";
import { PhotoChips } from "./game/PhotoChips";
import { DrawShow } from "./game/RandomDraw";
import { EventNotices, LocationStrip } from "./GameNotices";
import { NewRoundNews } from "./NewRound";
import { PanelSheet } from "./PanelSheet";
import { PlacePicker } from "./PlacePicker";
import { Safe } from "./Safe";
import { SettingsPanel } from "./SettingsPanel";
import { SetupCard } from "./SetupCard";
import { EndgameSlot } from "./stations/EndgameBar";
import { ThemeController } from "./ThemeController";
import { TutorialDialog } from "./TutorialDialog";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "./ui/alert-dialog";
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
            aria-label="Your location is hidden. Open the hider panel"
            onClick={() => {
                panelSize.set("half");
                panel.set("hider");
            }}
            className="pointer-events-auto flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-card text-card-foreground shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <MapPinOff aria-hidden className="size-4" />
        </button>
    ) : null;

const TopBar = () => {
    const { enabled } = useStore(hider);
    const inRoom = !!useStore(room);
    // A strip above the map already keeps clear of the notch
    const clock = useStore(gameClock);
    const banner = useStore(endgameNews);
    const strip = !!clock || banner;
    const [confirming, setConfirming] = useState(false);
    const Icon = enabled ? EyeOff : Search;
    const role = enabled ? "hider" : "seeker";
    const other = enabled ? "seeker" : "hider";

    const change = () => {
        setHiderEnabled(!enabled);
        if (enabled) return;
        panelSize.set("half");
        panel.set("hider");
    };

    return (
        <div
            className={cn(
                "pointer-events-none absolute inset-x-0 top-0 z-[1020] flex flex-col items-center gap-2 p-2 group-[.fullscreen]:hidden md:max-w-xl",
                !strip && "pt-[calc(env(safe-area-inset-top)+0.5rem)]",
            )}
        >
            <div className="flex w-full gap-2">
                <PlacePicker className="pointer-events-auto min-w-0 flex-1" />
                <EndgameChip />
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
                        className="flex h-10 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-[13px] font-semibold text-card-foreground shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <Icon aria-hidden className="size-4" />
                        {enabled ? "Hider" : "Seeker"}
                    </button>
                </div>
            </div>
            <LocationStrip />
            <AnswerTimer />
            <PhotoChips />
            <EndgameSlot />
            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent className="pointer-events-auto">
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            You are a {role}. Become a {other}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {inRoom
                                ? enabled
                                    ? "The room is live. You would see the seekers' drafts, so only do this if you stop hiding."
                                    : "The room is live. You would stop sharing your location and no longer see drafts."
                                : enabled
                                  ? "Your station and spot stay saved on this phone."
                                  : "You then choose your station and get the answer to every question."}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="h-11">
                            Stay a {role}
                        </AlertDialogCancel>
                        <AlertDialogAction className="h-11" onClick={change}>
                            Become a {other}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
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

    // The Hider tab only exists while hiding
    useEffect(() => {
        if (!hiding && $panel === "hider") panel.set("map");
    }, [hiding, $panel]);

    useEffect(applyDefaultEdition, []);
    useEffect(startSeekersOnMap, []);
    useEffect(startPlaces, []);
    useEffect(startWakeLock, []);
    useEffect(startRoomPrepare, []);
    useEffect(startLedger, []);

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
            <Safe>
                <EndgameBanner />
            </Safe>
            <div className="contents" inert={blocked}>
                <Safe>
                    <GameStrip />
                </Safe>
            </div>
            {!blocked && (
                <>
                    <Safe>
                        <RequestPrompt />
                    </Safe>
                    <Safe>
                        <CurseBanner />
                    </Safe>
                    <Safe>
                        <StopStrip />
                    </Safe>
                </>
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
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1010] flex justify-center p-2 pb-7 group-[.fullscreen]:hidden [&>*]:pointer-events-auto">
                        <Safe>
                            <SetupCard />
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
                    <AskSheet />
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
