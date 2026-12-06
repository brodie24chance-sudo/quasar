"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.9.8"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Pictures you attach in Code and agent chats now reach the model, so it no longer hunts for them as workspace files.",
    "If the mascot picture ever fails to load, Orlune falls back to the still frame instead of a broken box.",
    "New fail animation: the mascot reacts when a reply or agent run does not succeed.",
]

