# Melodically Music Pack Workshop

A browser-based tool for creating music packs that add custom music discs to Minecraft with Melodically.

Melodically is made by [Jeropizza](https://github.com/Jeropizza).

## Features

- Create a new music pack or import an existing compatible ZIP.
- Add track details, mono OGG audio, and PNG disc textures.
- Convert direct audio-file URLs to mono OGG in the browser, and use direct PNG URLs when their hosts allow browser access.
- Export a ZIP containing `packinfo.json`, `audio/`, and `textures/`.

## Use

1. Choose **Start a new pack** or **Import a music pack**.
2. Fill in the pack and track details. Imported packs can be edited before exporting again.
3. Download the ZIP and place it in `config/melodically_musicpacks`.

Local audio files must already be mono OGG. Direct audio URLs are converted to mono OGG in your browser; the first conversion downloads FFmpeg WebAssembly from jsDelivr and may take a little while. YouTube video pages are not direct audio URLs and are not supported. Remote audio and texture hosts must allow browser requests (CORS), and textures must be PNG.

Pack contents are handled in your browser and are not uploaded to a Workshop server. Audio conversion uses [FFmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) and its GPL-licensed core.
