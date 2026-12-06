"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.9.5"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "New Thinking and Working mascot animations, and a Done animation that plays once when a reply finishes. Every mascot is driven by its own agent, including in the Agent builder.",
    "Fixes the broken mascot picture that showed up after a reply finished.",
]

