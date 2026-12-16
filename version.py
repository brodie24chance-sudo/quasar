"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.9.15"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "New engine: Qwen4 models now load.",
    "Code mode and agents understand how Qwen4 asks to use tools.",
    "Models now go by their real name instead of claiming to be another AI.",
]

