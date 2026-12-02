"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.4.1"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Connected tools (MCP) now work from normal chat: mention MCP or a connected server, like your Roblox Studio connection, and Orlune switches to the Connected tools agent by itself.",
    "In plain chat the AI now knows which tool servers are connected, so it no longer says they aren't there.",
    "Servers with lots of tools get shorter tool descriptions so smaller models aren't overwhelmed.",
    "The Orlune name and working words are soft gray with a slim rainbow sweep, instead of constant rainbow colour.",
]
