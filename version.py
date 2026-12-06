"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.9.0"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Project folders appear as folder cards, and a dot pattern sits behind Code mode. You can drop files anywhere over the chat.",
    "When something fails there is a Report button that shows what happened as a short timeline. Alerts and Review changes sit beside the context window.",
    "A progress strip with a time estimate sits above the chat box. New Agent builder, a token grid with a Skyline view in your profile, and the new Orlune logo everywhere.",
    "Voice input: a glyph mound rises out of the bar and streams your words into the text box as letters.",
]
