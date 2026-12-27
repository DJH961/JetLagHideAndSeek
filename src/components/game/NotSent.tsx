import { useStore } from "@nanostores/react";
import { CloudOff, CloudUpload } from "lucide-react";
import { type ReactNode, useMemo } from "react";

import { deliveryStore } from "@/lib/share/delivery";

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
            {delivery === "unsent"
                ? "Not sent yet, no connection"
                : "Sending"}
        </span>
    );
};
