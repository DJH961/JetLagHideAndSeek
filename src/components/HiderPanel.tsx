/** The Hideout tab: its first screen and the pages behind it. */
import { useStore } from "@nanostores/react";
import { useEffect } from "react";

import { panel } from "@/lib/appearance";
import { hider, hidesLocation } from "@/lib/hider";
import {
    ensureHiderController,
    isFixed,
    zoneState,
} from "@/lib/hiderController";
import { openPage, panelPages, resetPages } from "@/lib/panelPages";
import { startStationSearch } from "@/lib/searchStation";
import { hasTried } from "@/lib/tryQuestions";

import { EndgamePage } from "./hider/EndgamePage";
import { HiddenMain, HideoutMain } from "./hider/HideoutMain";
import { ChangeStation, MyPlace, SpotByHand } from "./hider/MyPlace";
import { MyZone } from "./hider/MyZone";
import { SeekersPage } from "./hider/SeekersPage";
import { choosing, spotWanted } from "./hider/stationChoice";
import {
    TRY_TYPES,
    TryFoot,
    TryKind,
    TryPick,
    TryQuestions,
} from "./hider/TryQuestions";
import { type TabPage, TabPages } from "./tabs/TabPages";

ensureHiderController();
// Also needed where the Stations panel was never opened
startStationSearch();

/** Opens the page which the next step of choosing a place needs. */
const useNextStep = () => {
    const { choice, near } = useStore(choosing);
    const open = useStore(panel) === "hider";
    const next = open && !!(choice || near?.tapped);
    useEffect(() => {
        if (next) openPage("hider", "place");
    }, [next, choice, near]);
    useEffect(
        () =>
            spotWanted.listen((wanted) => {
                if (wanted === null || panel.get() !== "hider") return;
                // A station was chosen just now
                resetPages("hider");
                openPage("hider", "place");
            }),
        [],
    );
};

export function HiderPanel() {
    const { enabled, station } = useStore(hider);
    const hidden = useStore(hidesLocation);
    const fixed = isFixed(useStore(zoneState));
    const tried = useStore(hasTried);
    useNextStep();
    // Nothing which tells the place stays open behind a screenshot
    const shows = enabled && !hidden;
    useStore(panelPages);

    const pages: Record<string, TabPage | false> = {
        place: shows && {
            title: "My place",
            rules: "hiding",
            content: <MyPlace />,
        },
        spot: shows && {
            title: "Set my spot by hand",
            rules: "hiding",
            className: "pt-0",
            content: <SpotByHand />,
        },
        change: shows &&
            fixed && {
                title: "Change my station",
                rules: "hiding",
                content: <ChangeStation />,
            },
        seekers: shows && {
            title: "Seekers",
            rules: "endgame",
            content: <SeekersPage />,
        },
        endgame: shows &&
            !!station && {
                title: "Endgame",
                rules: "endgame",
                content: <EndgamePage />,
            },
        zone: shows &&
            !!station && {
                title: "My zone",
                rules: "endgame",
                content: <MyZone />,
            },
        try: shows && {
            title: "Try questions",
            rules: "asking",
            content: <TryQuestions />,
            foot: tried && <TryFoot />,
        },
        trypick: shows && {
            title: "Try a question",
            rules: "asking",
            content: <TryPick />,
        },
    };
    for (const { id, label } of TRY_TYPES) {
        pages[`try-${id}`] = shows && {
            title: label,
            rules: id,
            content: <TryKind type={id} />,
        };
    }

    return (
        <div data-tutorial-id="hider-panel" className="h-full">
            <TabPages
                panel="hider"
                root={
                    !enabled
                        ? {
                              content: (
                                  <p className="px-4 text-[15px] text-muted-foreground">
                                      Tap Seeker at the top of the map to become
                                      a hider and get the answer to every
                                      question worked out for you.
                                  </p>
                              ),
                          }
                        : {
                              rules: "hiding",
                              content: hidden ? (
                                  <HiddenMain />
                              ) : (
                                  <HideoutMain />
                              ),
                          }
                }
                pages={pages}
            />
        </div>
    );
}

export default HiderPanel;
