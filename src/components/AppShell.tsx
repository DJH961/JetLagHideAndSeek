import { useStore } from "@nanostores/react";
import { EyeOff, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ToastContainer } from "react-toastify";

import { HiderPanel } from "@/components/HiderPanel";
import { Map } from "@/components/Map";
import { QuestionList } from "@/components/QuestionList";
import { LinkOpener, RoomBadge, SharePanel } from "@/components/SharePanel";
import { StationsPanel } from "@/components/ZoneSidebar";
import { isDark, panel, panelSize } from "@/lib/appearance";
import { applyDefaultEdition } from "@/lib/applyEdition";
import { leafletMapContext } from "@/lib/context";
import { hider } from "@/lib/hider";
import { setHiderEnabled } from "@/lib/hiderController";
import { startSeekersOnMap } from "@/lib/seekersOnMap";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";
import { startWakeLock } from "@/lib/wakeLock";

import { BottomBar } from "./BottomBar";
import { EndgameBanner, EventNotices, LocationStrip } from "./GameNotices";
import { PanelSheet } from "./PanelSheet";
import { PlacePicker } from "./PlacePicker";
import { SettingsPanel } from "./SettingsPanel";
import { ShareButton } from "./ShareButton";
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
import { Segmented } from "./ui/segmented";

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

    return (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-[1020] flex flex-col items-center gap-2 p-2 pt-[calc(env(safe-area-inset-top)+0.5rem)] group-[.fullscreen]:hidden md:max-w-xl">
            <div className="flex w-full gap-2">
                <PlacePicker className="pointer-events-auto min-w-0 flex-1" />
                <div
                    className="pointer-events-auto shrink-0"
                    data-tutorial-id="role-switch"
                >
                    <Segmented
                        label="I am"
                        value={enabled ? "hider" : "seeker"}
                        options={[
                            { value: "seeker", label: "Seeker", icon: Search },
                            { value: "hider", label: "Hider", icon: EyeOff },
                        ]}
                        onChange={(role) => {
                            const next = role === "hider";
                            if (next === enabled) return;
                            // Seekers see drafts, so not by a stray tap
                            if (!next && inRoom) {
                                setConfirming(true);
                                return;
                            }
                            setHiderEnabled(next);
                            if (next) {
                                panelSize.set("half");
                                panel.set("hider");
                            }
                        }}
                        className="shadow-md max-[359px]:[&_svg]:hidden"
                    />
                </div>
            </div>
            <div className="pointer-events-auto empty:hidden">
                <RoomBadge />
            </div>
            <LocationStrip />
            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent className="pointer-events-auto">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Become a seeker?</AlertDialogTitle>
                        <AlertDialogDescription>
                            You will see the seekers&apos; drafts.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="h-11">
                            Cancel
                        </AlertDialogCancel>
                        <AlertDialogAction
                            className="h-11"
                            onClick={() => setHiderEnabled(false)}
                        >
                            Become a seeker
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
                    {/* Under the zoom buttons; beside them on short phones */}
                    <div
                        data-tutorial-id="share-button"
                        className={cn(
                            "absolute right-2.5 top-[calc(env(safe-area-inset-top)+208px)] z-[1020] rounded-md shadow-md group-[.fullscreen]:hidden md:top-[calc(env(safe-area-inset-top)+258px)] [@media(max-width:767px)_and_(max-height:620px)]:right-[58px] [@media(max-width:767px)_and_(max-height:620px)]:top-[calc(env(safe-area-inset-top)+114px)]",
                            $panel !== "map" && "max-md:hidden",
                        )}
                    >
                        <ShareButton />
                    </div>
                    <div
                        ref={mapArea}
                        id="map-modal-dialog-container-leaflet"
                        className="h-full w-full"
                    >
                        <Map className="h-full w-full" />
                    </div>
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
            <ToastContainer
                position="bottom-center"
                limit={3}
                autoClose={3000}
                hideProgressBar
                closeOnClick
                theme={$isDark ? "dark" : "light"}
            />
        </div>
    );
};
