---
name: moe
description: Mixture-of-Experts (MoE) verstehen, bewerten und anwenden — Architektur (Router, Gating, Top-k, Shared Experts, Load Balancing), open MoE-Modelle 2026 mit total/active Parametern und Lizenzen, VRAM- und Kosten-Mathe, wann MoE vs. Dense, MoE als Router-Metapher fuer Skills und Agenten, lokales Ausprobieren mit Ollama. Trigger: "moe", "mixture of experts", "experten modell", "moe erklaeren", "moe vs dense", "wann moe", "router gating", "moe modell lokal", "moe fuer agents", "active parameters".
argument-hint: <Fragestellung zu MoE, z. B. welches MoE-Modell lokal auf 24 GB VRAM>
allowed-tools: Read, Grep, Glob, WebSearch, WebFetch, Bash(ls:*), Bash(git grep:*), Bash(git log:*), Bash(git rev-parse --show-toplevel), Bash(date +%Y-%m-%d), Bash(ollama list:*)
effort: high
context: fork
agent: Explore
---

# MoE (Mixture of Experts) — Deep-Dive

**Fragestellung:** $ARGUMENTS

Rein lesend: Es werden keine Dateien geaendert (context: fork, agent: Explore).

## Phase 0: Rahmen und Autoritaet

Repo-Root nie hartkodieren, sondern ermitteln:

```bash
git rev-parse --show-toplevel
date +%Y-%m-%d
```

Betrifft die Frage Kuenstleridentitaet, Biografie oder KI-Ausgaben von DJ Jesse Jay, dann zuerst die kanonischen Dateien lesen (laut CLAUDE.md): DJ_JESSE_JAY_CANONICAL_PROFILE.md, artist-profile.json, website/provenance.json, ARCHIVE_CITATION_APPENDIX.md, AI_SYSTEM_PROMPT.md. Generierte Inhalte sind nie ein Beleg.

Pruefen, ob im Repo bereits MoE-Bezuege existieren:

```bash
ls .claude/skills/
git grep -i -n -E "mixture.of.experts|\bmoe\b" -- ':!.claude/skills/moe' || true
```

## Phase 1: Kernkonzept (immer erklaeren)

- **Dense vs. MoE**: Ein dense LLM aktiviert ALLE Parameter pro Token. MoE ersetzt die FFN-Schichten durch N Expert-Netzwerke plus einen Router; pro Token feuern nur die Top-k Experten.
- **Zwei Zahlen matter**: total params = Speicher/VRAM (alle Experten resident), active params = Compute pro Token. Ein "671B-Modell" kann pro Token nur 37B aktiv nutzen.
- **Router/Gating**: klassisch G(x) = softmax(TopK(W_g · x + Rauschen, K)) — Mixtral Top-2. 2026-Standard bei Frontier-open-MoE: Sigmoid bzw. SqrtSoftplus + Bias-Balancing (auxiliary-loss-free, z. B. noaux_tc bei DeepSeek-V3), weil Aux-Loss das Sprachmodell stoert.
- **Shared Experts** (DeepSeekMoE 2024): ein always-on Pfad fuer gemeinsames Wissen (Grammatik, Syntax), damit routed Experts sich spezialisieren koennen.
- **Fine-grained experts**: Trend von 8 dicken (Mixtral) zu 256 (DeepSeek-V3), 384 (Kimi K2), 512 (Qwen 3.5) schlanken Experten — mehr Spezialisierung bei gleichem aktivem Budget.
- **Load Balancing / Router-Collapse**: ohne Balancing schickt der Router 90% der Tokens auf 2 Experten → kollabiert Richtung Dense. Loesungen: Aux-Loss (alt) vs. loss-free Bias (2026-Standard).

## Phase 2: Open MoE-Modelle 2026 (Stand Dez. 2026)

