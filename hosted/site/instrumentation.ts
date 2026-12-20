/**
 * Next.js's hook for an error a page throws on the server. Next.js leaves out notFound() and its
 * other navigation signals itself.
 */
import type { Instrumentation } from "next";

export const onRequestError: Instrumentation.onRequestError = async (
  thrown,
  request
) => {
  // The middleware runs in the edge runtime, without the Worker's bindings. The branch, not an
  // early return, lets webpack drop the Node.js modules from the edge build.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { reportPageError } = await import("./lib/page-errors.js");
    await reportPageError(thrown, request.path);
  }
};
