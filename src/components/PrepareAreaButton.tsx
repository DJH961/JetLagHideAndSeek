import { useStore } from "@nanostores/react";

import { Button } from "@/components/ui/button";
import {
    cancelPrepare,
    currentAreaKey,
    prepareArea,
    preparedArea,
    prepareRun,
} from "@/lib/prepareArea";

export const PrepareAreaButton = () => {
    const $key = useStore(currentAreaKey);
    const $prepared = useStore(preparedArea);
    const $run = useStore(prepareRun);

    const loading = $run?.state === "loading";
    // A result for another area or other station settings no longer applies
    const run = $run && ($run.key === $key || loading) ? $run : null;
    const failures = run?.failures;
    const isPrepared = $prepared?.key === $key;

    return (
        <div className="flex w-full min-w-0 flex-col gap-2 text-sm">
            <p>
                Downloads stations and places now, so questions answer faster
                during the game.
            </p>
            <div role="status" className="flex flex-col gap-1 break-words">
                {loading ? (
                    <p>{run?.progress}</p>
                ) : failures ? (
                    <>
                        <p className="text-destructive">
                            Some downloads failed.
                        </p>
                        {failures.messages.map((message) => (
                            <p key={message} className="text-destructive">
                                {message}
                            </p>
                        ))}
                    </>
                ) : run?.state === "cancelled" ? (
                    <p>Cancelled.</p>
                ) : null}
                {!loading && (
                    <p>
                        {isPrepared
                            ? `This area is prepared (${new Date($prepared.at).toLocaleString()}).`
                            : "This area is not prepared yet."}
                    </p>
                )}
            </div>
            {loading ? (
                <Button
                    variant="outline"
                    className="h-11 w-full"
                    onClick={cancelPrepare}
                >
                    Cancel
                </Button>
            ) : (
                <>
                    {failures && (
                        <Button
                            className="h-11 w-full"
                            onClick={() => prepareArea(failures)}
                        >
                            Retry failed parts
                        </Button>
                    )}
                    <Button
                        variant={failures ? "outline" : "default"}
                        className="h-11 w-full"
                        onClick={() => prepareArea()}
                    >
                        {isPrepared ? "Download again" : "Prepare game area"}
                    </Button>
                </>
            )}
        </div>
    );
};
