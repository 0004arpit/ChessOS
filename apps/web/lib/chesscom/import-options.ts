/** Time classes a Chess.com import can be limited to (shared by the import route and the UI). */
export const IMPORT_TIME_CLASSES = ["bullet", "blitz", "rapid", "daily"] as const;
export type ImportTimeClass = (typeof IMPORT_TIME_CLASSES)[number];
