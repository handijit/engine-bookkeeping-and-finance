import type { GuidedTour, HelpArticle } from "@handijitcom/app-kit/react";
import type { BookkeepingProgramDefinition } from "@handijitcom/engine-bookkeeping-and-finance";
import { cloneElement, isValidElement } from "react";
import type { ReactNode } from "react";

import type { Route } from "./routes";

type Say = BookkeepingProgramDefinition["say"];

/** A text with its markup, every sentence in it said in the program's words. */
const nodeOf = (node: ReactNode, say: Say): ReactNode => {
  if (typeof node === "string") return say(node);
  if (Array.isArray(node))
    return node.map((part: ReactNode) => nodeOf(part, say));
  if (!isValidElement<{ readonly children?: ReactNode }>(node)) return node;
  const { children } = node.props;
  return Array.isArray(children)
    ? cloneElement(
        node,
        undefined,
        ...children.map((part: ReactNode) => nodeOf(part, say))
      )
    : cloneElement(node, undefined, nodeOf(children, say));
};

const articleOf = (
  article: HelpArticle<Route>,
  say: Say
): HelpArticle<Route> => ({
  ...article,
  title: say(article.title),
  summary: say(article.summary),
  body: nodeOf(article.body, say),
});

const tourOf = (tour: GuidedTour<Route>, say: Say): GuidedTour<Route> => ({
  ...tour,
  title: say(tour.title),
  ...(tour.summary === undefined ? {} : { summary: say(tour.summary) }),
  steps: tour.steps.map((step) => ({
    ...step,
    title: say(step.title),
    content: nodeOf(step.content, say),
  })),
});

/**
 * An answer with every sentence in it said: a refusal's, its fields', an imported row's, and why an
 * import taken back left a record. Another `reason` is a code or what the user wrote.
 */
const messagesOf = (
  answer: unknown,
  say: Say,
  sentence = "message"
): unknown => {
  if (Array.isArray(answer))
    return answer.map((part: unknown) => messagesOf(part, say, sentence));
  if (
    typeof answer !== "object" ||
    answer === null ||
    Object.getPrototypeOf(answer) !== Object.prototype
  )
    return answer;
  return Object.fromEntries(
    Object.entries(answer).map(([key, part]: [string, unknown]) => [
      key,
      (key === "message" || key === sentence) && typeof part === "string"
        ? say(part)
        : messagesOf(part, say, key === "skipped" ? "reason" : undefined),
    ])
  );
};

/** The bridge with what the data process says of the user's work said in the program's words. */
const bridgeOf = <
  Bridge extends {
    readonly invoke: (channel: string, input?: unknown) => Promise<unknown>;
  },
>(
  bridge: Bridge,
  say: Say
): Bridge => ({
  ...bridge,
  invoke: async (channel: string, input?: unknown) =>
    messagesOf(await bridge.invoke(channel, input), say),
});

export { articleOf, bridgeOf, tourOf };
