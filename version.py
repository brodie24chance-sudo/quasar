"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.8.1"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Home now shows your token usage (bars for each day over 7, 14 or 30 days, totals for today, the week, the month and all time, tokens per reply, and which thinking levels and agents you use) and your storage (a bar that grows in, what is free on the drive, and your biggest models), with a Manage button that opens Settings > Storage.",
    "The Code mode loading screen is redone around the new logo: it pops in, the name fades up, and a small card ticks off the engine, model, tools and project.",
    "The rainbow in Chat is now a blue gradient everywhere: the Orlune name, the active chat bar, the thinking dots and orbs, the typing cursor, the voice wave, the login screen and the background glow.",
    "New icons: the sidebar, Settings, Home and menus now use the Lucide icon set, one consistent stroke weight everywhere.",
    "New Orlune logo: a soft white ribbon around a code mark with a little blue companion. It is now the app icon, the sidebar and login logo, the installer icon and the website icon.",
]
