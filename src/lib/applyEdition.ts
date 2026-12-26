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

/**
 * Starts new users with metric cards; Settings changes it. A map that is
 * already there, saved or received, keeps its zone radius.
 */
export const applyDefaultEdition = () => {
    if (edition.get() !== null) return;
    if (!questions.get().length && !mapBackup.get()) {
        applyEdition("metric");
        return;
    }
    edition.set("metric");
    defaultUnit.set(EDITIONS.metric.defaultUnit);
};
