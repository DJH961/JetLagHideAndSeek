/** Before a round: how to play, and a page for each way. */
import { useStore } from "@nanostores/react";
import { type FormEvent, useRef, useState } from "react";

import { useRadiusText, useTeam } from "@/components/flow/SetupPage";
import { primaryClass } from "@/components/hider/styles";
import {
    CircleDot,
    ClipboardList,
    Hourglass,
    Layers,
    Link,
    MapPin,
    Play,
    QrCode,
    Smartphone,
    Users,
} from "@/components/icons";
import { SwitchAsk } from "@/components/RoleDialog";
import { NoGpsRow } from "@/components/settings/LocationRows";
import {
    Cell,
    CellTable,
    Facts,
    Heading,
    Row,
    Rows,
    SwitchRow,
} from "@/components/tabs/parts";
import { panel, panelSize } from "@/lib/appearance";
import { questions } from "@/lib/context";
import { switchLoses } from "@/lib/game/clearing";
import { NO_NAME, startHiding } from "@/lib/game/clock";
import { hidingMinutesOf, newRound } from "@/lib/game/flow";
import { roundPlan, sizeNow, writeRecords } from "@/lib/game/ledger";
import { handPlace, noGps } from "@/lib/gps";
import { hider } from "@/lib/hider";
import { setHiderEnabled } from "@/lib/hiderController";
import { openPage, resetPages } from "@/lib/panelPages";
import { placeMe } from "@/lib/placeMe";
import { openText } from "@/lib/share/incoming";
import { choose, forgetChoice, missingChoice } from "@/lib/share/roomChoice";
import { startRoom } from "@/lib/share/roomSession";
import { forgetOtherAreas, tidyUp } from "@/lib/tidy";
import { cn } from "@/lib/utils";

import { inputClass, Note, Problem } from "./parts";
import { NameField, RoleButtons, useRoomChoice } from "./RoomChoice";

const go = (page: string) => () => openPage("share", page);

const RoomRows = () => (
    <>
        <Row
            icon={Users}
            strong
            title="Start a room"
            hint="Then invite the others with a QR code or link"
            onClick={go("start")}
        />
        <Row
            icon={Link}
            strong
            title="Join a room"
            hint="With the QR code or link of another player"
            onClick={go("join")}
        />
    </>
);

/** The first screen without a room and a round. */
export const HowToPlay = () => (
    <>
        <Heading big plain>
            How do you play?
        </Heading>
        <Rows label="How do you play?">
            <RoomRows />
            <Row
                icon={Smartphone}
                strong
                title="Play on this phone only"
                hint="The others do not need the app"
                onClick={go("alone")}
            />
        </Rows>
    </>
);

/** While a round runs on this phone only. */
export const PlayTogether = () => (
    <Rows>
        <RoomRows />
    </Rows>
);

const MISSING = {
    name: "Enter your name",
    role: "Choose seeker or hider",
} as const;

export const StartRoom = () => {
    const choice = useRoomChoice();
    const form = useRef<HTMLFormElement>(null);
    const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
    /** Tapped too early: shows where to go on. */
    const [asked, setAsked] = useState(false);
    const missing = missingChoice(choice);
    const unanswered = useStore(questions).filter(
        (q) => (q.data as { answered?: boolean }).answered === false,
    ).length;

    const start = async (event: FormEvent) => {
        event.preventDefault();
        if (state === "busy") return;
        if (missing) {
            setAsked(true);
            form.current
                ?.querySelector<HTMLElement>(
                    missing === "name" ? "input" : "[role=group] button",
                )
                ?.focus();
            return;
        }
        setState("busy");
        const undo = choice.apply();
        try {
            await startRoom(choice.name.trim());
            forgetChoice();
            // Questions taken along keep their photos
            void (questions.get().length ? forgetOtherAreas() : tidyUp());
            if (choice.role === "hider") {
                panelSize.set("half");
                panel.set("hider");
            }
        } catch {
            undo();
            setState("failed");
        }
    };

    return (
        <form
            ref={form}
            noValidate
            aria-label="Start a room"
            className="flex flex-col gap-2"
            onSubmit={(event) => void start(event)}
        >
            <div className="mx-2 flex flex-col gap-1">
                <NameField choice={choice} />
                <div
                    className={cn(
                        "rounded-md",
                        asked && missing === "role" && "ring-2 ring-ring",
                    )}
                >
                    <RoleButtons role={choice.role} onChoose={choice.setRole} />
                </div>
            </div>
            {choice.role === "seeker" && (
                <Rows>
                    <SwitchRow
                        icon={MapPin}
                        title="Share my live location"
                        hint="For teammates and the endgame warning"
                        checked={choice.share}
                        onChange={choice.setShare}
                    />
                </Rows>
            )}
            {choice.role && (
                <Rows>
                    <NoGpsRow />
                </Rows>
            )}
            {choice.role === "hider" && unanswered > 0 && (
                <div className="px-4">
                    <Note>
                        {unanswered === 1
                            ? "Your 1 unanswered question becomes a draft"
                            : `Your ${unanswered} unanswered questions become drafts`}{" "}
                        only seekers can see.
                    </Note>
                </div>
            )}
            <button
                type="submit"
                className={cn(primaryClass, "mx-2")}
                disabled={state === "busy"}
            >
                <Users aria-hidden className="size-4" />
                {state === "busy"
                    ? "Starting…"
                    : missing
                      ? MISSING[missing]
                      : choice.shares
                        ? "Start and share location"
                        : "Start the room"}
            </button>
            {state === "failed" && (
                <div className="px-4">
                    <Problem>
                        Could not start the room. Check your connection and try
                        again.
                    </Problem>
                </div>
            )}
            <div className="px-4">
                <Note>
                    Next you invite the others and set up the round. A room is
                    deleted 30 days after its last change.
                </Note>
            </div>
        </form>
    );
};

