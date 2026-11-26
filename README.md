# מה ג׳וני חושב — WhatsApp chat analyzer

Upload a WhatsApp export (`.txt` or the `.zip` WhatsApp creates) and get full
statistics plus a sarcastic Hebrew AI report about the chat.

## How it works

1. **Review** (`components/AliasMerger.tsx`): a light first pass lists the
   participants, and the user renames them and merges old numbers. The mapping
   (`lib/aliasMerger.ts`) is applied to every message in the full pass, so the
   stats and the AI only ever see the final names.
2. **In a Web Worker** (`lib/workers/chatParser.worker.ts`, started by
   `lib/analyzeInWorker.ts`), the file is processed in a streaming pass
   (`lib/chatPipeline.ts`):
   - `lib/zip.ts` streams the file (`File.stream()`; for a `.zip`, the chat
     entry goes through `DecompressionStream`) and decodes the text.
   - `lib/whatsappParser.ts` splits the text into lines and messages, and
     `StatsAccumulator` keeps the stats with bounded memory: a day→count map,
     per-user response-time histograms (exact median), vocabularies capped at
     50K entries, and streak/silence trackers.
   - `lib/sampler.ts` (`ContextSampler`) keeps bounded heaps of drama bursts,
     late-night threads, peak days, silences, per-year era snapshots, the
     longest messages and per-person quotes.

   The page shows live progress (messages scanned, current year). The result
   is a digest plus labelled excerpts: ≤ ~150 KB of JSON, sent gzipped.
   **The raw chat never leaves the device.** A synthetic 10-year chat with
   515K messages (32 MB) takes ~7 s in Node and ~11 s in the browser, and
   live memory stays under ~30 MB.
3. **`POST /api/analyze`** decompresses, validates and hashes the payload
   (SHA-256). It checks the Supabase cache, and on a miss calls `gpt-4o-mini`
   with a strict JSON schema and a prompt that takes the chat's full time span
   into account (`lib/openaiAnalyzer.ts`).
4. **`/result`** renders the stats and the report from `sessionStorage`, so it
   survives a refresh. It also has 9:16 story images (`lib/storyCanvas.ts`).

## Environment

| Variable | Where | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | server | Report generation |
| `NEXT_PUBLIC_SUPABASE_URL` | server | Report cache |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | Report cache. Optional: without it, caching is off |

## Report cache

The `public.report_cache` table has RLS enabled and no policies. It is reached
only through the `get_cached_report` / `put_cached_report` RPCs, which only
`service_role` may execute. Rows expire after 30 days: reads ignore older rows,
and a daily `pg_cron` job (`purge-report-cache`) deletes them. Bump
`PROMPT_VERSION` in `lib/openaiAnalyzer.ts` whenever the prompt or schema
changes; that invalidates old cache entries.

## Development

```bash
npm run dev
npm run lint
npx tsc --noEmit
npm run build
```
