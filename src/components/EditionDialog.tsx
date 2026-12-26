import { useStore } from "@nanostores/react";

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {
    defaultUnit,
    hidingRadius,
    hidingRadiusUnits,
    questions,
} from "@/lib/context";
import {
    type Edition,
    edition,
    EDITIONS,
    type GameSize,
    gameSize,
} from "@/lib/edition";
import { mapBackup } from "@/lib/share/mapState";

import { Button } from "./ui/button";

/** Sets the hiding zone radius to the one of this edition and game size. */
export const applyGameSize = (size: GameSize) => {
    gameSize.set(size);
    const { value, unit } =
        EDITIONS[edition.get() ?? "metric"].hidingRadius[size];
    hidingRadius.set(value);
    hidingRadiusUnits.set(unit);
};

/** Existing questions keep their own units. */
export const applyEdition = (chosen: Edition) => {
    edition.set(chosen);
    defaultUnit.set(EDITIONS[chosen].defaultUnit);
    applyGameSize(gameSize.get());
};

/** A map that is already there, saved or received, keeps its zone radius. */
const chooseFirst = (chosen: Edition) => {
    if (!questions.get().length && !mapBackup.get()) {
        applyEdition(chosen);
        return;
    }
    edition.set(chosen);
    defaultUnit.set(EDITIONS[chosen].defaultUnit);
};

/** Asks once which cards are used. Closing it chooses Metric. */
export const EditionDialog = () => {
    const $edition = useStore(edition);

    return (
        <Dialog
            open={$edition === null}
            onOpenChange={(open) => !open && chooseFirst("metric")}
        >
            <DialogContent className="max-w-sm">
                <DialogHeader>
                    <DialogTitle>Which edition do you play?</DialogTitle>
                    <DialogDescription>
                        Sets card distances and units. You can change it in
                        Settings.
                    </DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-2 gap-2">
                    <Button
                        className="h-12"
                        onClick={() => chooseFirst("metric")}
                    >
                        Metric (km)
                    </Button>
                    <Button
                        className="h-12"
                        onClick={() => chooseFirst("imperial")}
                    >
                        Imperial (miles)
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
};
