"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.6.0"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Thinking is now a slider: click the Think button, drag the knob between Low, Medium, High and Overdrive, and it springs onto the nearest stop.",
    "Profile has a new look: lifetime tokens, your best day, longest reply, streaks, a token activity grid that fills in when you open it, and insights about how you use Orlune.",
    "New Storage page in Settings: see how much space your models, voice and chats take, with a bar that grows in, a size bar for every model, and buttons to open or clean up the folders.",
]
