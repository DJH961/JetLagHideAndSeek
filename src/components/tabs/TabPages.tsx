/** The first screen of a panel and the pages which open over it. */
import { useStore } from "@nanostores/react";
import {
    Fragment,
    type ReactNode,
    useEffect,
    useLayoutEffect,
    useRef,
} from "react";

import {
    keepPages,
    pageHeads,
    pageOf,
    panelPages,
    type SheetPanel,
} from "@/lib/panelPages";
import { cn } from "@/lib/utils";

export interface TabPage {
    /** In the panel's header. The first screen has the tab's name without. */
    title?: string;
    /** The section of the rulebook; no book in the header without. */
    rules?: string;
    content: ReactNode;
    /** Stays at the bottom, below what scrolls. */
    foot?: ReactNode;
    /** Mounted from the start and never closed, so that nothing gets lost. */
    keep?: boolean;
    className?: string;
}

export const TabPages = ({
    panel: id,
    root,
    pages,
}: {
    panel: SheetPanel;
    root: TabPage;
    /** By the id for `openPage`. A page left out counts as closed. */
    pages: Record<string, TabPage | false | undefined>;
}) => {
    const stack = (useStore(panelPages)[id] ?? []).filter((key) => pages[key]);
    const page = stack.at(-1) ?? null;
    const { title, rules } = (page && pages[page]) || root;
    const top = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        pageHeads.setKey(id, { title, rules, page });
    }, [id, title, rules, page]);
    useEffect(() => () => pageHeads.setKey(id, undefined), [id]);

    const known = Object.keys(pages)
        .filter((key) => pages[key])
        .join("\n");
    useEffect(() => keepPages(id, known.split("\n")), [id, known]);

    // Back leads to where they had scrolled to, a new page starts at its top
    const scrolled = useRef(new Map<string | null, number>());
    const scroller = () => top.current?.closest("[data-panel-scroll]");
    useEffect(
        () =>
            panelPages.listen((now, before) => {
                const from = pageOf(id, before);
                if (from === pageOf(id, now)) return;
                scrolled.current.set(from, scroller()?.scrollTop ?? 0);
                const to = now[id] ?? [];
                if (to.length > (before?.[id]?.length ?? 0))
                    scrolled.current.delete(to.at(-1)!);
            }),
        [id],
    );
    const first = useRef(true);
    useLayoutEffect(() => {
        if (!first.current)
            scroller()?.scrollTo({ top: scrolled.current.get(page) ?? 0 });
        first.current = false;
    }, [page]);

    const shown = (key: string | null, one: TabPage) => (
        <div
            data-page={key ?? "root"}
            className={cn(
                "min-h-full flex-col",
                page === key ? "flex" : "hidden",
            )}
        >
            <div
                className={cn(
                    "flex flex-1 flex-col gap-2 py-2 text-foreground",
                    one.className,
                )}
            >
                {one.content}
            </div>
            {one.foot && (
                <div className="sticky bottom-0 z-10 border-t bg-card">
                    {one.foot}
                </div>
            )}
        </div>
    );

    return (
        <div ref={top} className="h-full">
            {shown(null, root)}
            {Object.entries(pages).map(
                ([key, one]) =>
                    one &&
                    (one.keep || stack.includes(key)) && (
                        <Fragment key={key}>{shown(key, one)}</Fragment>
                    ),
            )}
        </div>
    );
};
