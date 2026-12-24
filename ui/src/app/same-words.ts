/*
  A word that is two things in one file: on the button that does it, and as a name or a state beside it ("Comment" the press and the
  tab, "Read" the press and the mark of a row that was read, "Remove" of what is deleted and of what is only taken off a list). English
  says both the same way, other languages often don't, and a file has one answer for a word (ui/lang/id), so one of the two is said here.
*/
/** The press that posts a comment. */
export const COMMENT_IT = "Comment";
/** The press that opens something to read. */
export const READ_IT = "Read";
/** A file that was changed, where "Changed" beside it is what a step did. */
export const CHANGED_FILE = "Changed";
/** The sessions that were archived, as a list, where "Archive" beside it is the press that puts one there. */
export const ARCHIVE_LIST = "Archive";
/** The press that deletes something for good, where "Remove" beside it only takes a project off the list and leaves its folder. */
export const REMOVE_IT = "Remove";
