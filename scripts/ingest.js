import fs from 'node:fs';
import path from 'node:path';

const MATERIALS_DIR = path.join(process.cwd(), 'lumo-materials', 'metadata');
const OUTPUT_FILE = path.join(process.cwd(), 'src', 'data', 'catalogo.json');
const R2_BASE_URL = 'https://pub-9d39f9ae84344837a517f2dfdde5f23b.r2.dev';

function readFile(filePath) {
  return fs.readFileSync(filePath, 'utf-8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function parseArray(str) {
  if (!str) return [];
  try {
    return str
      .trim()
      .replace(/^\[|\]$/g, '')
      .split(',')
      .map(s => s.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function extractDescription(text) {
  const match = text.match(/^- Description:\s*\n[ \t]*- \[en\]:\s*([\s\S]*?)(?=\n-[ \t]|\n[a-zA-Z0-9_-]+:|\s*$)/im);
  if (match) {
    return { en: match[1].trim().replace(/\n[ \t]*/g, ' ') };
  }
  return { en: '' };
}

function extractLyrics(text) {
  const match = text.match(/^- Lyrics \(plain text\):\s*\n[ \t]*- \[en\]:\s*([\s\S]*?)(?=\n-[ \t]|\n[a-zA-Z0-9_-]+:|\s*$)/im);
  if (match) {
    return { en: match[1].trim() };
  }
  return { en: '' };
}

function parseDuration(durationStr) {
  if (!durationStr) return 0;
  const parts = durationStr.trim().split(':');
  if (parts.length === 2) {
    const min = parseInt(parts[0], 10);
    const sec = parseInt(parts[1], 10);
    if (!Number.isNaN(min) && !Number.isNaN(sec)) {
      return min * 60 + sec;
    }
  }
  return 0;
}

function formatDuration(totalSeconds) {
  if (Number.isNaN(totalSeconds) || totalSeconds <= 0) return '0:00';
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function getTxtFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries
    .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.txt'))
    .map(entry => path.join(dir, entry.name));
}

function ingest() {
  console.log('Iniciando ingestão de metadados...');

  if (!fs.existsSync(MATERIALS_DIR)) {
    console.error(`Pasta não encontrada: ${MATERIALS_DIR}`);
    return;
  }

  const files = getTxtFiles(MATERIALS_DIR);
  const labelsMap = new Map();
  const artistsMap = new Map();
  const albumsMap = new Map();
  const tracksMap = new Map();

  for (const filePath of files) {
    const fileName = path.basename(filePath, '.txt');
    const text = readFile(filePath).trim();
    if (!text) continue;

    const firstLine = text.split('\n')[0].trim();
    const type = firstLine.startsWith('track:') ? 'track' : firstLine.split('_')[0];
    const id = type === 'track' ? fileName : firstLine;

    if (type === 'label') {
      const name = text.match(/^- Name:\s*(.*)$/m)?.[1]?.trim() || '';
      const slug = text.match(/^- Slug \(URL\):\s*(.*)$/m)?.[1]?.trim() || id.replace(/^label_/, '').trim();
      const desc = extractDescription(text);
      labelsMap.set(id, { name, slug, descricao: desc });
      labelsMap.set(slug, { name, slug, descricao: desc });
    } else if (type === 'artist') {
      const name = text.match(/^- Name:\s*(.*)$/m)?.[1]?.trim() || '';
      const slug = text.match(/^- Slug \(URL\):\s*(.*)$/m)?.[1]?.trim() || '';
      const desc = extractDescription(text);

      let labelSlug = text.match(/^- Label:\s*(.*)$/m)?.[1]?.trim();
      if (!labelSlug) {
        labelSlug = /noise|vex/i.test(slug) ? 'loop-77' : 'ul7r4';
      }

      const albumsBlock = text.match(/^- Albums:\s*\n([\s\S]*?)(?=\n-[ \t]|\s*$)/m);
      const albumsList = albumsBlock
        ? albumsBlock[1]
            .split('\n')
            .map(l => l.replace(/^\s*-\s*\d+\.\s*/, '').trim())
            .filter(Boolean)
        : [];

      const artistObj = { name, slug, descricao: desc, labelSlug, albumsList, albums: [] };
      artistsMap.set(id, artistObj);
      if (slug) artistsMap.set(slug, artistObj);
    } else if (type === 'album') {
      const title = text.match(/^- Album Title:\s*(.*)$/m)?.[1]?.trim() || '';
      const slug = text.match(/^- Slug \(URL\):\s*(.*)$/m)?.[1]?.trim() || '';
      const artistRef = text.match(/^- Artist:\s*(.*)$/m)?.[1]?.trim() || '';
      const releaseYear = text.match(/^- Release Year:\s*(.*)$/m)?.[1]?.trim() || '';
      const desc = extractDescription(text);

      const tracksBlock = text.match(/^- Tracks:\s*\n([\s\S]*?)(?=\n-[ \t]|\s*$)/m);
      const tracksList = tracksBlock
        ? tracksBlock[1]
            .split('\n')
            .map(l => l.replace(/^\s*-\s*\d+\.\s*/, '').trim())
            .filter(Boolean)
        : [];

      const albumObj = { title, slug, artistRef, releaseYear, descricao: desc, tracksList, tracks: [] };
      albumsMap.set(id, albumObj);
      if (slug) albumsMap.set(slug, albumObj);
    } else if (type === 'track') {
      const title = text.match(/^- Track Title:\s*(.*)$/m)?.[1]?.trim() || '';
      const slug = text.match(/^- Slug \(URL\):\s*(.*)$/m)?.[1]?.trim() || '';
      const genresStr = text.match(/^- Genres \(macro\):\s*(.*)$/m)?.[1]?.trim() || '[]';
      const subgenresStr = text.match(/^- Subgenres \(micro\):\s*(.*)$/m)?.[1]?.trim() || '[]';
      const duration = text.match(/^- Exact Duration \(mm:ss\):\s*(.*)$/m)?.[1]?.trim() || '';
      const releaseStatus = (text.match(/^- Release Status:\s*(.*)$/m)?.[1] || 'Unreleased').trim();
      const hasVideo = (text.match(/^- Official Music Video\?:\s*(.*)$/m)?.[1] || '').trim().toLowerCase() === 'yes';
      const desc = extractDescription(text);
      const lyrics = extractLyrics(text);
      const artistSlug = text.match(/^- Artist:\s*(.*)$/m)?.[1]?.trim() || 'unknown';

      const trackObj = {
        title,
        slug,
        duration,
        releaseStatus,
        track_genres: parseArray(genresStr),
        track_subgenres: parseArray(subgenresStr),
        descricao: desc,
        lyrics,
        hasVideo,
        audio: `${R2_BASE_URL}/audio/track_${artistSlug}_${slug}.mp3`,
        imagem: `${R2_BASE_URL}/image/track_${artistSlug}_${slug}.jpg`,
      };

      tracksMap.set(id, trackObj);
      tracksMap.set(`track_${artistSlug}_${slug}`, trackObj);
    }
  }

  for (const [, album] of albumsMap.entries()) {
    const albumGenres = new Set();
    let allTracksReleased = album.tracksList.length > 0;
    let totalSeconds = 0;
    const subgenreCount = {};

    for (const trackRef of album.tracksList) {
      const track = tracksMap.get(trackRef);
      if (track) {
        album.tracks.push(track);
        if (track.releaseStatus !== 'Released') {
          allTracksReleased = false;
        }
        for (const sg of track.track_subgenres) {
          subgenreCount[sg] = (subgenreCount[sg] || 0) + 1;
        }
        for (const g of track.track_genres) {
          albumGenres.add(g);
        }
        totalSeconds += parseDuration(track.duration);
      } else {
        allTracksReleased = false;
      }
    }

    const sortedSubgenres = Object.keys(subgenreCount)
      .sort((a, b) => subgenreCount[b] - subgenreCount[a])
      .slice(0, 2);

    album.isVisible = allTracksReleased && album.tracks.length > 0;
    album.genero = Array.from(albumGenres);
    album.subgenero = sortedSubgenres;
    album.totalDuration = formatDuration(totalSeconds);

    const artistKey = album.artistRef.startsWith('artist_') ? album.artistRef : `artist_${album.artistRef}`;
    const artistForAlbum = artistsMap.get(artistKey) || artistsMap.get(album.artistRef);
    const artistSlug = artistForAlbum ? artistForAlbum.slug : album.artistRef || 'unknown';
    album.capa = `${R2_BASE_URL}/image/album_${artistSlug}_${album.slug}.jpg`;
  }

  const artistasFinais = [];
  const seenArtists = new Set();

  for (const [, artist] of artistsMap.entries()) {
    if (!artist.slug || seenArtists.has(artist.slug)) continue;
    seenArtists.add(artist.slug);

    const artistGenres = new Set();
    const artistSubgenres = new Set();
    let hasVisibleAlbum = false;
    let totalTracks = 0;

    for (const albumRef of artist.albumsList) {
      const album = albumsMap.get(albumRef);
      if (album) {
        artist.albums.push(album);
        if (album.isVisible) {
          hasVisibleAlbum = true;
          totalTracks += album.tracks.length;
        }
        for (const g of album.genero) artistGenres.add(g);
        for (const sg of album.subgenero) artistSubgenres.add(sg);
      }
    }

    if (hasVisibleAlbum) {
      artistasFinais.push({
        nome: artist.name,
        slug: artist.slug,
        descricao: artist.descricao,
        label: artist.labelSlug,
        genero: Array.from(artistGenres),
        subgenero: Array.from(artistSubgenres),
        foto: `${R2_BASE_URL}/image/artist_${artist.slug}.jpg`,
        totalAlbuns: artist.albums.filter(a => a.isVisible).length,
        totalFaixas: totalTracks,
        albuns: artist.albums,
      });
    }
  }

  const labelsFinais = [];
  const seenLabels = new Set();

  for (const [, label] of labelsMap.entries()) {
    if (!label.slug || seenLabels.has(label.slug)) continue;
    seenLabels.add(label.slug);

    const artistasDoLabel = artistasFinais.filter(a => a.label === label.slug);
    if (artistasDoLabel.length > 0) {
      labelsFinais.push({
        nome: label.name,
        slug: label.slug,
        descricao: label.descricao,
        imagemFundo: `${R2_BASE_URL}/image/label_${label.slug}.jpg`,
        artistas: artistasDoLabel,
      });
    }
  }

  const catalogo = {
    labels: labelsFinais,
    artistas: artistasFinais,
  };

  const dataDir = path.dirname(OUTPUT_FILE);
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(catalogo, null, 2), 'utf-8');

  console.log(`\nSucesso! Catálogo gerado com ${labelsFinais.length} selos e ${artistasFinais.length} artistas visíveis.`);
  console.log(`Arquivo salvo em: ${OUTPUT_FILE}`);
}

ingest();