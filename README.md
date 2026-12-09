# Melodically Music Pack Workshop

A browser-based tool for creating music packs that add custom music discs to Minecraft with Melodically.

Melodically is made by [Jeropizza](https://github.com/Jeropizza).

## Features

- Create a new music pack or import an existing compatible ZIP.
- Add track details, mono OGG audio, and PNG disc textures.
- Use direct OGG and PNG URLs when their hosts allow browser access.
- Export a ZIP containing `packinfo.json`, `audio/`, and `textures/`.

## Use

1. Choose **Start a new pack** or **Import a music pack**.
2. Fill in the pack and track details. Imported packs can be edited before exporting again.
3. Download the ZIP and place it in `config/melodically_musicpacks`.

Audio must already be mono OGG. Texture files must be PNG. Remote URLs are fetched by the browser, so the file host must allow CORS. 

Pack contents are handled in your browser and are not uploaded to a Workshop server.
