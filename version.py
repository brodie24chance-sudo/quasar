"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.8.0"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Auto-compaction: when a chat fills most of the model's memory, Orlune summarizes the older messages into a short note and folds them away (they stay visible, dimmed, and one click shows the summary or brings them back). The context window in Code mode has a Compact now button.",
    "Code mode safety: before you allow a file change you see a red and green diff of exactly what changes, and every run that changed files gets an undo changes button that restores them.",
    "Code mode tools: a Project card shows your git branch and changed files and can draft a commit message for you to edit and commit; a Tests card finds your project's test command, runs it, and can hand the failures to the agent.",
    "Search inside every chat with Ctrl+Shift+F, pin answers and find them on the new Saved page, open chats as tabs, and show a second chat side by side.",
    "Canvas: open any code block in a side editor, change it yourself or tell Orlune what to change, save it as a file, and step back through versions.",
    "Tune for this PC: a one-time speed test picks the biggest context size that stays fast, and a button in Models finds the best recommended model that fits your PC.",
    "Orlune now asks about updates every time it opens, can find an update file on this PC or a USB stick with no internet, and a release can be marked required.",
]
