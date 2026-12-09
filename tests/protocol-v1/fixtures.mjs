// Contract-Test-Fixtures: je Nachrichtentyp eine gueltige Nachricht und
// gezielte Invalid-Messages, die im Gateway scheitern muessen.

export const cases = [
  {
    schema: "sys/hello.schema.json",
    valid: [
      { v: 1, ns: "sys", type: "hello", data: { client: "ivdj-supreme", proto: [1] } }
    ],
    invalid: [
      { v: 1, ns: "sys", type: "hello", data: { client: "ivdj-supreme" } },
      { v: 1, ns: "sys", type: "hello", data: { client: "ivdj-supreme", proto: [] } },
      { v: 2, ns: "sys", type: "hello", data: { client: "ivdj-supreme", proto: [1] } }
    ]
  },
  {
    schema: "sys/welcome.schema.json",
    valid: [
      { v: 1, ns: "sys", type: "welcome", data: { proto: 1, engine: { name: "moe-dj", version: "1.0.0", connected: true } } }
    ],
    invalid: [
      { v: 1, ns: "sys", type: "welcome", data: { proto: 1, engine: { name: "moe-dj", version: "1.0.0" } } },
      { v: 1, ns: "sys", type: "welcome", data: { proto: 1, engine: { name: "moe-dj", version: "1.0.0", connected: "yes" } } }
    ]
  },
  {
    schema: "sys/ping.schema.json",
    valid: [{ v: 1, ns: "sys", type: "ping", t: 1765281600.033 }],
    invalid: [{ v: 1, ns: "sys", type: "ping" }]
  },
  {
    schema: "sys/error.schema.json",
    valid: [
      { v: 1, ns: "sys", type: "error", req_id: "r-42", data: { code: "ENGINE_OFFLINE", message: "moe-dj engine not connected" } }
    ],
    invalid: [
      { v: 1, ns: "sys", type: "error", data: { code: "NOT_A_CODE", message: "x" } },
      { v: 1, ns: "sys", type: "error", data: { code: "ENGINE_OFFLINE" } }
    ]
  },
  {
    schema: "moe/command.schema.json",
    valid: [
      { v: 1, ns: "moe", type: "cmd", cmd: "transition", req_id: "r-42", data: { from: 1, to: 2, bars: 8 } },
      { v: 1, ns: "moe", type: "cmd", cmd: "load", req_id: "r-43", data: { deck: 3, path: "/music/track.flac" } },
      { v: 1, ns: "moe", type: "cmd", cmd: "play", req_id: "r-44", data: { deck: 1, quantized: true } },
      { v: 1, ns: "moe", type: "cmd", cmd: "hush", req_id: "r-45", data: {} }
    ],
    invalid: [
      { v: 1, ns: "moe", type: "cmd", cmd: "transition", req_id: "r-46", data: { from: 1, to: 2, bars: 12 } },
      { v: 1, ns: "moe", type: "cmd", cmd: "set_pitch", req_id: "r-47", data: { deck: 1, pitch: 20 } },
      { v: 1, ns: "moe", type: "cmd", cmd: "play", req_id: "r-48", data: { deck: 5 } },
      { v: 1, ns: "moe", type: "cmd", cmd: "load", data: { deck: 1, path: "/x" } },
      { v: 1, ns: "moe", type: "cmd", cmd: "unknown_cmd", req_id: "r-49", data: {} }
    ]
  },
  {
    schema: "moe/ack.schema.json",
    valid: [
      { v: 1, ns: "moe", type: "ack", req_id: "r-42", data: { accepted: true, state: "planned", mix_at_beat: 33, eta_s: 15.4 } },
      { v: 1, ns: "moe", type: "ack", req_id: "r-43", data: { accepted: false, state: "rejected", reason: "target deck empty" } }
    ],
    invalid: [
      { v: 1, ns: "moe", type: "ack", req_id: "r-44", data: { accepted: true } },
      { v: 1, ns: "moe", type: "ack", data: { accepted: true, state: "planned" } }
    ]
  },
  {
    schema: "moe/telemetry.schema.json",
    valid: [
      {
        v: 1, ns: "moe", type: "telemetry", t: 1765281600.033,
        data: {
          decks: { "1": { playing: true, bpm: 124.0, key: "9A", position: 71.4, pitch: 0.0 } },
          gate: { experts: ["eq_balanced", "highpass_wash"], weights: [0.72, 0.21], vocal_clash: 0.13 },
          xrun_total: 0,
          buffer: 1024,
          transition: { active: false, progress: 0 }
        }
      }
    ],
    invalid: [
      {
        v: 1, ns: "moe", type: "telemetry", t: 1765281600.033,
        data: {
          decks: { "5": { playing: true, bpm: 120, key: null, position: 0, pitch: 0 } },
          gate: { experts: [], weights: [], vocal_clash: 0 },
          xrun_total: 0,
          buffer: 512,
          transition: { active: false, progress: 0 }
        }
      },
      { v: 1, ns: "moe", type: "telemetry", data: {} },
      {
        v: 1, ns: "moe", type: "telemetry", t: 1,
        data: {
          decks: { "1": { playing: true, bpm: 124, key: "9A", position: 1, pitch: 0, extra: 1 } },
          gate: { experts: [], weights: [], vocal_clash: 0 },
          xrun_total: 0,
          buffer: 1024,
          transition: { active: false, progress: 0 }
        }
      }
    ]
  },
  {
    schema: "moe/event.schema.json",
    valid: [
      { v: 1, ns: "moe", type: "event", t: 1765281601.0, data: { event: "transition_done", from: 1, to: 2, mix_at_beat: 33 } },
      { v: 1, ns: "moe", type: "event", t: 1765281601.1, data: { event: "track_loaded", deck: 2, bpm: 125.5, key: "8B", camelot: "8B" } }
    ],
    invalid: [
      { v: 1, ns: "moe", type: "event", t: 1765281601.2, data: { event: "xrun" } },
      { v: 1, ns: "moe", type: "event", t: 1765281601.3, data: { event: "not_an_event", reason: "x" } }
    ]
  },
  {
    schema: "ivdj/viz-params.schema.json",
    valid: [
      { v: 1, ns: "ivdj", type: "viz_params", t: 1765281600.033, data: { gate_energy: 0.83, filter_wash: 0.21, vocal_clash: 0.13, mood: "steady", bpm: 124.0 } }
    ],
    invalid: [
      { v: 1, ns: "ivdj", type: "viz_params", t: 1765281600.033, data: { gate_energy: 1.4, filter_wash: 0.21, vocal_clash: 0.13, mood: "steady", bpm: 124.0 } },
      { v: 1, ns: "ivdj", type: "viz_params", t: 1765281600.033, data: { gate_energy: 0.5, filter_wash: 0.2, vocal_clash: 0.1, mood: "", bpm: 120 } }
    ]
  }
];
