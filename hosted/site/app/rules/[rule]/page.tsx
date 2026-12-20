/** A rule's own page (issue #171): what it finds, what to change, and how to run or skip it. */
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { findRule } from "../../../../../src/core/rules/index.js";
import { ruleView } from "../../../../src/site/rule-page.js";
import { metadataOf, SiteFrame } from "../../../lib/frame.js";

interface Props {
  params: Promise<{ rule: string }>;
}

const ruleOf = async ({ params }: Props) => {
  // Next.js decodes the param already: a second decode throws on `/rules/%25`.
  const { rule: id } = await params;
  const rule = findRule(id);

  if (!rule) {
    notFound();
  }

  return rule;
};

export const generateMetadata = async (props: Props): Promise<Metadata> =>
  metadataOf(ruleView(await ruleOf(props)));

const RulePage = async (props: Props) => (
  <SiteFrame page={ruleView(await ruleOf(props))} />
);

export default RulePage;
