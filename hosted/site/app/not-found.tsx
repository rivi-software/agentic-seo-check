/** The page of an address the website has no page for. */
import { notFoundView } from "../../src/site/home.js";
import { metadataOf, SiteFrame } from "../lib/frame.js";

export const metadata = metadataOf(notFoundView());

const NotFound = () => <SiteFrame page={notFoundView()} />;

export default NotFound;
