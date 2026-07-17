import { NextRequest, NextResponse } from "next/server";
import { ytDlpBin, runYtDlp, isValidYouTubeUrl, cookieArgs } from "@/lib/ytdlp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RawFormat = {
  format_id: string;
  ext: string;
  vcodec?: string;
  acodec?: string;
  height?: number | null;
  fps?: number | null;
  filesize?: number | null;
  filesize_approx?: number | null;
  tbr?: number | null;
};

export async function POST(req: NextRequest) {
  let url = "";
  try {
    const body = await req.json();
    url = String(body?.url ?? "").trim();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!url) {
    return NextResponse.json({ error: "Please provide a URL." }, { status: 400 });
  }
  if (!isValidYouTubeUrl(url)) {
    return NextResponse.json(
      { error: "That doesn't look like a YouTube URL." },
      { status: 400 },
    );
  }

  try {
    const bin = await ytDlpBin();
    const { stdout } = await runYtDlp(bin, [
      "-j",
      "--no-playlist",
      "--no-warnings",
      "--extractor-args",
      "youtube:player_client=default,android_vr",
      ...cookieArgs(),
      url,
    ]);
    const meta = JSON.parse(stdout);

    const formats: RawFormat[] = Array.isArray(meta.formats) ? meta.formats : [];

    // Progressive formats already contain both audio + video (no merge needed),
    // but YouTube only offers these up to 720p. For higher quality we combine a
    // video-only stream with the best audio via ffmpeg at download time.
    const videoHeights = new Set<number>();
    for (const f of formats) {
      if (f.vcodec && f.vcodec !== "none" && f.height) {
        videoHeights.add(f.height);
      }
    }

    const qualities = [...videoHeights]
      .sort((a, b) => b - a)
      .map((height) => {
        // find a representative format at this height for a size estimate
        const match = formats.find(
          (f) => f.height === height && f.vcodec && f.vcodec !== "none",
        );
        const size = match?.filesize ?? match?.filesize_approx ?? null;
        return {
          id: `video-${height}`,
          label: `${height}p${match?.fps && match.fps > 30 ? Math.round(match.fps) : ""} · MP4`,
          height,
          approxSize: size,
          kind: "video" as const,
        };
      });

    const options = [
      ...qualities,
      {
        id: "audio-mp3",
        label: "Audio only · MP3",
        height: 0,
        approxSize: null,
        kind: "audio" as const,
      },
    ];

    return NextResponse.json({
      title: meta.title ?? "Untitled",
      uploader: meta.uploader ?? meta.channel ?? "",
      duration: meta.duration ?? null,
      thumbnail: meta.thumbnail ?? null,
      webpageUrl: meta.webpage_url ?? url,
      options,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch video info.";
    // Trim noisy yt-dlp output to the last meaningful line.
    const clean = message.split("\n").filter(Boolean).pop() ?? message;
    return NextResponse.json({ error: clean }, { status: 500 });
  }
}
