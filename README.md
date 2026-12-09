<p align="center">
  <img src="docs/icon.png" width="128" alt="Jarvis icon" />
</p>

<h1 align="center">Jarvis</h1>

<p align="center">
  A voice assistant for Windows gamers that runs on your own PC.<br />
  Say <b>“Hey Jarvis”</b>, ask anything, control Spotify and Discord, all without tabbing out of your game.
</p>

<p align="center">
  <a href="../../releases/latest"><img src="https://img.shields.io/github/v/release/SoloHandCoder/jarvis?label=download&color=38e0ff" alt="Download" /></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%20%2F%2011-0b1220" alt="Windows" />
  <img src="https://img.shields.io/badge/AI-local%20by%20default-0b1220" alt="Local AI" />
</p>

<p align="center">
  <img src="docs/screenshot-main.png" width="300" alt="Jarvis answering while a game runs" />
  &nbsp;
  <img src="docs/screenshot-settings-gaming.png" width="300" alt="Gaming settings" />
</p>

## Features

**Talk to it**
- **Wake word:** say “Hey Jarvis” any time, or press **Ctrl+Alt+J**. Detection runs locally with openWakeWord.
- **Speech recognition:** Whisper, running on your PC.
- **Natural voice:** Kokoro neural TTS on your PC. Windows voices, OpenAI or ElevenLabs are optional.
- **Follow-up mode:** after an answer it keeps listening for a few seconds, so you can just reply.
- **Talk over it:** say “Hey Jarvis” while it's speaking to interrupt.

**Smart**
- **Local AI by default:** Ollama with `qwen2.5:3b`. Claude, OpenAI, Groq, OpenRouter or any OpenAI-compatible server are optional.
- **Smart actions:** say things however you like (“put on some Drake”, “I'm done gaming”) and the AI turns them into actions.
- **Memory:** “Remember that my server IP is in the pinned message.” It's saved locally and used in later answers.
- **Web answers:** weather, news, scores and recent events, read back to you in a sentence.
- **Look at my screen:** “What does this error mean?” A local vision model (`qwen2.5vl:3b`) looks at your screen.

**Gaming**
- **Auto game mode:** when a game starts, Jarvis switches to the fastest power plan and closes background apps you choose. Everything is restored when the game closes.
- **Quiet mode:** one-sentence answers while you play, and Spotify is turned down while Jarvis talks.
- **Mini orb:** a small click-through overlay in the corner that shows when Jarvis is listening or speaking.
- **Memory saver:** Jarvis starts at about 230 MB of RAM. The speech and voice models load while you're talking and unload after 10 minutes of quiet, so they don't sit in memory while you play.

<p align="center"><img src="docs/screenshot-mini-orb.png" width="360" alt="Mini orb overlay" /></p>

**Spotify** (works on Free accounts)
- “Play Blinding Lights on Spotify”, “play some Drake”, “play my liked songs”, “skip the song”, “what song is this”, “I love this song”.
- Jarvis controls the Spotify desktop app in the background: it starts Spotify minimized with a control port that only listens on `127.0.0.1`, then searches and presses play inside Spotify itself.

**Discord**
- “Mute me”, “unmute”, “deafen”, “leave the call”, “am I muted?”: these use Discord's own global keybinds, so your game keeps focus.
- “Send a message to Alex on Discord saying I'm on in 5”: Jarvis reads the message back and only sends it after you say yes. Typing needs Discord's window, so it switches there for about 2 seconds and then back.

**Everyday**
- Choose your microphone (with a live level meter) and speakers, mic sensitivity, noise suppression and the voice volume in Settings.
- Open or close any app, website or folder. Volume and media keys, timers and reminders, “how's my PC doing”, lock, screenshot.
- Shut down, restart and sleep always ask first.

## Install

<p align="center"><img src="docs/screenshot-setup.png" width="300" alt="First-run setup" /></p>

1. Install [Ollama](https://ollama.com) and pull the models:
   ```powershell
   ollama pull qwen2.5:3b
   ollama pull qwen2.5vl:3b
   ```
   The vision model is only needed for “look at my screen”.
2. Download **Jarvis-Setup.exe** from [Releases](../../releases/latest) and run it. Windows SmartScreen may warn about an unsigned app: click *More info → Run anyway*.
3. On first launch a short setup screen tests your AI model, optionally the vision model, downloads the speech models (about 400 MB, once) and lets you pick your microphone.

Jarvis updates itself: new versions download in the background and install when you quit it.

### Discord keybinds (one time, about a minute)
In Discord, go to **User Settings → Keybinds** and add:

| Discord action | Key |
|---|---|
| Toggle Mute | F13 |
| Toggle Deafen | F14 |
| Disconnect from Voice Channel | F15 |

F13–F15 aren't on normal keyboards. In Jarvis go to **Settings → Discord**, click Discord's record box, then click **Send F13** in Jarvis and switch back to Discord. Jarvis presses the key after 3 seconds.

## Voice commands

| Say | Does |
|---|---|
| open spotify / open the game with the blocks / open the music app | Opens apps, also from a description |
| open my newest screenshot / open the last thing I downloaded / open my mod folder | Finds and opens your own files and folders (programs ask before running) |
| close discord | Closes an app |
| play something by The Weeknd / play some chill music for gaming / play that song that goes "…" | The AI turns it into the right song, artist, album or playlist on Spotify |
| play my liked songs (on shuffle) | Your Liked Songs, never a search |
| skip the song / go back a song / pause / volume to 30 | Media and volume |
| mute me / deafen / leave the call / am I muted? | Discord voice |
| send a message to Alex on Discord saying gg | Discord message (asks you to confirm first) |
| game mode / normal mode | Game mode on or off |
| what's the weather tomorrow / who won the RLCS final | Live info |
| what's on my screen / explain this error | Local vision model |
| remember that … / what do you remember / forget … | Memory |
| set a timer for 10 minutes / remind me in 5 minutes to stretch | Timers |
| anything else | Answered by the AI, out loud |

## Privacy

- Speech recognition, the wake word, the voice, the AI (with Ollama) and screen questions all run on your PC.
- Memory and settings are stored in `%APPDATA%\jarvis`.
- Web answers send only the search text: to Google News and Wikipedia, or to Brave Search if you add a key.
- Cloud AI providers are used only if you pick one in Settings.

## Build from source

```powershell
npm install
npm start
```

To build the installer, run `npm run dist` from a short path such as `C:\build\jarvis` (the NSIS installer tool fails on very long paths). Jarvis uses Electron 39 on purpose: newer versions crash on some Windows Insider builds.

`npm run icons` re-renders the icon, and `npm run screenshots` re-renders these screenshots off-screen with demo data.

## Credits

- [openWakeWord](https://github.com/dscripka/openWakeWord) for the “hey jarvis” wake word model
- [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) and [kokoro-js](https://github.com/hexgrad/kokoro) for the natural voice
- [Whisper](https://github.com/openai/whisper) via [Transformers.js](https://github.com/huggingface/transformers.js) for speech recognition
- [Ollama](https://ollama.com) and [Qwen2.5](https://huggingface.co/Qwen) for the local AI
- [Open-Meteo](https://open-meteo.com) for the weather

Jarvis is a fan-made project and is not affiliated with Spotify, Discord or Marvel.

## License

The code is [MIT](LICENSE). The wake-word model files in `assets/wakeword` are from openWakeWord and licensed [CC BY-NC-SA 4.0](assets/wakeword/LICENSE.txt) (non-commercial).
