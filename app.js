const form = document.querySelector('#pack-form');
const songsList = document.querySelector('#songs-list');
const songTemplate = document.querySelector('#song-template');
const statusMessage = document.querySelector('#status');
const downloadButton = document.querySelector('#download-pack');
const welcomeScreen = document.querySelector('#welcome-screen');
const welcomeStatus = document.querySelector('#welcome-status');
const builder = document.querySelector('#builder');
const installCallout = document.querySelector('.install-callout');
const footer = document.querySelector('footer');
const importFileInput = document.querySelector('#import-file');
const importButton = document.querySelector('#import-existing');
let importedPack = false;
let audioConverterPromise;
let audioConversionSequence = 0;

const ffmpegBaseUrl = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';
const ffmpegPackageUrl = 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/umd';

function addSong(focus = true) {
  const song = songTemplate.content.firstElementChild.cloneNode(true);
  songsList.append(song);
  updateSongNumbers();
  if (focus) song.querySelector('.song-id').focus();
}

function updateSongNumbers() {
  songsList.querySelectorAll('.song-card').forEach((song, index) => {
    song.querySelector('.song-index b').textContent = String(index + 1).padStart(2, '0');
    song.querySelector('.remove-song').disabled = songsList.children.length === 1;
    song.querySelector('.remove-song').setAttribute('aria-label', `Remove track ${index + 1}`);
  });
}

function showStatus(message, isError) {
  statusMessage.textContent = message;
  statusMessage.classList.add('visible');
  statusMessage.classList.toggle('error', isError);
}

function showWelcomeStatus(message, isError) {
  welcomeStatus.textContent = message;
  welcomeStatus.classList.add('visible');
  welcomeStatus.classList.toggle('error', isError);
}

function getZipLibrary() {
  if (!window.JSZip) {
    throw new Error('The ZIP library could not be loaded. Check your internet connection and try again.');
  }
  return window.JSZip;
}

function isValidId(id) {
  return /^[a-z0-9]+$/.test(id) || (importedPack && /^[a-z0-9_-]+$/.test(id));
}

function showBuilder() {
  welcomeScreen.hidden = true;
  builder.hidden = false;
  installCallout.hidden = false;
  footer.hidden = false;
}

function returnToStart() {
  welcomeScreen.hidden = false;
  builder.hidden = true;
  installCallout.hidden = true;
  footer.hidden = true;
}

function startNewPack() {
  importedPack = false;
  form.reset();
  songsList.replaceChildren();
  addSong(false);
  statusMessage.classList.remove('visible', 'error');
  welcomeStatus.classList.remove('visible', 'error');
  showBuilder();
}

async function hasSignature(blob, signature) {
  const bytes = new Uint8Array(await blob.slice(0, signature.length).arrayBuffer());
  return signature.every((byte, index) => bytes[index] === byte);
}

function parseHttpUrl(value, label) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    return url;
  } catch {
    throw new Error(`${label}: enter a valid HTTP or HTTPS URL.`);
  }
}

async function fetchUrlBlob(url, label) {
  let response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error(`Could not fetch ${label}. Check the URL and make sure its host allows CORS.`);
  }
  if (!response.ok) {
    throw new Error(`${label} URL returned status ${response.status}.`);
  }
  const blob = await response.blob();
  if (blob.size === 0) {
    throw new Error(`${label} is empty.`);
  }
  return {
    blob,
    contentType: response.headers.get('content-type') || '',
    finalUrl: response.url || url
  };
}

async function fetchBlobUrl(url, contentType, label) {
  let response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error(`Could not download the ${label} for audio conversion. Check your internet connection and try again.`);
  }
  if (!response.ok) {
    throw new Error(`The ${label} for audio conversion returned status ${response.status}.`);
  }
  return URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: contentType }));
}

