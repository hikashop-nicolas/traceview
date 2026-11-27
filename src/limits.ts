// Constants shared by the readers and the views, kept apart so a view does not pull in a reader.

/** Log lines kept for the Logcat tab; the rest are only counted. */
export const LOG_CAP = 50_000;

/** The error message when an archive cannot be listed. */
export const UNREADABLE = "unreadable archive";
