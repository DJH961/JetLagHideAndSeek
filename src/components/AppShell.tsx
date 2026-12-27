import { useStore } from "@nanostores/react";
import { EyeOff, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ToastContainer } from "react-toastify";

import { HiderPanel } from "@/components/HiderPanel";
import { Map } from "@/components/Map";
import { QuestionList } from "@/components/QuestionList";
import { LinkOpener, SharePanel } from "@/components/SharePanel";
import { StationsPanel } from "@/components/ZoneSidebar";
import { isDark, panel, panelSize } from "@/lib/appearance";
import { applyDefaultEdition } from "@/lib/applyEdition";
import { leafletMapContext } from "@/lib/context";
import { hider } from "@/lib/hider";
import { setHiderEnabled } from "@/lib/hiderController";
import { startSeekersOnMap } from "@/lib/seekersOnMap";
import { startRoomPrepare } from "@/lib/share/roomPrepare";
import { room } from "@/lib/share/roomSession";
import { startWakeLock } from "@/lib/wakeLock";

import { BottomBar } from "./BottomBar";
import { EndgameBanner, EventNotices, LocationStrip } from "./GameNotices";
import { NewRoundNews } from "./NewRound";
import { PanelSheet } from "./PanelSheet";
import { PlacePicker } from "./PlacePicker";
import { SettingsPanel } from "./SettingsPanel";
import { SetupCard } from "./SetupCard";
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

const TopBar = () => {
    const { enabled } = useStore(hider);
    const inRoom = !!useStore(room);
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
        <div className="pointer-events-none absolute inset-x-0 top-0 z-[1020] flex flex-col items-center gap-2 p-2 pt-[calc(env(safe-area-inset-top)+0.5rem)] group-[.fullscreen]:hidden md:max-w-xl">
            <div className="flex w-full gap-2">
                <PlacePicker className="pointer-events-auto min-w-0 flex-1" />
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

    // The Hider tab only exists while hiding
    useEffect(() => {
        if (!hiding && $panel === "hider") panel.set("map");
    }, [hiding, $panel]);

    useEffect(applyDefaultEdition, []);
    useEffect(startSeekersOnMap, []);
    useEffect(startWakeLock, []);
    useEffect(startRoomPrepare, []);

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
            <EndgameBanner />
            <div
                className="relative min-h-0 flex-1 md:flex"
                data-sheet={$panel === "map" ? "closed" : $size}
            >
                <main className="group relative h-full w-full min-w-0 md:flex-1">
                    <TopBar />
                    <div
                        ref={mapArea}
                        id="map-modal-dialog-container-leaflet"
                        className="h-full w-full"
                    >
                        <Map className="h-full w-full" />
                    </div>
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1010] flex justify-center p-2 pb-7 group-[.fullscreen]:hidden [&>*]:pointer-events-auto">
                        <SetupCard />
                    </div>
                    <ToastContainer
                        position="top-center"
                        limit={3}
                        autoClose={3000}
                        hideProgressBar
                        closeOnClick
                        theme={$isDark ? "dark" : "light"}
                    />
                </main>
                <PanelSheet
                    typing={typing && $panel !== "map"}
                    onTypingChange={setTyping}
                    panels={{
                        questions: <QuestionList />,
                        stations: <StationsPanel />,
                        hider: <HiderPanel />,
                        share: <SharePanel />,
                        settings: <SettingsPanel />,
                    }}
                />
            </div>
            {!typing && <BottomBar />}
            <LinkOpener />
            <TutorialDialog />
            <EventNotices />
            <NewRoundNews />
        </div>
    );
};
