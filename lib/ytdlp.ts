import { spawn } from "node:child_process";

// yt-dlp is expected on PATH. On macOS/Homebrew it's typically /usr/local/bin
// or /opt/homebrew/bin, which aren't always on the Node process PATH.
const CANDIDATE_PATHS = [
  "yt-dlp",
  "/usr/local/bin/yt-dlp",
  "/opt/homebrew/bin/yt-dlp",
];

let cachedBin: string | null = null;

export async function ytDlpBin(): Promise<string> {
  if (cachedBin) return cachedBin;
  for (const bin of CANDIDATE_PATHS) {
    const ok = await new Promise<boolean>((resolve) => {
      const p = spawn(bin, ["--version"]);
      p.on("error", () => resolve(false));
      p.on("close", (code) => resolve(code === 0));
    });
    if (ok) {
      cachedBin = bin;
      return bin;
    }
  }
  throw new Error(
    "yt-dlp was not found. Install it with `brew install yt-dlp` (or `pip install yt-dlp`).",
  );
}

const YT_URL_RE =
  /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be|m\.youtube\.com|music\.youtube\.com)\/.+/i;

export function isValidYouTubeUrl(url: string): boolean {
  return YT_URL_RE.test(url.trim());
}

// YouTube increasingly demands a signed-in session ("Sign in to confirm you're
// not a bot"). Setting YT_COOKIES_BROWSER to the browser you're logged into
// YouTube with (e.g. "chrome", "safari", "firefox", "brave", "edge") lets
// yt-dlp borrow those cookies. Optionally scope to a profile: "chrome:Default".
export function cookieArgs(): string[] {
  const browser = process.env.YT_COOKIES_BROWSER?.trim();
  return browser ? ["--cookies-from-browser", browser] : [];
}

// Run yt-dlp and capture stdout. Rejects with stderr on non-zero exit.
export function runYtDlp(
  bin: string,
  args: string[],
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (d) => (stdout += d.toString()));
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(stderr || `yt-dlp exited with code ${code}`));
    });
  });
}
