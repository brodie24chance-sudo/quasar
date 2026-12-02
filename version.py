"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.5.4"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "The row under the message box is cleaner: three small buttons on the right (mode, thinking, model) with short labels, so nothing is cut off or pushed around.",
    "The dropdown menus are smaller and tidier.",
    "The model menu can be sorted by Use (everyday, coding, reasoning, small and quick), Size or Speed, with a colored dot showing how well each model runs on your PC.",
    "Ultra and ULTRAMODE are now one top thinking setting called Overdrive: deep thinking plus the speed boost. It glows rainbow in Chat and blue in Code mode.",
]
