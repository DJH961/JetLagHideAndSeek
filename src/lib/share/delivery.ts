/** Whether what this phone did has reached the server. */
import { computed } from "nanostores";

import { room, roomStatus } from "./roomSession";

export type Delivery = "sent" | "sending" | "unsent";

export const deliveryOf = (
    pending: boolean,
    state: string,
): Delivery =>
    !pending ? "sent" : state === "live" ? "sending" : "unsent";

/** `keys` are those of the records; the worst of them counts. */
export const deliveryStore = (keys: string[]) =>
    computed([room, roomStatus], (session, status) =>
        deliveryOf(
            keys.some((key) => !!session?.state.records[key]?.pending),
            status.state,
        ),
    );
