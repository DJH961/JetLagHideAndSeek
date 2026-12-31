/** What is being worked out or went wrong, with the way out of it. */
import type { LoadStatus } from "@/components/hider/stationsController";
import { actionClass } from "@/components/hider/styles";
import { TriangleAlert } from "@/components/icons";
import { cn } from "@/lib/utils";

export function Status({
    status,
    loading,
    failed,
    onCancel,
    onRetry,
}: {
    status: LoadStatus;
    loading: string;
    failed: string;
    onCancel: () => void;
    onRetry: () => void;
}) {
    if (status.state === "idle") return null;
    const busy = status.state === "loading";
    return (
        <div
            className="flex items-center justify-between gap-2 pl-4 pr-2"
            role="status"
        >
            <span
                className={cn(
                    "min-w-0 break-words text-[13px]",
                    !busy && "text-destructive",
                )}
            >
                {status.state === "loading"
                    ? loading
                    : `${failed} ${status.message}`}
            </span>
            <button
                type="button"
                className={cn(actionClass, "shrink-0")}
                onClick={busy ? onCancel : onRetry}
            >
                {busy ? "Cancel" : "Retry"}
            </button>
        </div>
    );
}

export const Notices = ({ list }: { list: string[] }) =>
    list.map((notice) => (
        <p key={notice} className="flex gap-2 break-words px-4 text-[13px]">
            <TriangleAlert
                className="size-4 shrink-0 text-destructive"
                aria-hidden
            />
            {notice}
        </p>
    ));
