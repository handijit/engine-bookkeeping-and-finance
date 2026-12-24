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

/** The bridge with what the data process refuses said in the program's words. */
const bridgeOf = <
  Bridge extends {
    readonly invoke: (channel: string, input?: unknown) => Promise<unknown>;
  },
>(
  bridge: Bridge,
  say: Say
): Bridge => ({
  ...bridge,
  invoke: async (channel: string, input?: unknown) => {
    const answer = await bridge.invoke(channel, input);
    if (typeof answer !== "object" || answer === null) return answer;
    const refusal = answer as {
      readonly ok?: unknown;
      readonly message?: unknown;
      readonly fields?: readonly { readonly message: string }[];
    };
    return refusal.ok === false && typeof refusal.message === "string"
      ? {
          ...refusal,
          message: say(refusal.message),
          fields: (refusal.fields ?? []).map((field) => ({
            ...field,
            message: say(field.message),
          })),
        }
      : answer;
  },
});

export { articleOf, bridgeOf, tourOf };