async function getAudioConverter() {
  if (!window.FFmpegWASM?.FFmpeg) {
    throw new Error('The audio converter did not load. Check your internet connection and reload the page.');
  }
  if (!audioConverterPromise) {
    audioConverterPromise = (async () => {
      const ffmpeg = new window.FFmpegWASM.FFmpeg();
      const [classWorkerURL, coreURL, wasmURL] = await Promise.all([
        fetchBlobUrl(`${ffmpegPackageUrl}/814.ffmpeg.js`, 'text/javascript', 'audio worker'),
        fetchBlobUrl(`${ffmpegBaseUrl}/ffmpeg-core.js`, 'text/javascript', 'audio converter'),
        fetchBlobUrl(`${ffmpegBaseUrl}/ffmpeg-core.wasm`, 'application/wasm', 'audio converter')
      ]);
      await ffmpeg.load({ classWorkerURL, coreURL, wasmURL });
      return ffmpeg;
    })().catch(error => {
      audioConverterPromise = undefined;
      throw error;
    });
  }
  return audioConverterPromise;
}

async function convertAudioToOgg(blob, index) {
  showStatus('Loading the audio converter. Its first download may take a little while...', false);
  const ffmpeg = await getAudioConverter();
  const sequence = ++audioConversionSequence;
  const inputPath = `input-${sequence}.audio`;
  const outputPath = `output-${sequence}.ogg`;
  let inputCreated = false;
  let outputCreated = false;

  try {
    await ffmpeg.writeFile(inputPath, new Uint8Array(await blob.arrayBuffer()));
    inputCreated = true;
    showStatus(`Converting track ${index + 1} to mono OGG...`, false);
    const exitCode = await ffmpeg.exec([
      '-i', inputPath,
      '-vn',
      '-map', '0:a:0',
      '-map_metadata', '-1',
      '-ac', '1',
      '-ar', '44100',
      '-c:a', 'libvorbis',
      '-q:a', '5',
      outputPath
    ]);
    if (exitCode !== 0) {
      throw new Error(`Track ${index + 1}: this audio URL could not be converted. Use a direct audio-file URL in a supported format.`);
    }
    outputCreated = true;
    const convertedAudio = new Blob([await ffmpeg.readFile(outputPath)], { type: 'audio/ogg' });
    if (!await hasSignature(convertedAudio, [79, 103, 103, 83])) {
      throw new Error(`Track ${index + 1}: audio conversion did not produce a valid OGG file.`);
    }
    return convertedAudio;
  } finally {
    const cleanup = [];
    if (inputCreated) cleanup.push(ffmpeg.deleteFile(inputPath));
    if (outputCreated) cleanup.push(ffmpeg.deleteFile(outputPath));
    await Promise.all(cleanup);
  }
}

