"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.9.10"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Safer: running a command, running Python with full access, or adding a tool server now asks in a Windows dialog.",
    "Safer: the web reader no longer loads pages in a hidden browser, so JavaScript-only pages may read as nearly empty.",
    "Cleanup: one file-change approval card, a working installer mascot, old files removed.",
]