export const JoinRoom = () => {
    const [text, setText] = useState("");
    const field = useRef<HTMLInputElement>(null);

    const open = async (event: FormEvent) => {
        event.preventDefault();
        let link = text.trim();
        if (!link) {
            try {
                link = (await navigator.clipboard.readText()).trim();
            } catch {
                // Not allowed: by hand, then
            }
        }
        if (!link) return field.current?.focus();
        openText(link);
        setText("");
    };

    return (
        <>
            <Rows>
                <Row
                    icon={QrCode}
                    title="Scan the QR code"
                    hint="With your phone’s camera. The others find it in Game, under Players"
                />
            </Rows>
            <form
                noValidate
                aria-label="Join with a link"
                className="mx-2 flex flex-col gap-1"
                onSubmit={(event) => void open(event)}
            >
                <input
                    ref={field}
                    aria-label="Link to the room"
                    placeholder="Or paste the link here"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    className={inputClass}
                />
                <button type="submit" className={primaryClass}>
                    <Link aria-hidden className="size-4" />
                    {text.trim() ? "Open the room" : "Paste the link"}
                </button>
            </form>
            <div className="px-4">
                <Note>
                    Then you enter your name and join as seeker or hider.
                </Note>
            </div>
        </>
    );
};

/** The clock of this phone alone. */
export const PlayAlone = () => {
    const choice = useRoomChoice();
    const size = useStore(sizeNow);
    const minutes = hidingMinutesOf(useStore(roundPlan), size);
    const radius = useRadiusText();
    const { name } = useTeam();
    const now = useStore(hider).enabled ? "hider" : "seeker";
    // Nobody else's drafts are here, so the role of the map will do
    const role = choice.role ?? now;
    const loses = useStore(switchLoses);
    const [asking, setAsking] = useState(false);
    const start = (fresh: boolean) => {
        // Before the clock starts, which it would clear as well
        if (fresh) newRound();
        if (!startHiding({ minutes, team: name })) return;
        if (role !== now) setHiderEnabled(role === "hider");
        // A name typed for a room may still be of use
        choose({ role: undefined });
        writeRecords({ "q:plan": null });
        resetPages("share");
        if (role === "seeker" && noGps.get() && !handPlace.get()) {
            placeMe();
        }
    };
    return (
        <>
            <div className="mx-2">
                <RoleButtons role={role} onChoose={choice.setRole} />
            </div>
            <CellTable>
                <Cell
                    icon={Hourglass}
                    title="Hiding time"
                    value={`${minutes} min`}
                    onClick={go("setup-time")}
                />
                <Cell
                    icon={Users}
                    title="Who hides"
                    value={name === NO_NAME ? "Add a name" : name}
                    onClick={go("setup-team")}
                />
                <Cell
                    wide
                    icon={ClipboardList}
                    title="Set-up and house rules"
                    onClick={go("setup")}
                >
                    <Facts
                        items={[
                            {
                                icon: Layers,
                                text: size[0].toUpperCase() + size.slice(1),
                            },
                            { icon: CircleDot, text: radius },
                        ]}
                    />
                </Cell>
            </CellTable>
            <Rows>
                <NoGpsRow />
            </Rows>
            <button
                type="button"
                className={cn(primaryClass, "mx-2")}
                onClick={() => {
                    if (role !== now && loses) setAsking(true);
                    else start(false);
                }}
            >
                <Play aria-hidden className="size-4" />
                Start hiding time
            </button>
            <div className="px-4">
                <Note>The clock is only on this phone.</Note>
            </div>
            <SwitchAsk
                open={asking}
                onOpenChange={setAsking}
                onChoose={start}
            />
        </>
    );
};