function getSongData(card, index) {
  const id = card.querySelector('.song-id').value.trim();
  const title = card.querySelector('.song-title').value.trim();
  const author = card.querySelector('.song-author').value.trim();
  const rarity = card.querySelector('.song-rarity').value;
  const length = Number(card.querySelector('.song-length').value);
  const comparatorInput = card.querySelector('.song-comparator').value.trim();
  const audioFile = card.querySelector('.song-audio-file').files[0];
  const audioUrl = card.querySelector('.song-audio-url').value.trim();
  const textureFile = card.querySelector('.song-texture-file').files[0];
  const textureUrl = card.querySelector('.song-texture-url').value.trim();

  if (!isValidId(id)) {
    throw new Error(`Track ${index + 1}: use lowercase letters and numbers for the ID.`);
  }
  if (!title || !author) {
    throw new Error(`Track ${index + 1}: enter both a title and an artist.`);
  }
  if (!Number.isSafeInteger(length) || length < 1) {
    throw new Error(`Track ${index + 1}: enter a whole-number length greater than zero.`);
  }
  const comparator = comparatorInput === '' ? undefined : Number(comparatorInput);
  if (comparator !== undefined && (!Number.isInteger(comparator) || comparator < 0 || comparator > 15)) {
    throw new Error(`Track ${index + 1}: comparator output must be between 0 and 15.`);
  }
  if (audioFile && audioUrl) {
    throw new Error(`Track ${index + 1}: choose a local OGG file or an audio URL, not both.`);
  }
  if (!audioFile && !audioUrl) {
    throw new Error(`Track ${index + 1}: select a local OGG file or enter a direct audio URL.`);
  }
  if (audioFile && !audioFile.name.toLowerCase().endsWith('.ogg')) {
    throw new Error(`Track ${index + 1}: the audio file must use the OGG format.`);
  }
  if (audioUrl) {
    parseHttpUrl(audioUrl, `Track ${index + 1} audio`);
  }
  if (textureFile && textureUrl) {
    throw new Error(`Track ${index + 1}: choose a local texture or a texture URL, not both.`);
  }
  if (!textureFile && !textureUrl) {
    throw new Error(`Track ${index + 1}: upload a PNG texture or enter a direct PNG URL.`);
  }
  if (textureFile && (!textureFile.name.toLowerCase().endsWith('.png') || (textureFile.type && textureFile.type !== 'image/png'))) {
    throw new Error(`Track ${index + 1}: the texture file must be a PNG image.`);
  }
  if (textureUrl) {
    parseHttpUrl(textureUrl, `Track ${index + 1} texture`);
  }
  return {
    id,
    title,
    author,
    rarity,
    length,
    comparator,
    audioFile,
    audioUrl,
    textureFile,
    textureUrl
  };
}

async function getAudioBlob(song, index) {
  if (song.audioFile) {
    if (!await hasSignature(song.audioFile, [79, 103, 103, 83])) {
      throw new Error(`Track ${index + 1}: the selected file does not have a valid OGG header.`);
    }
    return song.audioFile;
  }

  const { blob, contentType } = await fetchUrlBlob(song.audioUrl, `Track ${index + 1} audio`);
  if (/^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(contentType)) {
    throw new Error(`Track ${index + 1}: this URL returned a web page, not a direct audio file.`);
  }
  return convertAudioToOgg(blob, index);
}

