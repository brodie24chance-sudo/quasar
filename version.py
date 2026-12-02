"""The one place the app version lives. Bump it for every update zip you ship. (Internal name Moku; shown as Orlune.)"""
VERSION = "2.7.1"
# Where the app looks for updates: a GitHub repo as "owner/name" whose Releases carry Moku-Update-vX.Y.Z.zip.
# Leave it empty and users can type the repo in Settings > Updates instead.
UPDATE_REPO = "brodie24chance-sudo/moku-releases"
NOTES = [
    "Turning Overdrive on or off no longer covers the screen with a loading screen: the engine restarts quietly in the background while the thinking chip breathes, and a message tells you when it is ready.",
    "Code mode now keeps a context window open on the right: how full the model's memory is, split into the system prompt, the project files and command output the agent read, the chat and the answer. Hover a part to see it, click a part to look inside, and use the Live, Short chat, Project heavy, Long session and Near the limit buttons and sliders to see what if.",
    "The thinking button is now a signal-bars chip: click it and the bars climb and the name changes from Low to Medium to High to Overdrive, where the tallest bar breaks out of the meter. Right-click it for the slider.",
    "Fix: voice input (speech to text) heard nothing when Windows' default microphone was a virtual one such as Voicemod. Orlune now skips virtual microphones by default, Settings > Voice has a Microphone picker plus a Find my microphone button that listens to every microphone while you speak and picks the right one, and a silent microphone now says so instead of just saying it heard nothing.",
    "The message box moves like a native app: on the empty screen it rests as a calm pill and springs open when you click or type. Chip labels morph instead of snapping, menus have a highlight that glides between rows, attached pictures slide up as a tab and open full size from where they sit, and voice input shows live bars and turns the mic into a stop button.",
    "New run timeline for agents and Code mode: every model turn and tool call is recorded with its start, end, result and tokens. Press timeline under an agent's reply to replay the run on a time axis, drag the ruler to scrub, click a step to see its input and result, and watch a running agent grow the timeline live.",
    "New group in the Models panel and the model menu: In-house modified models. The first is Orlune-1, our own setup of Qwen3.5 9B Kimi k3 Distilled with Orlune's instructions, a lower temperature and medium thinking. Loading it loads the base model and switches the setup on; picking any other model switches it off and puts your own settings back.",
    "Orlune's model engine is updated (llama.cpp build 12919), so newer model families load, including Inkling 2 Mini, which failed with an unknown architecture error before. Inkling thinks for a long time on some PCs, so it can feel slow.",
]
