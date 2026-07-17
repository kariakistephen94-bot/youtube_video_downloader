import { NextRequest } from "next/server";
import { spawn } from "node:child_process";
import { Readable } from "node:stream";
import { createReadStream } from "node:fs";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ytDlpBin, isValidYouTubeUrl, cookieArgs } from "@/lib/ytdlp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Long videos take a long time to fetch + merge. When self-hosted with a Node
// server (npm run dev / npm start) there is no hard execution limit; this just
// raises the ceiling for platforms that honor it.
export const maxDuration = 3600;

function contentTypeFor(ext: string): string {
  switch (ext.toLowerCase()) {
    case "mp4":
      return "video/mp4";
    case "webm":
      return "video/webm";
    case "mp3":
      return "audio/mpeg";
    case "m4a":
      return "audio/mp4";
    default:
      return "application/octet-stream";
  }
}

export async function GET(req: NextRequest) {
  const url = (req.nextUrl.searchParams.get("url") ?? "").trim();
  const format = (req.nextUrl.searchParams.get("format") ?? "").trim();

  if (!url || !isValidYouTubeUrl(url)) {
    return new Response("Invalid or missing YouTube URL.", { status: 400 });
  }

  // Build yt-dlp args from the requested format id.
  // The extractor-args + retries reduce YouTube's intermittent 403s by
  // preferring clients that serve un-throttled media URLs.
  const args: string[] = [
    "--no-playlist",
    "--no-warnings",
    "--no-part",
    "--retries",
    "5",
    "--fragment-retries",
    "5",
    "--extractor-args",
    "youtube:player_client=default,android_vr",
    ...cookieArgs(),
  ];
  let expectedExt = "mp4";

  if (format === "audio-mp3") {
    args.push("-x", "--audio-format", "mp3", "--audio-quality", "0");
    expectedExt = "mp3";
  } else if (format.startsWith("video-")) {
    const height = parseInt(format.slice("video-".length), 10);
    if (!Number.isFinite(height) || height <= 0) {
      return new Response("Invalid video quality.", { status: 400 });
    }
    // Prefer H.264 (avc1) video + AAC (mp4a) audio for maximum playback
    // compatibility (QuickTime, older devices, editing software), then fall
    // back progressively to any codec so we never fail to find a stream.
    const h = `height<=${height}`;
    args.push(
      "-f",
      [
        `bv*[${h}][vcodec^=avc1]+ba[acodec^=mp4a]`,
        `bv*[${h}][vcodec^=avc1]+ba`,
        `bv*[${h}]+ba`,
        `b[${h}]`,
      ].join("/"),
      "--merge-output-format",
      "mp4",
    );
    expectedExt = "mp4";
  } else {
    return new Response("Unknown format.", { status: 400 });
  }

  let workDir: string | null = null;
  try {
    const bin = await ytDlpBin();
    workDir = await mkdtemp(path.join(tmpdir(), "ytdl-"));
    const outTemplate = path.join(workDir, "%(title).150s.%(ext)s");
    args.push("-o", outTemplate, url);

    await new Promise<void>((resolve, reject) => {
      const proc = spawn(bin, args, { windowsHide: true });
      let stderr = "";
      proc.stderr.on("data", (d) => (stderr += d.toString()));
      proc.on("error", reject);
      proc.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(stderr || `yt-dlp exited with code ${code}`));
      });
    });

    // Find the produced file (prefer the expected extension).
    const entries = await readdir(workDir);
    const produced =
      entries.find((f) => f.toLowerCase().endsWith(`.${expectedExt}`)) ??
      entries[0];
    if (!produced) throw new Error("Download produced no file.");

    const filePath = path.join(workDir, produced);
    const info = await stat(filePath);
    const ext = path.extname(produced).slice(1) || expectedExt;

    const nodeStream = createReadStream(filePath);
    const dirToClean = workDir;
    // Clean up the temp dir once the response finishes streaming.
    nodeStream.on("close", () => {
      rm(dirToClean, { recursive: true, force: true }).catch(() => {});
    });

    const webStream = Readable.toWeb(nodeStream) as ReadableStream;

    const asciiFallback = produced.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
    const headers = new Headers({
      "Content-Type": contentTypeFor(ext),
      "Content-Length": String(info.size),
      "Content-Disposition": `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(
        produced,
      )}`,
      "Cache-Control": "no-store",
    });

    return new Response(webStream, { status: 200, headers });
  } catch (err) {
    if (workDir) rm(workDir, { recursive: true, force: true }).catch(() => {});
    const message = err instanceof Error ? err.message : "Download failed.";
    const clean = message.split("\n").filter(Boolean).pop() ?? message;
    return new Response(clean, { status: 500 });
  }
}
