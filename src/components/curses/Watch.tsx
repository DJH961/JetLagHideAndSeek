/** What runs beside the curses: circles, guesses, hangman, photos, moves. */
import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import { useEffect, useState } from "react";

import { primaryClass } from "@/components/hider/styles";
import { Footprints } from "@/components/icons";
import { Sheet } from "@/components/share/parts";
import { questions } from "@/lib/context";
import { secrets } from "@/lib/game/curseEffects";
import { startCurseShots } from "@/lib/game/curseShots";
import { replyHangman } from "@/lib/game/hangman";
import { curses, gameNow, moves, second } from "@/lib/game/ledger";
import { judgeGuesses, ruleOutGuess } from "@/lib/game/longShot";
import { drawInfo, dropGone, infoOf } from "@/lib/game/mapInfo";
import type { Moved } from "@/lib/game/model";
import {
    forgetAnswers,
    lastMove,
    leaveZone,
    movingNow,
    oldAnswers,
} from "@/lib/game/move";
import { hider } from "@/lib/hider";
import { loadStations } from "@/maps/stations";

/** What this phone has done once; undone by hand it stays undone. */
const seen = persistentAtom<string[]>("curseSeen", [], {
    encode: JSON.stringify,
    decode: JSON.parse,
});

const firstTime = (id: string) => {
    if (seen.get().includes(id)) return false;
    seen.set([...seen.get().slice(-299), id]);
    return true;
};

/** For seekers: what the Move card means for them. */
const MoveNews = ({ move, onClose }: { move: Moved; onClose: () => void }) => (
    <Sheet label="The hiders move" onDismiss={onClose}>
        <h2 className="flex items-center gap-2 font-show text-[19px] leading-tight">
            <Footprints aria-hidden className="size-6 shrink-0" />
            The hiders move
        </h2>
        <p className="text-[17px]">
            They leave <b>{move.from.name}</b> and have {move.minutes} min to
            find another zone. The clock stands still.
        </p>
        <p className="text-[15px]">
            Stay where you are until then, without questions. The answers so far
            no longer count, so they are off on your map.
        </p>
        <button type="button" className={primaryClass} onClick={onClose}>
            OK
        </button>
    </Sheet>
);

export const CurseWatch = () => {
    const hiding = useStore(hider).enabled;
    const station = useStore(hider).station?.id;
    const list = useStore(curses);
    const moved = useStore(moves);
    const asked = useStore(questions);
    const mine = useStore(secrets);
    const tick = useStore(second);
    const [news, setNews] = useState<Moved | null>(null);

    useEffect(startCurseShots, []);

    useEffect(() => {
        if (hiding) {
            replyHangman();
            void judgeGuesses(() => loadStations());
            return;
        }
        for (const curse of list) {
            if (infoOf(curse) && firstTime(`circle-${curse.id}`)) {
                drawInfo(curse);
            }
            if (
                curse.shot?.verdict === "wrong" &&
                firstTime(`guess-${curse.id}`)
            ) {
                ruleOutGuess(curse, lastMove()?.at);
            }
        }
        dropGone();
        // Again now and then, in case the stations did not load before
    }, [hiding, station, list, asked, mine, Math.floor(tick / 15_000)]);

    useEffect(() => {
        const move = lastMove();
        if (!move) return;
        const first = firstTime(`move-${move.id}`);
        const old = oldAnswers(move, first).filter((key) =>
            firstTime(`old-${key}`),
        );
        if (old.length) forgetAnswers(old);
        if (!first) return;
        if (hiding) leaveZone(move);
        else if (movingNow(gameNow())) setNews(move);
    }, [hiding, moved, asked]);

    return news && !hiding ? (
        <MoveNews move={news} onClose={() => setNews(null)} />
    ) : null;
};
