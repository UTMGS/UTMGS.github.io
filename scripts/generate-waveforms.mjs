import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const catalogPath = path.join(root, 'src', 'data', 'catalog.json');
const wavDir = path.join(root, 'public', 'se', 'wav');
const outputPath = path.join(root, 'public', 'se', 'waveforms.json');
const binCount = 64;

function readWav(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;

  let fmt = null;
  let dataOffset = 0;
  let dataSize = 0;
  for (let offset = 12; offset + 8 <= buf.length;) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ') {
      fmt = {
        format: buf.readUInt16LE(offset + 8),
        channels: buf.readUInt16LE(offset + 10),
        blockAlign: buf.readUInt16LE(offset + 20),
        bits: buf.readUInt16LE(offset + 22),
      };
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = size;
      break;
    }
    offset += 8 + size + (size % 2);
  }

  return fmt ? { buf, fmt, dataOffset, dataSize } : null;
}

function sampleValue(buf, offset, fmt) {
  const channels = fmt.channels || 1;
  let sum = 0;
  for (let channel = 0; channel < channels; channel++) {
    const sampleOffset = offset + channel * (fmt.bits === 24 ? 3 : Math.ceil(fmt.bits / 8));
    let value = 0;
    if (fmt.format === 3 && fmt.bits === 32) value = buf.readFloatLE(sampleOffset);
    else if (fmt.format === 3 && fmt.bits === 64) value = buf.readDoubleLE(sampleOffset);
    else if (fmt.bits === 8) value = (buf.readUInt8(sampleOffset) - 128) / 128;
    else if (fmt.bits === 16) value = buf.readInt16LE(sampleOffset) / 32768;
    else if (fmt.bits === 24) {
      let raw = buf[sampleOffset] | (buf[sampleOffset + 1] << 8) | (buf[sampleOffset + 2] << 16);
      if (raw & 0x800000) raw |= ~0xffffff;
      value = raw / 8388608;
    } else if (fmt.bits === 32) value = buf.readInt32LE(sampleOffset) / 2147483648;
    sum += Math.abs(value);
  }
  return sum / channels;
}

function generatePeaks(wavPath) {
  const wav = readWav(wavPath);
  if (!wav || !wav.fmt.blockAlign) return null;

  const frameSize = wav.fmt.blockAlign;
  const frameCount = Math.floor(wav.dataSize / frameSize);
  if (!frameCount) return null;

  const peaks = new Array(binCount).fill(0);
  for (let bin = 0; bin < binCount; bin++) {
    const start = Math.floor(bin * frameCount / binCount);
    const end = Math.max(start + 1, Math.floor((bin + 1) * frameCount / binCount));
    let peak = 0;
    for (let frame = start; frame < end; frame += Math.max(1, Math.floor((end - start) / 256))) {
      peak = Math.max(peak, sampleValue(wav.buf, wav.dataOffset + frame * frameSize, wav.fmt));
    }
    peaks[bin] = peak;
  }

  const max = Math.max(...peaks, 0.001);
  return peaks.map((peak) => Math.round((peak / max) * 1000) / 1000);
}

const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
const waveforms = {};
for (const sound of catalog) {
  const wavPath = String(sound.wav_path || '').replace(/^\/se\/wav\//, '');
  if (!wavPath) continue;
  const stem = wavPath.replace(/\.[^.]+$/, '');
  const peaks = generatePeaks(path.join(wavDir, wavPath));
  if (peaks) waveforms[stem] = peaks;
}

fs.writeFileSync(outputPath, JSON.stringify(waveforms));
console.log(`Generated ${Object.keys(waveforms).length} waveforms at ${path.relative(root, outputPath)}`);
