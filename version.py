"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.5.0"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "New: Code mode. Flip the Chat | Code switch under the logo (or press Ctrl+Shift+C) and Orlune turns into a coding tool: deep black, white and one blue.",
    "Code mode uses a dedicated coding agent that reads your project, makes small exact edits, and runs your code to check it works. Pick a folder to let it work on real files.",
    "Code chats and regular chats are kept apart, so each mode shows only its own history.",
]
