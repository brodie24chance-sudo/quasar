"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.4.2"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "A cleaner window: the Windows title bar is gone and Orlune's own header holds the window buttons, so the top is one flush row.",
    "Drag the header to move the window, double-click it to maximise, and drag any edge or corner to resize.",
    "Settings > Appearance has \"Use the Windows title bar\" if you prefer the regular one (takes effect the next time Orlune opens).",
]
