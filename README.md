# RealY

**Real answers on Y, the social network inside RL Career Hub.**

People read what you post and answer it. You can answer back, and they answer you. Fans and pros talk about you after matches. A small AI writes all of it on your own PC: free, no account, and nothing you write leaves your computer.

Made for **RL Career Hub 0.2.0-beta.38** on Windows. Works with the plain Hub and with **RLCareer Overhaul 1.0**.

[**Download RealY.cmd**](https://github.com/NMI1229/RealY/releases/latest/download/RealY.cmd) · [All releases](https://github.com/NMI1229/RealY/releases) · [Report a problem](https://github.com/NMI1229/RealY/issues)

![A post on Y with replies. A fan writes "your hands are not ready for the new keys", you answer, and he answers back.](docs/conversation.png)

## Install

1. Close the Hub. Copy `%APPDATA%\rl-career-hub\saves` somewhere safe.
2. Put `RealY.cmd` next to `RL Career Hub.exe` and double-click it. If your browser or Windows warns about the file, that is because it is new and not signed. You can open it in Notepad and read all of it.
3. In the game, open **Socials**, then Y full screen. Choose a model and press **Download and turn on**. This happens once.

From then on, start the game with `RealY.cmd`. If `RLCareer-Overhaul.exe` is in the same folder, RealY starts it for you and joins when it is ready.

| Model | Download | For |
| --- | --- | --- |
| Gemma 4 E4B | 5.2 GB | Best writing. Made for 8 GB graphics cards. |
| Gemma 4 E2B | 3.3 GB | Lighter and faster, simpler jokes. For 4 to 6 GB cards or slower PCs. |

## What it does

- **Replies that fit your post.** The AI knows your club, your role, your last series, your next match and your teammates. Everybody has their own character and way of typing.
- **Real conversations.** Reply to anybody, on your posts or on somebody else's. They read the whole thread before they answer.
- **Regulars.** Every career has its own fans with names, clubs and opinions about you. The bigger you get, the more strangers show up.
- **People post about you** after matches, titles, transfers and big follower numbers, and now and then on a normal day.
- **They do not forget.** Promise that you win worlds, and somebody brings that post back later.
- **Your posts matter.** Followers, teammates' morale, your manager's trust and rivalries change a little. There are limits per day.
- **Your language.** Write in Arabic and people answer in Arabic. Other languages work too, English is the best tested.

## Settings

Open **RealY** in the left menu of Y.

![The RealY settings: choice of AI model, how people talk, and switches for what RealY may do.](docs/settings.png)

## Works with

| | |
| --- | --- |
| RL Career Hub 0.2.0-beta.38 | Yes |
| RLCareer Overhaul 1.0 | Yes |
| RL Career Hub Modifier | **Not yet.** Version 0.20 has its own new Y page. If its file is in the same folder, RealY tells you and starts nothing. |

Do not open a career that needs another mod without that mod.

## Good to know

- RealY changes no game files. It attaches to the running Hub on your PC, the same way other Hub mods do.
- The AI stops while you are in a match, so Rocket League has the whole graphics card. It starts again by itself.
- The Hub takes followers from your second post each day. With RealY the first four posts a day are free.
- Everything is invented. The pros are characters in a game, and every generated post keeps the label "Not a real tweet". Real content creators never get words put in their mouths.
- A filter blocks slurs, threats, hate and invented scores. The AI still makes mistakes. If you see something it should not say, please report it.

## Remove it

Delete `RealY.cmd`. To free the space, also delete `%APPDATA%\rl-career-hub\realy`. Your careers keep working.

## Build it yourself

There is nothing to install except [Node.js](https://nodejs.org) 20 or newer.

```
npm run build
npm test
```

`npm run build` puts everything in `src` into one readable file, `dist/RealY.cmd`.

| File | What is in it |
| --- | --- |
| `src/brain.js` | Who talks, what they know, the instructions for the AI, the filter |
| `src/ai.js` | Downloads and runs the model |
| `src/main.js` | Connects to your career, conversations, saving |
| `src/ui.js`, `src/ui.css` | What you see on Y |
| `src/loader.js` | Starts the game with RealY |

## Credits

- [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT) runs the models. RealY downloads it from its GitHub releases.
- Gemma 4 [E4B](https://huggingface.co/google/gemma-4-E4B-it-qat-q4_0-gguf) and [E2B](https://huggingface.co/google/gemma-4-E2B-it-qat-q4_0-gguf) by Google (Apache 2.0). RealY downloads them from Hugging Face.
- Made by NMI.

Unofficial fan mod. RL Career Hub and RLCareer Overhaul belong to their authors, and RealY contains none of their code. Not connected to or endorsed by them, Psyonix, Epic Games or X.

[MIT license](LICENSE)
