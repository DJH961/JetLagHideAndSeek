import { useStore } from "@nanostores/react";

import { Check } from "@/components/icons";
import { FullscreenRow } from "@/components/map/Fullscreen";
import { Heading, Row, Rows, SwitchRow } from "@/components/tabs/parts";
import { lineColourWords, showColourWords } from "@/lib/appearance";
import { animateMapMovements, autoZoom, baseTileLayer } from "@/lib/context";
import { chooseMapStyle, type MapStyle } from "@/lib/mapStyle";
import { CARTO_API_KEY } from "@/maps/api/constants";

const STYLES: { id: MapStyle; name: string; hint?: string }[] = [
    ...(CARTO_API_KEY
        ? ([
              { id: "voyager", name: "Standard" },
              { id: "light", name: "Light" },
              { id: "dark", name: "Dark" },
          ] as const)
        : []),
    { id: "transport", name: "Transport", hint: "The usual one" },
    {
        id: "satellite",
        name: "Satellite",
        hint: "Also one tap away, on the map",
    },
    { id: "neighbourhood", name: "Neighborhood" },
    { id: "osmcarto", name: "OpenStreetMap" },
];

export const styleName = (style: MapStyle) =>
    STYLES.find(({ id }) => id === style)?.name;

export const MapStylePage = () => {
    const chosen = useStore(baseTileLayer);
    const animate = useStore(animateMapMovements);
    const zoom = useStore(autoZoom);
    const words = useStore(showColourWords);
    return (
        <>
            <Rows label="Map style">
                {STYLES.map(({ id, name, hint }) => (
                    <Row
                        key={id}
                        title={name}
                        hint={hint}
                        selected={id === chosen}
                        value={
                            id === chosen && (
                                <Check
                                    className="size-5 text-foreground"
                                    aria-hidden
                                />
                            )
                        }
                        arrow={null}
                        onClick={() => chooseMapStyle(id)}
                    />
                ))}
            </Rows>
            <Heading big>On the map</Heading>
            <Rows>
                <FullscreenRow />
                <SwitchRow
                    title="Write line colors as words"
                    hint="Like T1 (dark blue)"
                    checked={words}
                    onChange={lineColourWords.set}
                />
                <SwitchRow
                    title="Animate map movements"
                    checked={animate}
                    onChange={animateMapMovements.set}
                />
                <SwitchRow
                    title="Auto zoom"
                    checked={zoom}
                    onChange={autoZoom.set}
                />
            </Rows>
        </>
    );
};
