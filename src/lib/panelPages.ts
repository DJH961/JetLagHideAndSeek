/** The pages inside each panel, one above the other, with a way back. */
import { atom, map } from "nanostores";

import { type Panel, panel, panelSize } from "./appearance";

export type SheetPanel = Exclude<Panel, "map">;

type Stacks = Partial<Record<SheetPanel, string[]>>;

/** What is open in each panel, the last on top. Empty is the panel itself. */
export const panelPages = atom<Stacks>({});

const set = (id: SheetPanel, stack: string[]) =>
    panelPages.set({ ...panelPages.get(), [id]: stack });

export const pageOf = (id: SheetPanel, stacks = panelPages.get()) =>
    stacks[id]?.at(-1) ?? null;

/**
 * Opens a panel at one of its pages, or at its first screen without one. From
 * within the open panel, Back leads to where they were; from anywhere else, to
 * the panel's first screen. A page which is already open is gone back to.
 */
export const openPage = (
    id: SheetPanel,
    page?: string,
    size?: "half" | "full",
) => {
    const stack =
        page && panel.get() === id ? (panelPages.get()[id] ?? []) : [];
    const at = page ? stack.indexOf(page) : -1;
    set(id, !page ? [] : at >= 0 ? stack.slice(0, at + 1) : [...stack, page]);
    if (size) panelSize.set(size);
    panel.set(id);
};

/** One page back in the open panel, or in the given one. */
export const back = (id: Panel = panel.get()) => {
    if (id === "map") return;
    const stack = panelPages.get()[id];
    if (stack?.length) set(id, stack.slice(0, -1));
};

/** To the first screen of a panel, without opening it. */
export const resetPages = (id: SheetPanel) => {
    if (panelPages.get()[id]?.length) set(id, []);
};

/** Forgets pages which are gone, so that Back never leads to nothing. */
export const keepPages = (id: SheetPanel, known: string[]) => {
    const stack = panelPages.get()[id] ?? [];
    const kept = stack.filter((page) => known.includes(page));
    if (kept.length < stack.length) set(id, kept);
};

/* The phone's Back button: one page back, then out of the panel */

/** Entries of the browser's history which stand for pages, above the map. */
const DEPTH = "panelDepth";
const depthOf = (state: unknown) =>
    (state as Record<string, unknown> | null)?.[DEPTH] as number | undefined;

const OPEN_DIALOG =
    "dialog[open], [role=dialog][data-state=open], [role=alertdialog][data-state=open]";

/** Closes what is open over the panel, as Escape does. */
const closeDialog = () => {
    const open = [...document.querySelectorAll(OPEN_DIALOG)].at(-1);
    if (!open) return false;
    if (open.tagName === "DIALOG") {
        open.dispatchEvent(new Event("cancel", { cancelable: true }));
    } else {
        open.dispatchEvent(
            new KeyboardEvent("keydown", {
                key: "Escape",
                bubbles: true,
                cancelable: true,
            }),
        );
    }
    return true;
};

/**
 * Keeps one entry in the browser's history for the open panel and each of its
 * pages, with the address as it is. Returns the function which stops it.
 */
export const startPhoneBack = (dialogClosed = closeDialog) => {
    const { history } = window;
    const mark = (depth: number) =>
        history.replaceState({ ...history.state, [DEPTH]: depth }, "");
    const wanted = () => {
        const id = panel.get();
        return id === "map" ? 0 : 1 + (panelPages.get()[id]?.length ?? 0);
    };
    /** Waits for the browser, which goes back later. */
    let going: ReturnType<typeof setTimeout> | undefined;
    let planned = false;
    let depth = depthOf(history.state) ?? 0;
    mark(depth);

    const sync = () => {
        planned = false;
        if (going !== undefined) return;
        const to = wanted();
        while (depth < to) {
            depth++;
            history.pushState({ ...history.state, [DEPTH]: depth }, "");
        }
        if (depth > to) {
            // A restored tab may have nothing to go back to
            going = setTimeout(() => {
                going = undefined;
                depth = wanted();
                mark(depth);
            }, 1000);
            history.go(to - depth);
        }
    };
    // Several changes at once are one
    const plan = () => {
        if (planned) return;
        planned = true;
        queueMicrotask(sync);
    };
    const moved = (event: PopStateEvent) => {
        const now = depthOf(event.state);
        // A link with a hash was opened: a new entry, and nobody went back
        if (now === undefined) return mark(depth);
        const byUs = going !== undefined;
        clearTimeout(going);
        going = undefined;
        // Below a link's entry is one of the same depth: also a step back
        const wentBack = !byUs && depth > 0 && now <= depth;
        const left = Math.min(now, depth - 1);
        depth = now;
        if (wentBack && wanted() > left && !dialogClosed()) {
            const id = panel.get();
            if (id !== "map" && panelPages.get()[id]?.length) back(id);
            else panel.set("map");
        }
        plan();
    };
    window.addEventListener("popstate", moved);
    const stops = [panel.listen(plan), panelPages.listen(plan)];
    plan();
    return () => {
        clearTimeout(going);
        window.removeEventListener("popstate", moved);
        stops.forEach((stop) => stop());
    };
};

/** What the panel's header shows; set by `TabPages`. */
export interface PageHead {
    title?: string;
    /** The section of the rulebook which fits. */
    rules?: string;
    /** Null on the first screen. */
    page: string | null;
}
export const pageHeads = map<Partial<Record<SheetPanel, PageHead>>>({});

/** Scrolls to an element as soon as it is there. */
export const scrollToId = (elementId: string, tries = 20) => {
    // Once the panel is shown
    setTimeout(() => {
        const element = document.getElementById(elementId);
        if (element?.getClientRects().length) {
            // Only the panel: `scrollIntoView` also moves the page around it
            // while the sheet still grows
            const scroller = element.closest("[data-panel-scroll]");
            if (!scroller) return element.scrollIntoView({ block: "start" });
            scroller.scrollTop +=
                element.getBoundingClientRect().top -
                scroller.getBoundingClientRect().top;
        } else if (tries > 1) scrollToId(elementId, tries - 1);
    }, 50);
};
