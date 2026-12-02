"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.5.3"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Code mode now starts on medium thinking instead of high, so replies come back faster. Raise it from the thinking picker any time; leaving Code mode puts your usual setting back.",
    "Big models now share the load between your graphics card and RAM, keeping 1 GB of VRAM free, so a card like an 8 GB one no longer fills up system memory and slows the whole PC.",
]
