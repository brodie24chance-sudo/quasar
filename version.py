"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.4.0"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Quasar is now called Orlune. Same app, same chats, models and settings; only the name and icon shortcuts change.",
    "Your Start menu and desktop shortcuts are renamed for you the first time Orlune opens.",
    "If you pinned the old app to the taskbar, unpin it and pin Orlune again.",
]