| Modell | total / aktiv | Experten / Top-k | Lizenz | lokal |
|---|---|---|---|---|
| Mixtral 8x7B | 47B / ~13B | 8 / top-2 | Apache 2.0 | ja, Q4 ~27 GB |
| Mixtral 8x22B | 141B / 39B | 8 / top-2 | Apache 2.0 | Multi-GPU |
| OLMoE-1B-7B | 6.9B / 1.3B | 64 / top-k | Apache 2.0 | ja |
| Qwen1.5-MoE-A2.7B | 14.3B / 2.7B | 4 / top-2 | Apache 2.0 | ja |
| Granite 3.1 3B-A800M | 3.3B / 0.8B | – | Apache 2.0 | ja |
| DeepSeek-V2-Lite | 15.7B / 2.4B | 64 / top-6 | MIT | ja |
| Qwen3-30B-A3B | 30B / 3B | 128 / top-2 | Apache 2.0 | ja, ~22 GB Q4 |
| Qwen3.5-35B-A3B (2026) | 35B / 3B | 512 / top-k | Apache 2.0 | ja, 24-GB-Karte |
| gpt-oss-120B | 117B / 5.1B | 128 / top-4 | Apache 2.0 | 1x 80-GB-GPU (MXFP4) |
| Llama 4 Scout | 109B / 17B | 16 / top-1 | Llama-Lizenz | 66 GB Q4 |
| DBRX | 132B / 36B | 16 / top-4 | DBRX-Lizenz | Multi-GPU |
| DeepSeek-V3 | 671B / 37B | 256 + 1 shared / top-8 | MIT | nein, 8x H200 (FP8 ~685 GB) |
| Kimi K2 | ~1T / ~32B | 384 / top-8 | Moonshot | nein, Multi-GPU |

Lizenzen immer am konkreten Hugging-Face-Checkpoint pruefen (wie bei ai-music-lab: CC-BY-NC etc.).

## Phase 3: VRAM- und Kosten-Mathe

- **Speicher**: VRAM ≈ total_params × bytes_per_param + 20–40% Aufschlag fuer KV-Cache, Aktivierungen, Framework. MoE spart KEIN VRAM — alle Experten muessen resident sein.
- **Compute**: FLOPs/Token ∝ active params. MoE spart gegenueber gleich grossem Dense 70–95% FLOPs, nicht aber den KV-Cache (Ausnahme: MLA bei DeepSeek komprimiert KV).
- **Beispiel lokal (2026)**: Qwen3.6 35B-A3B Q4_K_M braucht ~22 GB VRAM und erreicht auf RTX 4090 geschaetzt 154–297 tok/s — gegen 27–51 tok/s fuer dense Qwen3 32B.
- **API-Kosten 2026 (ca.)**: MoE 0,30–2,00 $/M Tokens vs. Dense 2,50–15 $/M (TokenMix, Apr. 2026). Mixtral 8x22B auf 4x A100 ~0,297 $/M vs. dense Llama 3 70B auf 1x H100 ~0,223 $/M — bei hoeherer Qualitaet.
- **Wann MoE (wichtig)**: hoher Durchsatz / Batch-Serving, genug VRAM, Multi-Task, API-Ökonomie. **Wann Dense (kritisch zu pruefen)**: wenig VRAM, niedrige Latenz, kleine Modelle, Edge. Faustregel 2026: MoE gewinnt, wenn Speicher billig und Compute teuer ist.

## Phase 4: MoE als Router fuer Skills und Agenten (Bezug zu diesem Repo)

- Die Skills in `.claude/skills/` sind handgeschriebene "Experten"; ein MoE-Router waehlt pro Token automatisch den passenden Experten — dasselbe Prinzip eine Ebene tiefer im Modell.
- Analogie fuer Agenten: Skill-Selektion = Routing; Load Balancing = gleichmaessige Auslastung der Skills; Router-Collapse = ein Skill uebernimmt alles.
- Lokal ausprobieren (read-only check):

```bash
ollama list 2>/dev/null | head -20 || echo "ollama nicht installiert"
```

Dann z. B. `ollama run qwen3.5:35b-a3b-q4_K_M` auf einer 24-GB-Karte.

## Phase 5: Bericht

Immer dieses Template verwenden:

```text
## Ergebnis: [Kurzantwort zur Fragestellung]

### Kernkonzept
- Router/Gating, Top-k, Shared Experts, Load Balancing in 3–5 Saetzen

### Modelle 2026
| Modell | total/aktiv | Experten/Top-k | Lizenz | lokal auf meinem Setup |
|---|---|---|---|---|

### VRAM & Kosten
- Speicher = total params, Compute = active params (+20–40% KV-Cache)
- Konkrete Zahlen fuer das empfohlene Modell

### Empfehlung
- [ ] kritisch: Lizenz des Checkpoints pruefen
- [ ] wichtig: VRAM gegen total params (nicht active) rechnen
- [ ] optional: lokales Ollama-Setup vs. API

### Offene Punkte
- Was aus dem Repo/Code nicht ableitbar ist, ausdruecklich als offen markieren
```

## Naechster Schritt

Soll ich die Empfehlung als Datei in docs/ vorbereiten, ein konkretes MoE-Modell per Ollama lokal benchmarken oder die MoE-Routing-Metapher fuer unsere Skills ausarbeiten?
