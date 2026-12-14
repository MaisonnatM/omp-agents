/** "1 update", "3 updates" – for words whose plural only adds an s */
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
