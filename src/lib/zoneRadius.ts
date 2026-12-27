/**
 * The radius of a hiding zone in the running game: the setting, changed while
 * a curse such as Tiny Home lasts. The setting itself is shared and stays.
 */
import { computed } from "nanostores";

import { hidingRadius } from "@/lib/context";
import { zoneFactor } from "@/lib/game/ledger";

export const zoneRadius = computed(
    [hidingRadius, zoneFactor],
    (radius, factor) => radius * factor,
);
