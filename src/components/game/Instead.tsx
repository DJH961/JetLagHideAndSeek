/** On a question drawn after a randomize: what it stands for. */
import { useStore } from "@nanostores/react";

import { Shuffle } from "@/components/icons";
import { draws } from "@/lib/game/draw";
import { originals } from "@/lib/game/replaced";
import { hider } from "@/lib/hider";

import { FlagWord } from "./EndgameFlag";
import { LateProof, ProofThumb } from "./PlayedProof";

export const RandomizedFlag = ({ askKey }: { askKey: number }) =>
    useStore(originals)(askKey).length > 0 && (
        <FlagWord icon={Shuffle}>Randomized</FlagWord>
    );

/** For its details. */
export const Instead = ({ askKey }: { askKey: number }) =>
    useStore(originals)(askKey).map(({ key, label, again }) => (
        <div key={key} className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 break-words text-[13px]">
                    {again ? "Drawn again" : `Instead of: ${label}`}
                </p>
                <ProofThumb askKey={key} />
            </div>
            <LateProof askKey={key} />
        </div>
    ));

/** For seekers: what is missing before the drawn question can be asked. */
export const DrawnTodo = ({ askKey }: { askKey: number }) => {
    const hiding = useStore(hider).enabled;
    const [last] = useStore(originals)(askKey);
    const todo = useStore(draws).get(last?.key ?? NaN)?.todo;
    return !hiding && todo ? (
        <p className="text-[15px] font-semibold">{todo}</p>
    ) : null;
};
