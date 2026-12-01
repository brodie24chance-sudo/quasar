"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Quasar.)"""
VERSION = "2.3.4"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "New login page: a rainbow orb around the logo, a sliding Log in / Create account switch, and a button to show your password.",
    "The login page no longer fills in or lists the names of accounts on this PC.",
    "A warning appears when Caps Lock is on while you type your password.",
]
