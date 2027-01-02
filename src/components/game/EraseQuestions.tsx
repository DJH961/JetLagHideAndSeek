/** All questions at once; in a room only what nobody was asked yet. */
import { useStore } from "@nanostores/react";

import { Trash2 } from "@/components/icons";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { erasable, eraseQuestions } from "@/lib/game/requests";
import { room } from "@/lib/share/roomSession";

/** Small and below the whole list: there, but not in the way of a thumb. */
export const EraseQuestions = () => {
    const count = useStore(erasable).length;
    const inRoom = !!useStore(room);
    // A single one has its own button
    if (count < 2) return null;
    const what = inRoom ? "drafts" : "questions";
    return (
        <AlertDialog>
            <div className="mt-6 flex justify-center pb-3">
                <AlertDialogTrigger asChild>
                    <button
                        type="button"
                        className="flex h-11 items-center gap-1.5 rounded-md px-3 text-[13px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <Trash2 aria-hidden className="size-4" />
                        Delete all {what}
                    </button>
                </AlertDialogTrigger>
            </div>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        Delete all {count} {what}?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {inRoom
                            ? "They go for every seeker. Questions you already asked stay."
                            : "Their answers and photos go too, and the whole map is open again. The clock, cards and curses stay."}{" "}
                        This cannot be undone.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={eraseQuestions}>
                        Delete {count} {what}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};
