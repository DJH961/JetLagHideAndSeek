import { useStore } from "@nanostores/react";

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { defaultUnit, hidingRadius, hidingRadiusUnits } from "@/lib/context";
import {
    type Edition,
    edition,
    EDITIONS,
    type GameSize,
    gameSize,
} from "@/lib/edition";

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

/** Asks once which cards are used. Closing it chooses Metric. */
export const EditionDialog = () => {
    const $edition = useStore(edition);

    return (
        <Dialog
            open={$edition === null}
            onOpenChange={(open) => !open && applyEdition("metric")}
        >
            <DialogContent className="max-w-sm">
                <DialogHeader>
                    <DialogTitle>Which edition do you play?</DialogTitle>
                    <DialogDescription>
                        Sets card distances and the hiding zone size. You can
                        change it in Settings.
                    </DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-2 gap-2">
                    <Button
                        className="h-12"
                        onClick={() => applyEdition("metric")}
                    >
                        Metric (km)
                    </Button>
                    <Button
                        className="h-12"
                        onClick={() => applyEdition("imperial")}
                    >
                        Imperial (miles)
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
};
