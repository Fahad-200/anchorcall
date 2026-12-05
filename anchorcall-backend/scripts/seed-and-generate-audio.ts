import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Redis from 'ioredis';
import 'dotenv/config';

const VALKEY_URL = process.env.VALKEY_URL || 'redis://127.0.0.1:6379';
const MURF_API_KEY = process.env.MURF_API_KEY;
const MURF_STREAM_URL = process.env.MURF_STREAM_URL || 'https://in.api.murf.ai/v1/speech/stream';
const SCAMMER_VOICE_ID = process.env.MURF_SCAMMER_VOICE_ID || 'Abhinav';
const DATA_PATH = path.resolve('data/syntheticData.json');
const AUDIO_OUT_DIR = path.resolve('public/demo-audio');

async function generateMp3(text: string, outPath: string): Promise<void> {
  if (!MURF_API_KEY) {
    console.warn(`[SKIP] MURF_API_KEY missing; skipped ${path.basename(outPath)}`);
    return;
  }
  const response = await fetch(MURF_STREAM_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'api-key': MURF_API_KEY },
    body: JSON.stringify({ text, voiceId: SCAMMER_VOICE_ID, model: 'falcon-2.1', locale: 'en-IN', format: 'MP3', channelType: 'MONO', sampleRate: 24000 }),
  });
  if (!response.ok) throw new Error(`Murf HTTP ${response.status}: ${await response.text()}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(outPath, bytes);
  console.log(`[Murf] Saved ${path.basename(outPath)} (${(bytes.length / 1024).toFixed(1)} KB)`);
}

async function main() {
  const dataset = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  const valkey = new Redis(VALKEY_URL, { family: 4, maxRetriesPerRequest: 2 });
  try {
    await valkey.hset('anchorcall:vault:family', {
      victim: JSON.stringify(dataset.familyVault.victim),
      trustedRelatives: JSON.stringify(dataset.familyVault.trustedRelatives),
      coercionLexicon: JSON.stringify(dataset.coercionLexicon),
      ncrpDossierTemplate: JSON.stringify(dataset.ncrpDossierTemplate),
    });
    await valkey.set('anchorcall:scenarios', JSON.stringify(dataset.scenarios));
    console.log(`[Valkey] Seeded vault, lexicon, dossier template, and ${dataset.scenarios.length} scenarios.`);
  } finally {
    valkey.disconnect();
  }
  fs.mkdirSync(AUDIO_OUT_DIR, { recursive: true });
  for (const scenario of dataset.scenarios) {
    await generateMp3(scenario.script, path.join(AUDIO_OUT_DIR, scenario.audioFile));
  }
  const assets = dataset.scenarios.flatMap((scenario: { id: string; audioFile: string }) => {
    const filePath = path.join(AUDIO_OUT_DIR, scenario.audioFile);
    if (!fs.existsSync(filePath)) return [];
    const bytes = fs.readFileSync(filePath);
    return [{ scenarioId: scenario.id, file: scenario.audioFile, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), provenance: 'synthetic-demo-fixture', generator: 'Murf Falcon 2.1' }];
  });
  fs.writeFileSync(path.join(AUDIO_OUT_DIR, 'manifest.json'), `${JSON.stringify({ version: 1, marker: 'AnchorMark', purpose: 'Fixture integrity and known-source labeling; not a universal AI-audio watermark detector.', assets }, null, 2)}\n`);
  console.log(`[AnchorMark] Wrote integrity manifest for ${assets.length} available synthetic audio file(s).`);
  console.log('Seed complete. Murf generation runs only when MURF_API_KEY is configured.');
}

main().catch((error) => { console.error('Bootstrap failed:', error); process.exitCode = 1; });
