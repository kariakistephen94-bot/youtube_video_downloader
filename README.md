# YouTube Downloader

A local web app to download YouTube videos to your computer. Paste a link, pick
a quality (from 144p up to 4K, or MP3 audio), and it saves to your machine.
Built with Next.js, powered by [yt-dlp](https://github.com/yt-dlp/yt-dlp) and
[ffmpeg](https://ffmpeg.org/).

> Everything runs **locally on your own computer** — nothing is uploaded to any
> server. Downloads use your own internet connection.

---

## Requirements

You need three free tools installed first:

| Tool | What it's for |
|------|---------------|
| **Node.js** (v18+) | Runs the app |
| **yt-dlp** | Fetches the video from YouTube |
| **ffmpeg** | Merges high-quality video + audio into one MP4 |

### Install on macOS (with [Homebrew](https://brew.sh))

```bash
brew install node yt-dlp ffmpeg
```

### Install on Windows (with [winget](https://learn.microsoft.com/windows/package-manager/))

```powershell
winget install OpenJS.NodeJS yt-dlp.yt-dlp Gyan.FFmpeg
```

### Install on Linux (Debian/Ubuntu)

```bash
sudo apt install nodejs npm ffmpeg
python3 -m pip install -U yt-dlp
```

Verify they're installed:

```bash
node --version
yt-dlp --version
ffmpeg -version
```

---

## Running the app

From this folder:

```bash
npm install      # first time only — installs app dependencies
npm run dev      # starts the app
```

Then open **http://localhost:3000** in your browser.

To stop it, press `Ctrl+C` in the terminal.

### Running the production build (optional, a bit faster)

```bash
npm install
npm run build
npm start
```

---

## How to use

1. Paste a YouTube link into the box and click **Fetch**.
2. You'll see the video's thumbnail, title, and every available quality.
3. Click **Download** next to the quality you want.
   - Resolutions **1080p and above** are built by merging separate video and
     audio streams — the server prepares the file first (a short "Starting…"
     pause on big videos), then your browser saves it.
   - **Audio only · MP3** extracts just the sound.

There's no length or size limit — long videos work; they just take longer to
prepare.

---

## "Sign in to confirm you're not a bot"

YouTube sometimes requires a signed-in session (common on music/radio links).
To get past it, let yt-dlp borrow your browser's YouTube login cookies.

Create a file named **`.env.local`** in this folder with the browser you're
logged into YouTube with:

```bash
# Options: chrome, safari, firefox, brave, edge, chromium
YT_COOKIES_BROWSER=chrome
```

Then restart the app (`Ctrl+C`, then `npm run dev`). You must be logged into
YouTube in that browser. (`.env.local` is git-ignored, so this stays on your
machine.)

> On macOS, reading **Safari** cookies requires giving your terminal "Full Disk
> Access" (System Settings → Privacy & Security). **Chrome** and **Firefox**
> generally work without that.

## Notes

- **Downloads not starting / errors?** Update yt-dlp — YouTube changes often
  break older versions:
  ```bash
  # Homebrew:
  brew upgrade yt-dlp
  # or pip:
  python3 -m pip install -U yt-dlp
  ```
- **Keep it local.** This is designed to run on your own machine. Hosting it as
  a public website generally doesn't work well: YouTube blocks datacenter IP
  addresses, and serverless hosts (Vercel/Netlify) can't run yt-dlp/ffmpeg.
- **Responsible use.** Download only content you own, that's licensed for reuse
  (e.g. Creative Commons), that's in the public domain, or that you otherwise
  have the right to save.

---

## Project layout

```
app/
  page.tsx              # the UI
  api/info/route.ts     # fetches video metadata + available formats
  api/download/route.ts # downloads, merges, and streams the file
lib/
  ytdlp.ts              # locates the yt-dlp binary, validates URLs
```
