/**
 * webpack loader: strip the `dynamic` route-segment export.
 *
 * Next reads `dynamic` only as a literal — an identifier, a conditional, or a
 * re-export all count as "unrecognised" and the page silently falls back to its
 * default rendering behaviour. That is why the pages carry the live dashboard's
 * literal (`"force-dynamic"`) rather than an expression that reads the build
 * mode: the expression cannot work at all.
 *
 * A static export is the one build that cannot honour `force-dynamic`, because
 * there is no runtime server to render the route on demand. This loader removes
 * exactly that line from page modules, and nothing else, so the export build
 * sees a page it can prerender. It is registered only for the demo build, so
 * the live dashboard never goes through it.
 */

module.exports = function staticPagesLoader(source) {
  const withoutDynamicExport = source.replace(
    /^export const dynamic = "force-dynamic";[ \t]*\r?\n/m,
    "",
  );
  return withoutDynamicExport === source ? source : withoutDynamicExport;
};