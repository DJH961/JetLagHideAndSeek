/** "PXF7+XF Jersey City, New Jersey" is the code and the place it is near. */
export const splitPlusCode = (text: string) => {
    const [code, ...place] = text.trim().split(/\s+/);
    return { code, place: place.join(" ") };
};
