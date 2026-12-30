import * as React from "react";

import CustomPresets from "@/components/CustomPresets";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";

type Props = {
    data?: any;
    presetTypeHint: string;
    /** The button which opens it, in place of "Use presets". */
    trigger?: React.ReactElement;
};

const PresetsDialog: React.FC<Props> = ({ data, presetTypeHint, trigger }) => {
    return (
        <Dialog>
            <DialogTrigger asChild>
                {trigger ?? (
                    <Button variant="outline" size="sm" className="w-full">
                        Use presets
                    </Button>
                )}
            </DialogTrigger>
            <DialogContent>
                <DialogTitle>Custom Presets</DialogTitle>
                <CustomPresets data={data} presetTypeHint={presetTypeHint} />
            </DialogContent>
        </Dialog>
    );
};

export default PresetsDialog;
