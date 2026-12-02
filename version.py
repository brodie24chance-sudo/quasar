"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.7.0"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "New Home screen: a command center with quick actions, today's numbers and the chats you were in the middle of. It opens when Orlune starts (you can turn that off at the bottom of the page) and from Home in the sidebar.",
    "Branching chats: press branch under any answer to start a new chat from that point and keep the original. A branches button in the top bar shows how your chats connect.",
    "Live performance card: click the GPU chip to see tokens a second as the model writes, with a graph, plus graphics memory, system memory, context and your last reply's timings.",
    "Compare models: pick two models, ask one prompt, and watch both answer side by side with first-word time, tokens, speed and total time. Your own model loads again afterwards.",
]
