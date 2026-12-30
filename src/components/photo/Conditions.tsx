import { RulebookButton } from "@/components/rulebook/Rulebook";
import { PHOTO_GENERAL, type PhotoRule } from "@/lib/game/photoRules";

/** What the photo must show, in as little space as possible. */
export const Musts = ({ rule }: { rule: PhotoRule }) => (
    <p className="text-[13px]">
        {rule.must.join(" · ")}
        {rule.note && ` (${rule.note})`}
    </p>
);

const General = () => (
    <p className="text-[13px] text-muted-foreground">
        {PHOTO_GENERAL.join(". ")}.
    </p>
);

export const Conditions = ({ rule }: { rule: PhotoRule }) => (
    <div className="flex flex-col gap-1">
        <Musts rule={rule} />
        <General />
    </div>
);

/** Opened with the book in the head of the card, where it takes no line. */
export const PhotoRules = ({
    rule,
    musts,
}: {
    rule: PhotoRule | undefined;
    /** Not where the card says them already. */
    musts: boolean;
}) => (
    <div className="flex flex-col gap-1 border-b border-border pb-2">
        {rule && musts && <Musts rule={rule} />}
        <General />
        <RulebookButton section="photo" className="self-start font-normal" />
    </div>
);
