// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Runs in the version that is compared with (`fork` from ../compare-designs.mjs): rolls the designs with the seeds from the command
// line and sends each one with its results. This file and the messages are all that the other version has to know of it.
import { resolve } from 'node:path';
import { loadRecorder } from './recorder.mjs';

const send = (message) => new Promise((ok, failed) => { process.send(message, (err) => (err ? failed(err) : ok())); });

const [first, last] = process.argv.slice(2).map(Number);
const recorder = await loadRecorder(resolve(import.meta.dirname, '../..'));
for (let seed = first; seed <= last; seed++) {
  const plan = await recorder.rollDesign(seed);
  await send({ plan, results: await recorder.repeatDesign(plan) });
}
await recorder.close();
process.disconnect();
