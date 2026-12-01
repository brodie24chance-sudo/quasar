"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Quasar.)"""
VERSION = "2.3.3"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Security: links in replies only open if they are real web or email addresses, so a reply or a web page can't sneak in code.",
    "Security: update files with a strange version number are refused, and web pages can't trick Quasar into opening addresses on your own PC.",
    "Connected tools (MCP) are steadier: calls at the same time no longer get mixed up, and stopping a tool server frees any waiting call at once.",
    "Web search retries once when the search service is busy.",
    "Small fixes: very large pictures are refused cleanly, and leftover temporary files are cleaned up.",
]
