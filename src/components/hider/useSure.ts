import { useEffect, useState } from "react";

/** For what concerns others too: the first tap asks, the second one does it. */
export const useSure = (needed: boolean, run: () => void) => {
    const [sure, setSure] = useState(false);
    useEffect(() => {
        if (!sure) return;
        const timer = setTimeout(() => setSure(false), 5000);
        return () => clearTimeout(timer);
    }, [sure]);
    const tap = () => {
        if (needed && !sure) return setSure(true);
        setSure(false);
        run();
    };
    return { sure, tap };
};
