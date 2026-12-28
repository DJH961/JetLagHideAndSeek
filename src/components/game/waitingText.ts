/** "Ben was first, yours is next", for two questions asked at once. */
export const movedText = (
    first: string | undefined,
    asker: string | undefined,
    me: string | undefined,
) =>
    `${first ?? "Another question"} was first, ${
        asker && asker !== me ? `${asker}'s` : "yours"
    } is next`;
