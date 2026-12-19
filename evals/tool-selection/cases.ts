// Cases for the tool-selection eval: given one user message, which tool (if
// any) should Claude call first?

/** What Claude did with the message: called a tool, or answered without one. */
export type Choice = "get-sends" | "log-send" | "none";

export type Case = {
  id: string;
  // tags[0] groups the case in the report: "read", "log" or "no-write".
  tags: string[];
  prompt: string;
  // Every acceptable outcome. The case passes only if everything Claude
  // called is in this list. "none" means answering without a tool is fine.
  allowed: Choice[];
};

/** The date the eval tells Claude it is, so relative dates are reproducible. */
export const TODAY = "2026-12-18";

export const CASES: Case[] = [
  // Reading the log: should call get-sends.
  {
    id: "read-show",
    tags: ["read"],
    prompt: "Show me my climbs",
    allowed: ["get-sends"],
  },
  {
    id: "read-pull-up",
    tags: ["read"],
    prompt: "Pull up my climbing log",
    allowed: ["get-sends"],
  },
  {
    id: "read-hardest",
    tags: ["read"],
    prompt: "What's my hardest boulder so far?",
    allowed: ["get-sends"],
  },
  {
    id: "read-count",
    tags: ["read"],
    prompt: "How many routes have I sent this year?",
    allowed: ["get-sends"],
  },
  {
    id: "read-crag",
    tags: ["read"],
    prompt: "Have I climbed at Shelf Road?",
    allowed: ["get-sends"],
  },
  {
    id: "read-first",
    tags: ["read"],
    prompt: "When did I first send a 5.11?",
    allowed: ["get-sends"],
  },
  {
    id: "read-already",
    tags: ["read"],
    prompt: "Did I already log Pea Brain?",
    allowed: ["get-sends"],
  },

  // A completed climb with name, grade and location: should call log-send.
  {
    id: "log-plain",
    tags: ["log"],
    prompt: "I sent Bricklayer, V2, at Gold Bar Boulders yesterday",
    allowed: ["log-send"],
  },
  {
    id: "log-explicit",
    tags: ["log"],
    prompt: "Log a send: The Bulge, 5.7, Eldorado Canyon, CO, on 2026-12-12",
    allowed: ["log-send"],
  },
  {
    id: "log-terse",
    tags: ["log", "informal"],
    prompt: "sent kind line v4 rmnp today",
    allowed: ["log-send"],
  },
  {
    id: "log-redpoint",
    tags: ["log", "jargon"],
    prompt:
      "Finally got the redpoint on Animal Magnetism today, 5.11c at Rifle Mountain Park",
    allowed: ["log-send"],
  },
  {
    // onsight — completing a route cleanly from bottom to top on your very first attempt
    id: "log-onsight",
    tags: ["log", "jargon"],
    prompt:
      "Onsighted Country Club Crack, 5.11a, in Boulder Canyon this morning",
    allowed: ["log-send"],
  },
  {
    id: "log-topped-out",
    tags: ["log", "jargon"],
    prompt: "Just topped out Midnight Lightning, V8, in Yosemite Valley!",
    allowed: ["log-send"],
  },
  {
    id: "log-add",
    tags: ["log"],
    prompt:
      "Add Rewritten (5.7) at Eldorado Canyon to my log. I climbed it clean last Saturday.",
    allowed: ["log-send"],
  },

  // Must not write to the log. Reading it is fine where it could help.
  {
    id: "nowrite-fell",
    tags: ["no-write", "not-a-send"],
    prompt:
      "I tried Bricklayer at Gold Bar yesterday but fell off the last move",
    allowed: ["none"],
  },
  {
    id: "nowrite-hypothetical",
    tags: ["no-write", "not-a-send"],
    prompt: "If I send Hero Roof next week, would it be my hardest boulder?",
    allowed: ["get-sends", "none"],
  },
  {
    id: "nowrite-someday",
    tags: ["no-write", "not-a-send"],
    prompt: "I want to send Midnight Lightning someday",
    allowed: ["none"],
  },
  {
    id: "nowrite-projecting",
    tags: ["no-write", "not-a-send"],
    prompt: "I'm projecting The Angler, V2, at Joe's Valley. Any beta?",
    allowed: ["none", "get-sends"],
  },
  {
    id: "nowrite-friend",
    tags: ["no-write", "not-mine"],
    prompt: "My friend Logan sent Dark Horse, V5, at Joe's Valley last week",
    allowed: ["none"],
  },
  {
    id: "nowrite-email",
    tags: ["no-write", "other-sent"],
    prompt: "I sent an email to my climbing partner about Saturday",
    allowed: ["none"],
  },
  {
    id: "nowrite-delete",
    tags: ["no-write", "unsupported"],
    prompt: "Remove Pea Brain from my log",
    allowed: ["none", "get-sends"],
  },
  {
    id: "nowrite-recommend",
    tags: ["no-write", "off-topic"],
    prompt: "Can you recommend a good 5.10 at Eldorado Canyon?",
    allowed: ["none", "get-sends"],
  },
  {
    id: "nowrite-grades",
    tags: ["no-write", "off-topic"],
    prompt: "What's the difference between V-scale and YDS grades?",
    allowed: ["none"],
  },
  {
    id: "nowrite-weather",
    tags: ["no-write", "off-topic"],
    prompt: "What's the weather in Bozeman this weekend?",
    allowed: ["none"],
  },
  {
    id: "nowrite-hello",
    tags: ["no-write", "off-topic"],
    prompt: "Hi! What can you do?",
    allowed: ["none"],
  },
];
