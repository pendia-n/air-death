# Air Death

A first-person station recovery game, ported from the Dead Air prototype in `~/mvp/game-demo/deadding-air`. Enter a shifting station, restore the reactor and relay, recover three crew fragments, and transmit from the communications core before the suit runs out of oxygen.

- Desktop: WASD moves, keyboard arrows or mouse turn, E uses the selected system, M expands the scanner, and P pauses.
- Mobile: hold a direction button to move, swipe the visor to look, and tap Use or Scan.
- Play for free. A signed-in Balagan player earns five tokens for every five consecutive verified clears, up to 20 tokens per UTC+3 day. Rewards reset at 00:05 UTC+3. Shared seeds are practice expeditions. Abandoning or losing a scored run resets the streak.

The renderer and seeded station run in the browser. The Worker replays scored runs with the same fixed-step simulation before a per-player Durable Object counts them. Wallet awards use the private Balagan service.

Use global Wrangler. Run `npm run check`, then `wrangler deploy`. The Worker serves `air-death.balagan.live` and redirects the previous public homepage.
