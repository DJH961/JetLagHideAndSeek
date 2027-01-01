import { useEffect, useRef, useState } from "react";

import { HiderIcon, SeekerIcon } from "@/components/icons";
import { panel, panelSize } from "@/lib/appearance";
import { hidersText, hidesText } from "@/lib/game/clock";
import { see, takeRole } from "@/lib/game/flow";
import { results } from "@/lib/game/ledger";
import type { GameClock } from "@/lib/game/model";
import { players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { teamText } from "@/lib/team";

import { Screen } from "./Screen";

const SHOWN_MS = 10_000;

export const Kickoff = ({
    clock,
    onClose,
}: {
    clock: GameClock;
    onClose: () => void;
}) => {
    const session = room.get()!;
    const hiding = clock.hiders.some((h) => h.clientId === session.clientId);
    // Somebody who joined since then has chosen on their own
    const [mine] = useState(
        () =>
            hiding ||
            session.joinedAt + (session.state.clockOffset ?? 0) <
                clock.hidingFrom,
    );
    const close = useRef(onClose);
    close.current = onClose;
    useEffect(() => {
        see({ kickoff: clock.hidingFrom });
        if (mine) takeRole(hiding ? "hider" : "seeker");
        const timer = setTimeout(() => close.current(), SHOWN_MS);
        return () => clearTimeout(timer);
    }, [clock.hidingFrom, hiding, mine]);

    const hiders = hidersText(clock);
    const seeking = players
        .get()
        .filter((p) => !clock.hiders.some((h) => h.clientId === p.clientId));
    const seekers = teamText(seeking.map((p) => p.name).filter(Boolean));
    const many = (hiding ? clock.hiders : seeking).length > 1;
    const Icon = hiding ? HiderIcon : SeekerIcon;
    const leave = () => {
        panelSize.set("half");
        panel.set(hiding ? "hider" : "map");
        onClose();
    };

    return (
        <Screen label="The game starts" onDismiss={leave} onTap={leave}>
            <div className="flex min-h-full flex-col items-center justify-center gap-4 text-center">
                <Icon aria-hidden className="flow-pop size-20" />
                <h2 className="flow-rise text-balance break-words font-show text-[28px] leading-tight">
                    {hidesText(hiders)}
                    {results.get().length === 0 && " first"}
                </h2>
                {seekers && (
                    <p
                        className="flow-rise text-[22px]"
                        style={{ animationDelay: "0.25s" }}
                    >
                        {seekers} {seekers.includes(" and ") ? "seek" : "seeks"}
                    </p>
                )}
                <p
                    className="flow-rise text-balance rounded-md bg-primary px-4 py-3 text-[20px] font-semibold text-primary-foreground"
                    style={{ animationDelay: "0.55s" }}
                >
                    {hiding
                        ? `You hide. ${clock.hidingMinutes} min to get there`
                        : `You seek. Wait ${clock.hidingMinutes} min, then ask`}
                </p>
                {many && (
                    <p
                        className="flow-rise text-balance text-[17px]"
                        style={{ animationDelay: "0.55s" }}
                    >
                        {hiding
                            ? "Stay together: all of you hide at one station"
                            : "Stay together: you seek as one team"}
                    </p>
                )}
                <p className="text-[13px] text-muted-foreground">
                    Tap to close
                </p>
            </div>
        </Screen>
    );
};
