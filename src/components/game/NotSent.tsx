import { useStore } from "@nanostores/react";
import { type ReactNode, useMemo } from "react";

import { CloudOff, CloudUpload } from "@/components/icons";
import { useArrival, useSending } from "@/lib/game/sending";
import { deliveryStore } from "@/lib/share/delivery";
import type { Sent } from "@/lib/share/handshake";

export const useDelivery = (...keys: string[]) => {
    const id = keys.join(" ");
    return useStore(useMemo(() => deliveryStore(id.split(" ")), [id]));
};

/** Shows `children` once the records are with the server. */
export const NotSent = ({
    keys,
    children = null,
}: {
    keys: string[];
    children?: ReactNode;
}) => {
    const delivery = useDelivery(...keys);
    if (delivery === "sent") return <>{children}</>;
    const Icon = delivery === "unsent" ? CloudOff : CloudUpload;
    return (
        <span
            role="status"
            className="flex items-center gap-1.5 text-[13px] font-semibold"
        >
            <Icon aria-hidden className="size-4 shrink-0" />
            {delivery === "unsent" ? "Not sent yet, no connection" : "Sending"}
        </span>
    );
};

/** Quietly below: whether the other side has it. */
export const Arrival = ({ what, askKey }: { what: Sent; askKey: number }) => {
    const arrival = useArrival(what, askKey);
    const sending = useSending(what, askKey);
    if (!arrival || sending) return null;
    const others = what === "ask" ? "hiders" : "seekers";
    return (
        <span className="block text-[13px] font-normal text-muted-foreground">
            {arrival === "received"
                ? `Received by the ${others}`
                : "Not received yet, their phone may be asleep"}
        </span>
    );
};
