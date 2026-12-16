export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function validCandidate(): string {
  return JSON.stringify({
    next_id: 2,
    shapes: [
      {
        kind: "box",
        id: 1,
        at: { x: 0, y: 0 },
        size: { width: 16, height: 3 },
        stroke: "light",
        text: "Login",
      },
    ],
  });
}

// What strict structured outputs emits for the Rust optionals: every property present, an absent
// one spelled `null`.
export function nullableCandidate(): string {
  return JSON.stringify({
    next_id: 3,
    shapes: [
      {
        kind: "box",
        id: 1,
        at: { x: 2, y: 1 },
        size: { width: 10, height: 3 },
        stroke: "light",
        fill: null,
        text: null,
      },
      {
        kind: "connector",
        id: 2,
        from: {
          at: { kind: "reference", shape: 1, anchor: "right", offset: null, out: null },
          terminal: { kind: "arm" },
        },
        to: {
          at: { kind: "point", x: 20, y: 2 },
          leaving: "left",
          terminal: { kind: "symbol", style: "solid" },
        },
        stroke: "light",
      },
    ],
  });
}

export function duplicateCandidate(): string {
  return JSON.stringify({
    next_id: 99,
    shapes: [
      { kind: "box", id: 1, at: { x: 0, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
      { kind: "box", id: 1, at: { x: 6, y: 0 }, size: { width: 4, height: 3 }, stroke: "light" },
    ],
  });
}
