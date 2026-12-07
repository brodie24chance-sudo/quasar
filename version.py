"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.9.12"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Simpler screen: extras moved under More; the GPU meter stays at the top.",
    "Loading a model now shows a bar where the chat box is, instead of a loading screen.",
    "Chat and Code use thinking orbs; mascots are for agent chats.",
    "New: Shorter and Simpler under an answer, and the model unloads when idle to free memory.",
]