async function getTextureBlob(song, index) {
  if (song.textureFile) {
    if (!await hasSignature(song.textureFile, [137, 80, 78, 71, 13, 10, 26, 10])) {
      throw new Error(`Track ${index + 1}: the selected texture does not have a valid PNG header.`);
    }
    return song.textureFile;
  }

  const { blob, contentType, finalUrl } = await fetchUrlBlob(song.textureUrl, `Track ${index + 1} texture`);
  if (!/\.png(?:$|[?#])/i.test(finalUrl) && !/image\/png/i.test(contentType)) {
    throw new Error(`Track ${index + 1} URL does not appear to point to a PNG image.`);
  }
  if (!await hasSignature(blob, [137, 80, 78, 71, 13, 10, 26, 10])) {
    throw new Error(`Track ${index + 1} URL did not return a valid PNG image.`);
  }
  return blob;
}

function setInputFile(input, file) {
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
}

function getZipEntry(archive, path) {
  return archive.file(path) || archive.file(path.replace(/\//g, '\\'));
}

async function importMusicPack(file) {
  importButton.disabled = true;
  showWelcomeStatus('Opening your pack...', false);

  try {
    const JSZipLibrary = getZipLibrary();
    const archive = await JSZipLibrary.loadAsync(file);
    const metadataPath = getZipEntry(archive, 'packinfo.json')
      ? 'packinfo.json'
      : Object.keys(archive.files).find(path => !archive.files[path].dir && /^[^/\\]+[\\/]+packinfo\.json$/i.test(path));
    if (!metadataPath) {
      throw new Error('This ZIP does not contain a packinfo.json file.');
    }

    let packInfo;
    try {
      packInfo = JSON.parse(await getZipEntry(archive, metadataPath).async('string'));
    } catch {
      throw new Error('The packinfo.json file is not valid JSON.');
    }
    if (!packInfo || typeof packInfo !== 'object' || Array.isArray(packInfo)) {
      throw new Error('The packinfo.json file must contain a pack object.');
    }
    if (typeof packInfo.id !== 'string' || !/^[a-z0-9_-]+$/.test(packInfo.id)) {
      throw new Error('The pack has a missing or invalid ID.');
    }
    if (typeof packInfo.name !== 'string' || !packInfo.name.trim() || typeof packInfo.color !== 'string' || !packInfo.color.trim()) {
      throw new Error('The pack needs a name and a color.');
    }
    if (!packInfo.songs || typeof packInfo.songs !== 'object' || Array.isArray(packInfo.songs)) {
      throw new Error('The pack does not contain a valid songs list.');
    }

    const separatorIndex = Math.max(metadataPath.lastIndexOf('/'), metadataPath.lastIndexOf('\\'));
    const rootPath = metadataPath.slice(0, separatorIndex + 1);
    const separator = metadataPath.includes('\\') ? '\\' : '/';
    const importedSongs = [];
    for (const [id, details] of Object.entries(packInfo.songs)) {
      if (!/^[a-z0-9_-]+$/.test(id)) {
        throw new Error(`Track ID "${id}" contains unsupported characters.`);
      }
      if (!details || typeof details !== 'object' || typeof details.title !== 'string' || !details.title.trim() || typeof details.author !== 'string' || !details.author.trim()) {
        throw new Error(`Track "${id}" needs a title and an artist.`);
      }
      if (!Number.isSafeInteger(details.length_in_seconds) || details.length_in_seconds < 1) {
        throw new Error(`Track "${id}" has an invalid length.`);
      }
      const audioEntry = getZipEntry(archive, `${rootPath}audio${separator}${id}.ogg`);
      const textureEntry = getZipEntry(archive, `${rootPath}textures${separator}${id}.png`);
      if (!audioEntry || !textureEntry) {
        throw new Error(`Track "${id}" is missing its OGG audio or PNG texture.`);
      }
      const audioBlob = await audioEntry.async('blob');
      const textureBlob = await textureEntry.async('blob');
      if (!await hasSignature(audioBlob, [79, 103, 103, 83])) {
        throw new Error(`Track "${id}" does not contain a valid OGG file.`);
      }
      if (!await hasSignature(textureBlob, [137, 80, 78, 71, 13, 10, 26, 10])) {
        throw new Error(`Track "${id}" does not contain a valid PNG texture.`);
      }
      importedSongs.push({
        id,
        details,
        audioFile: new File([audioBlob], `${id}.ogg`, { type: 'audio/ogg' }),
        textureFile: new File([textureBlob], `${id}.png`, { type: 'image/png' })
      });
    }
    if (importedSongs.length === 0) {
      throw new Error('This music pack does not contain any tracks.');
    }

    importedPack = true;
    form.reset();
    songsList.replaceChildren();
    document.querySelector('#pack-id').value = packInfo.id;
    document.querySelector('#pack-name').value = packInfo.name;
    document.querySelector('#pack-author').value = typeof packInfo.author === 'string' ? packInfo.author : '';
    document.querySelector('#pack-color').value = packInfo.color;

    for (const importedSong of importedSongs) {
      const card = songTemplate.content.firstElementChild.cloneNode(true);
      songsList.append(card);
      card.querySelector('.song-id').value = importedSong.id;
      card.querySelector('.song-title').value = importedSong.details.title;
      card.querySelector('.song-author').value = importedSong.details.author;
      card.querySelector('.song-length').value = importedSong.details.length_in_seconds;
      card.querySelector('.song-comparator').value = importedSong.details.comparator_output ?? '';
      const rarity = typeof importedSong.details.rarity === 'string' ? importedSong.details.rarity : '';
      const raritySelect = card.querySelector('.song-rarity');
      if (rarity && ![...raritySelect.options].some(option => option.value === rarity)) {
        raritySelect.add(new Option(rarity, rarity));
      }
      raritySelect.value = rarity;
      setInputFile(card.querySelector('.song-audio-file'), importedSong.audioFile);
      setInputFile(card.querySelector('.song-texture-file'), importedSong.textureFile);
    }

    updateSongNumbers();
    welcomeStatus.classList.remove('visible', 'error');
    statusMessage.classList.remove('visible', 'error');
    showBuilder();
    showStatus(`Imported "${packInfo.name}". Review the details, then download your pack when ready.`, false);
  } catch (error) {
    showWelcomeStatus(error instanceof Error ? error.message : 'This music pack could not be imported.', true);
  } finally {
    importButton.disabled = false;
    importFileInput.value = '';
  }
}

async function createPack(event) {
  event.preventDefault();
  statusMessage.classList.remove('visible', 'error');
  downloadButton.disabled = true;

  try {
    const JSZipLibrary = getZipLibrary();
    if (!form.reportValidity()) return;

    const packId = document.querySelector('#pack-id').value.trim();
    const packName = document.querySelector('#pack-name').value.trim();
    const packAuthor = document.querySelector('#pack-author').value.trim();
    const packColor = document.querySelector('#pack-color').value.trim();
    if (!isValidId(packId)) {
      throw new Error('Use lowercase letters and numbers for the pack ID.');
    }

    const cards = [...songsList.querySelectorAll('.song-card')];
    const songs = cards.map(getSongData);
    const songIds = new Set();
    for (const [index, song] of songs.entries()) {
      if (songIds.has(song.id)) throw new Error(`Track ID "${song.id}" is used more than once.`);
      songIds.add(song.id);
      const audioFileInput = cards[index].querySelector('.song-audio-file');
      if (audioFileInput.files[0] && audioFileInput.files[0].type && !/ogg|vorbis/i.test(audioFileInput.files[0].type)) {
        throw new Error(`Track ${index + 1}: the selected audio file does not appear to be OGG.`);
      }
    }

    const packInfo = {
      id: packId,
      name: packName,
      ...(packAuthor ? { author: packAuthor } : {}),
      color: packColor,
      songs: {}
    };
    const zip = new JSZipLibrary();
    zip.folder('audio');
    zip.folder('textures');

    for (const [index, song] of songs.entries()) {
      packInfo.songs[song.id] = {
        title: song.title,
        author: song.author,
        ...(song.rarity ? { rarity: song.rarity } : {}),
        length_in_seconds: song.length,
        ...(song.comparator !== undefined ? { comparator_output: song.comparator } : {})
      };
      const audioBlob = await getAudioBlob(song, index);
      const textureBlob = await getTextureBlob(song, index);
      zip.file(`audio/${song.id}.ogg`, audioBlob);
      zip.file(`textures/${song.id}.png`, textureBlob);
    }

    zip.file('packinfo.json', `${JSON.stringify(packInfo, null, 2)}\n`);
    const archive = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    const downloadUrl = URL.createObjectURL(archive);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `${packId}.zip`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    showStatus(`Pack ready! ${packId}.zip has been downloaded. Place it in config/melodically_musicpacks.`, false);
  } catch (error) {
    showStatus(error instanceof Error ? error.message : 'The ZIP could not be created.', true);
  } finally {
    downloadButton.disabled = false;
  }
}

document.querySelector('#add-song').addEventListener('click', addSong);
document.querySelector('#create-new').addEventListener('click', startNewPack);
document.querySelector('#back-to-start').addEventListener('click', returnToStart);
importButton.addEventListener('click', () => importFileInput.click());
importFileInput.addEventListener('change', event => {
  const file = event.target.files[0];
  if (file) importMusicPack(file);
});
songsList.addEventListener('click', event => {
  const removeButton = event.target.closest('.remove-song');
  if (!removeButton || songsList.children.length <= 1) return;
  removeButton.closest('.song-card').remove();
  updateSongNumbers();
});
form.addEventListener('submit', createPack);
addSong(false);
