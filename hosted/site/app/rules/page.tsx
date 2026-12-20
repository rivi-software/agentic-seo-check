/** Every rule the tool reports, by category, with a filter (issue #171). */
import { rulesView } from "../../../src/site/rules-page.js";
import { metadataOf, SiteFrame } from "../../lib/frame.js";

export const metadata = metadataOf(rulesView());

const RulesPage = () => <SiteFrame page={rulesView()} />;

export default RulesPage;
