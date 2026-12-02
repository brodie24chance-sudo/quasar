"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.6.2"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Much faster model downloads: Orlune now downloads a model in pieces over several connections at once, so it uses your whole internet speed instead of one slow stream. Pausing, resuming and restarting Orlune all carry on where they stopped.",
    "The Downloads list now shows live speed and time left for models.",
]
